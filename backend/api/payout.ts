import type { VercelRequest, VercelResponse } from '@vercel/node'
import {
  address,
  appendTransactionMessageInstruction,
  assertIsAddress,
  assertIsSignature,
  createKeyPairSignerFromBytes,
  createSolanaRpc,
  createTransactionMessage,
  getBase64EncodedWireTransaction,
  getSignatureFromTransaction,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signTransactionMessageWithSigners,
} from '@solana/kit'
import { getAddMemoInstruction } from '@solana-program/memo'
import { getTransferSolInstruction } from '@solana-program/system'

const RPC_URL = process.env.SOLANA_RPC_URL?.trim() || 'https://api.devnet.solana.com'
const MAX_STAKE_LAMPORTS = 500_000_000n // 0.5 SOL safety cap on Devnet

// In-memory replay guard per warm lambda instance
const paidEntries = new Set<string>()

async function getTreasurySigner() {
  const raw = process.env.TREASURY_SECRET_KEY?.trim()
  if (!raw) return null
  const arr = JSON.parse(raw) as number[]
  return createKeyPairSignerFromBytes(new Uint8Array(arr))
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    const {
      gameId,
      playerAddress,
      outcome,
      myScore,
      opponentScore,
      stakeLamports,
      entryTxSignature,
    } = body ?? {}

    if (!gameId || !playerAddress || !outcome) {
      return res.status(400).json({ error: 'Missing required settlement fields' })
    }
    if (outcome !== 'win' && outcome !== 'tie') {
      return res.status(200).json({ ok: false, reason: 'no_payout_for_loss' })
    }

    assertIsAddress(playerAddress)
    const stake = BigInt(stakeLamports ?? 0)
    if (stake <= 0n || stake > MAX_STAKE_LAMPORTS) {
      return res.status(400).json({ error: 'Invalid stakeLamports' })
    }

    const signer = await getTreasurySigner()
    if (!signer) {
      return res.status(503).json({ ok: false, reason: 'treasury_not_configured' })
    }

    const rpc = createSolanaRpc(RPC_URL)

    // Verify player's entry transaction landed cleanly on-chain
    if (entryTxSignature && typeof entryTxSignature === 'string') {
      if (paidEntries.has(entryTxSignature)) {
        return res.status(409).json({ error: 'Entry transaction already settled' })
      }
      assertIsSignature(entryTxSignature)
      const { value: [status] } = await rpc
        .getSignatureStatuses([entryTxSignature], { searchTransactionHistory: true })
        .send()
      if (!status || status.err) {
        return res.status(400).json({ error: 'Entry transaction not confirmed on-chain' })
      }
    }

    const payoutLamports = outcome === 'win' ? stake * 2n : stake
    const { value: treasuryBalance } = await rpc
      .getBalance(signer.address, { commitment: 'confirmed' })
      .send()

    // Keep rent-exempt minimum (~0.00089 SOL) + tx fee in treasury account
    if (treasuryBalance < payoutLamports + 900_000n) {
      return res.status(503).json({
        ok: false,
        reason: 'treasury_unfunded',
        treasuryAddress: signer.address,
        treasuryBalance: treasuryBalance.toString(),
      })
    }

    const { value: latestBlockhash } = await rpc
      .getLatestBlockhash({ commitment: 'confirmed' })
      .send()

    const memo = `fracs:payout:${String(gameId).slice(0, 16)}:${outcome}:${myScore}-${opponentScore}:${payoutLamports}`

    const msg = pipe(
      createTransactionMessage({ version: 0 }),
      (m) => setTransactionMessageFeePayerSigner(signer, m),
      (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
      (m) =>
        appendTransactionMessageInstruction(
          getTransferSolInstruction({
            source: signer,
            destination: address(playerAddress),
            amount: payoutLamports,
          }),
          m,
        ),
      (m) => appendTransactionMessageInstruction(getAddMemoInstruction({ memo }), m),
    )

    const signedTx = await signTransactionMessageWithSigners(msg)
    const signature = getSignatureFromTransaction(signedTx)
    const encoded = getBase64EncodedWireTransaction(signedTx)

    await rpc
      .sendTransaction(encoded, { encoding: 'base64', preflightCommitment: 'confirmed' })
      .send()

    // Wait up to 20s for confirmed status
    const deadline = Date.now() + 20_000
    while (Date.now() < deadline) {
      const { value: [st] } = await rpc.getSignatureStatuses([signature]).send()
      if (st?.err) {
        return res.status(500).json({ error: `Payout tx failed: ${JSON.stringify(st.err)}` })
      }
      if (st?.confirmationStatus === 'confirmed' || st?.confirmationStatus === 'finalized') {
        if (entryTxSignature) paidEntries.add(entryTxSignature)
        return res.status(200).json({
          ok: true,
          signature,
          payoutLamports: Number(payoutLamports),
          treasuryAddress: signer.address,
          explorerUrl: `https://solscan.io/tx/${signature}?cluster=devnet`,
        })
      }
      await new Promise((r) => setTimeout(r, 800))
    }

    if (entryTxSignature) paidEntries.add(entryTxSignature)
    return res.status(200).json({
      ok: true,
      signature,
      payoutLamports: Number(payoutLamports),
      treasuryAddress: signer.address,
      explorerUrl: `https://solscan.io/tx/${signature}?cluster=devnet`,
    })
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Unexpected payout error',
    })
  }
}
