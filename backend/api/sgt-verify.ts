import type { VercelRequest, VercelResponse } from '@vercel/node'
import { address as toAddress, createSolanaRpc, getBase58Encoder } from '@solana/kit'
import { getSeekerGenesisTokens } from '@solana-mobile/skr-genesis-token'
import { verifySignIn } from '@solana/wallet-standard-util'
import { verifyPayloadToken } from './sgt-nonce.js'

const MAINNET_RPC_URL =
  process.env.SOLANA_MAINNET_RPC_URL?.trim() || 'https://api.mainnet-beta.solana.com'

const consumedNonces = new Set<string>()

/**
 * Normalize byte arrays that may arrive either as raw bytes OR as UTF-8 encoded
 * Base64 strings (working around @wallet-ui/react-native-kit's stringToUint8Array).
 */
function decodePossiblyBase64Bytes(input: unknown, expectedRawLength?: number): Uint8Array | null {
  if (typeof input === 'string') {
    const buf = Buffer.from(input, 'base64')
    return expectedRawLength && buf.length !== expectedRawLength ? null : new Uint8Array(buf)
  }
  if (!Array.isArray(input) || input.length === 0) return null
  const raw = new Uint8Array(input)
  if (expectedRawLength) {
    if (raw.length === expectedRawLength) return raw
    // If raw is UTF-8 ASCII base64 (e.g. 88 bytes for a 64-byte Ed25519 signature)
    const asText = Buffer.from(raw).toString('utf8').trim()
    const decoded = Buffer.from(asText, 'base64')
    if (decoded.length === expectedRawLength) return new Uint8Array(decoded)
    return null
  }
  // For signedMessage: raw SIWS text starts with "<domain> wants you to sign in"
  const asText = Buffer.from(raw).toString('utf8')
  if (asText.includes('wants you to sign in')) return raw
  // Otherwise try decoding UTF-8 ASCII base64 back to the real SIWS UTF-8 bytes
  const decoded = Buffer.from(asText.trim(), 'base64')
  if (decoded.toString('utf8').includes('wants you to sign in')) {
    return new Uint8Array(decoded)
  }
  return raw
}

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
    const sigBytes = decodePossiblyBase64Bytes(signature, 64)
    if (!sigBytes || sigBytes.length !== 64) {
      return res.status(400).json({ error: 'Malformed signature.' })
    }
    const msgBytes = decodePossiblyBase64Bytes(signedMessage)
    if (!msgBytes || msgBytes.length === 0) {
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
        signature: sigBytes,
        signedMessage: msgBytes,
      },
    )
    if (!sigValid) {
      return res.status(401).json({ error: 'Invalid Sign-In-With-Solana signature.' })
    }

    // 3. Verify Seeker Genesis Token (Token-2022) on Solana Mainnet via official SDK
    const rpc = createSolanaRpc(MAINNET_RPC_URL)
    let mintAddresses: string[]
    let memberNumber: number | null = null
    try {
      const tokens = await getSeekerGenesisTokens(rpc, toAddress(address))
      mintAddresses = tokens.map((t) => String(t.mint))
      if (tokens[0]?.memberNumber !== undefined) {
        memberNumber = Number(tokens[0].memberNumber)
      }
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
      memberNumber,
    })
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'SGT verification failed',
    })
  }
}
