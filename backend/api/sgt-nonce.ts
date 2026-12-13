import type { VercelRequest, VercelResponse } from '@vercel/node'
import crypto from 'crypto'

const DOMAIN = 'fracs.app'
const URI = 'https://fracs.app'
const STATEMENT = 'Sign in to Fracs to verify Seeker Genesis Token ownership.'

function getSigningSecret(): string {
  // Derive an HMAC key from server-only secret so issued payloads are tamper-proof across stateless lambdas
  const base = process.env.TREASURY_SECRET_KEY || process.env.COINGECKO_API_KEY || 'fracs-sgt-nonce-secret'
  return crypto.createHash('sha256').update(`sgt-nonce:${base}`).digest('hex')
}

export function signPayloadToken(payload: Record<string, string>): string {
  const raw = JSON.stringify(payload)
  const mac = crypto.createHmac('sha256', getSigningSecret()).update(raw).digest('base64url')
  return `${Buffer.from(raw, 'utf8').toString('base64url')}.${mac}`
}

export function verifyPayloadToken(token: string): Record<string, string> | null {
  const parts = token.split('.')
  if (parts.length !== 2) return null
  const [b64, mac] = parts
  try {
    const raw = Buffer.from(b64, 'base64url').toString('utf8')
    const expected = crypto.createHmac('sha256', getSigningSecret()).update(raw).digest('base64url')
    const a = Buffer.from(mac)
    const b = Buffer.from(expected)
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null
    return JSON.parse(raw) as Record<string, string>
  } catch {
    return null
  }
}

export default function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const issuedAt = new Date()
  const expirationTime = new Date(issuedAt.getTime() + 300_000)
  const nonce = crypto.randomBytes(16).toString('hex')

  // Pin chainId to solana:mainnet — SGTs exist only on mainnet
  const payload = {
    chainId: 'solana:mainnet',
    domain: DOMAIN,
    expirationTime: expirationTime.toISOString(),
    issuedAt: issuedAt.toISOString(),
    nonce,
    statement: STATEMENT,
    uri: URI,
    version: '1',
  }

  const token = signPayloadToken(payload)
  return res.status(200).json({ payload, token })
}
