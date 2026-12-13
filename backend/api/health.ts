import type { VercelRequest, VercelResponse } from '@vercel/node'
import { createKeyPairSignerFromBytes, createSolanaRpc } from '@solana/kit'

const RPC_URL = process.env.SOLANA_RPC_URL?.trim() || 'https://api.devnet.solana.com'

export default async function handler(_req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  let treasuryAddress: string | null = null
  let treasuryBalanceSol: number | null = null

  try {
    const raw = process.env.TREASURY_SECRET_KEY?.trim()
    if (raw) {
      const signer = await createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(raw) as number[]))
      treasuryAddress = signer.address
      const rpc = createSolanaRpc(RPC_URL)
      const { value } = await rpc.getBalance(signer.address, { commitment: 'confirmed' }).send()
      treasuryBalanceSol = Number(value) / 1e9
    }
  } catch {
    // Non-fatal
  }

  return res.status(200).json({
    ok: true,
    service: 'fracs-api',
    coingeckoConfigured: Boolean(process.env.COINGECKO_API_KEY),
    anthropicConfigured: Boolean(process.env.ANTHROPIC_API_KEY),
    treasuryAddress,
    treasuryBalanceSol,
  })
}
