import type { VercelRequest, VercelResponse } from '@vercel/node'
import { address as toAddress, createSolanaRpc, getBase58Encoder } from '@solana/kit'
import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token'
import { verifySignIn } from '@solana/wallet-standard-util'
import { verifyPayloadToken } from './sgt-nonce.js'

const MAINNET_RPC_URL =
  process.env.SOLANA_MAINNET_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com'

const consumedNonces = new Set<string>()

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    const { address, token, signature, signedMessage } = body ?? {}

    if (typeof address !== 'string' || typeof token !== 'string') {
      return res.status(400).json({ error: 'Missing address or issued token.' })
    }
    if (!Array.isArray(signature) || signature.length !== 64) {
      return res.status(400).json({ error: 'Malformed signature.' })
    }
    if (!Array.isArray(signedMessage) || signedMessage.length === 0) {
      return res.status(400).json({ error: 'Malformed signed message.' })
    }

    // 1. Validate server-issued SIWS payload (tamper-proof + short TTL + single-use)
    const issued = verifyPayloadToken(token)
    if (!issued || !issued.nonce || !issued.expirationTime) {
      return res.status(400).json({ error: 'Invalid or tampered nonce token.' })
    }
    if (Date.now() > new Date(issued.expirationTime).getTime()) {
      return res.status(400).json({ error: 'Verification challenge expired. Try again.' })
    }
    if (consumedNonces.has(issued.nonce)) {
      return res.status(400).json({ error: 'Challenge already used.' })
    }
    consumedNonces.add(issued.nonce)

    // 2. Derive verifying publicKey strictly from address (never accept publicKey from body)
    const publicKey = getBase58Encoder().encode(address)
    if (publicKey.length !== 32) {
      return res.status(400).json({ error: 'Malformed Solana address.' })
    }

    const sigValid = verifySignIn(
      { ...issued, address },
      {
        account: { address, chains: [], features: [], publicKey },
        signature: new Uint8Array(signature),
        signedMessage: new Uint8Array(signedMessage),
      },
    )
    if (!sigValid) {
      return res.status(401).json({ error: 'Invalid Sign-In-With-Solana signature.' })
    }

    // 3. Verify Seeker Genesis Token (Token-2022) on Solana Mainnet via official SDK
    const rpc = createSolanaRpc(MAINNET_RPC_URL)
    let mintAddresses: string[]
    try {
      const tokens = await getSeekerGenesisTokens(rpc, toAddress(address))
      mintAddresses = tokens.map((t) => String(t.mint))
    } catch {
      return res.status(503).json({
        error: 'Solana Mainnet RPC unavailable for SGT check. Please retry shortly.',
      })
    }

    return res.status(200).json({
      verified: mintAddresses.length > 0,
      address,
      mintAddresses,
      mintCount: mintAddresses.length,
    })
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'SGT verification failed',
    })
  }
}
