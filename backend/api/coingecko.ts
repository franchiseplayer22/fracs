import type { VercelRequest, VercelResponse } from '@vercel/node'

const PRO_BASE = 'https://pro-api.coingecko.com/api/v3'
const PUBLIC_BASE = 'https://api.coingecko.com/api/v3'

// Strict allowlist of CoinGecko v3 + Onchain Solana endpoints used by Fracs
const ALLOWED_PATH_RE =
  /^\/(coins\/markets|search|coins\/[a-z0-9-]+\/ohlc|onchain\/networks\/solana\/(trending_pools|tokens\/[A-Za-z0-9]+|pools\/[A-Za-z0-9]+\/ohlcv\/(minute|hour|day)))(\?.*)?$/

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })

  const rawPath = Array.isArray(req.query.path) ? req.query.path[0] : req.query.path
  if (!rawPath || typeof rawPath !== 'string' || !ALLOWED_PATH_RE.test(rawPath)) {
    return res.status(400).json({ error: 'Unsupported CoinGecko path' })
  }

  const key = process.env.COINGECKO_API_KEY?.trim() || ''
  const targets: Array<{ url: string; headers: Record<string, string> }> = key
    ? [
        { url: `${PRO_BASE}${rawPath}`, headers: { 'x-cg-pro-api-key': key } },
        { url: `${PUBLIC_BASE}${rawPath}`, headers: { 'x-cg-demo-api-key': key } },
      ]
    : [{ url: `${PUBLIC_BASE}${rawPath}`, headers: {} }]

  let lastStatus = 502
  let lastBody = ''

  for (const target of targets) {
    for (let attempt = 0; attempt <= 2; attempt++) {
      try {
        const upstream = await fetch(target.url, { headers: target.headers })
        lastStatus = upstream.status
        if (upstream.ok) {
          const text = await upstream.text()
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'public, s-maxage=30, stale-while-revalidate=180')
          return res.status(200).send(text)
        }
        lastBody = await upstream.text().catch(() => '')
        const retryable = upstream.status === 429 || upstream.status >= 500
        if (retryable && attempt < 2) {
          await sleep(500 * Math.pow(2, attempt))
          continue
        }
        break
      } catch {
        if (attempt < 2) {
          await sleep(500 * Math.pow(2, attempt))
          continue
        }
      }
    }
  }

  return res.status(lastStatus).json({
    error: `CoinGecko upstream error (${lastStatus})`,
    detail: lastBody.slice(0, 200),
  })
}
