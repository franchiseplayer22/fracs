const CG_KEY = process.env.EXPO_PUBLIC_COINGECKO_KEY ?? ''
const PRO_BASE = 'https://pro-api.coingecko.com/api/v3'
const PUBLIC_BASE = 'https://api.coingecko.com/api/v3'

export const COINGECKO_ENDPOINTS = [
  'GET /api/v3/coins/markets',
  'GET /api/v3/search',
  'GET /api/v3/coins/{id}/ohlc',
] as const

const OHLC_CACHE_TTL_MS = 5 * 60_000
const _ohlcCache = new Map<string, { data: OHLCCandle[]; fetchedAt: number }>()

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Fetch from CoinGecko with automatic 429/5xx backoff and graceful
 * Pro -> Demo/Public fallback if rate-limited during judging.
 */
async function cgFetch(path: string, retries = 2): Promise<Response> {
  const targets: Array<{ url: string; headers: Record<string, string> }> = CG_KEY
    ? [
        { url: `${PRO_BASE}${path}`, headers: { 'x-cg-pro-api-key': CG_KEY } },
        { url: `${PUBLIC_BASE}${path}`, headers: { 'x-cg-demo-api-key': CG_KEY } },
      ]
    : [{ url: `${PUBLIC_BASE}${path}`, headers: {} }]

  let lastRes: Response | null = null
  let lastErr: unknown = null

  for (const target of targets) {
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const res = await fetch(target.url, { headers: target.headers })
        lastRes = res
        if (res.ok) return res

        const retryable = res.status === 429 || (res.status >= 500 && res.status < 600)
        if (retryable && attempt < retries) {
          const retryAfter = Number(res.headers.get('retry-after'))
          const waitMs = Number.isFinite(retryAfter) && retryAfter > 0
            ? Math.min(retryAfter * 1000, 4000)
            : 500 * Math.pow(2, attempt)
          await sleep(waitMs)
          continue
        }
        // Try fallback base URL on auth/plan/rate-limit failure
        break
      } catch (err) {
        lastErr = err
        if (attempt < retries) {
          await sleep(500 * Math.pow(2, attempt))
          continue
        }
      }
    }
  }

  if (lastRes) return lastRes
  throw lastErr instanceof Error ? lastErr : new Error('CoinGecko request failed')
}

// Coins used for game clips — large-cap only, reliably volatile on 30m/4h charts
export const COINS = [
  { id: 'bitcoin',       symbol: 'BTC' },
  { id: 'ethereum',      symbol: 'ETH' },
  { id: 'solana',        symbol: 'SOL' },
  { id: 'dogecoin',      symbol: 'DOGE' },
  { id: 'sui',           symbol: 'SUI' },
  { id: 'avalanche-2',   symbol: 'AVAX' },
  { id: 'chainlink',     symbol: 'LINK' },
  { id: 'ripple',        symbol: 'XRP' },
]

// Brand colors used for the "above target" chart line + fill
export const COIN_COLORS: Record<string, string> = {
  'bitcoin':     '#F7931A',
  'ethereum':    '#627EEA',
  'solana':      '#9945FF',
  'dogecoin':    '#C3A634',
  'sui':         '#4DA2FF',
  'avalanche-2': '#E84142',
  'chainlink':   '#2A5ADA',
  'ripple':      '#346AA9',
}

export interface MarketCoin {
  id: string
  symbol: string
  iconUrl: string
}

export interface OHLCCandle {
  timestamp: number
  open: number
  high: number
  low: number
  close: number
}

export interface ChartClip {
  coinId: string
  coinSymbol: string
  iconUrl: string      // CoinGecko small image URL
  brandColor: string   // coin brand color for above-target chart line
  candles: OHLCCandle[]
  targetPrice: number
  answer: 'up' | 'down'
  timeframe: string
  fractalSimilarity?: number  // 0-100 when clip originates from a fractal scan match
  fractalDate?: string        // historical date range of matched fractal
}

// In-memory cache — avoids redundant markets calls during same session
let _topCoinsCache: MarketCoin[] | null = null
let _topCoinsCacheLimit = 0

/**
 * Fetch top N coins by market cap with icons.
 * Falls back to hardcoded COINS on error.
 */
export async function fetchTopCoins(limit = 50): Promise<MarketCoin[]> {
  if (_topCoinsCache && _topCoinsCacheLimit >= limit) return _topCoinsCache.slice(0, limit)
  try {
    const res = await cgFetch(
      `/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${limit}&page=1&sparkline=false`,
    )
    if (!res.ok) throw new Error(`markets ${res.status}`)
    const data = await res.json() as Array<{ id: string; symbol: string; image: string }>
    _topCoinsCache = data.map((d) => ({
      id: d.id,
      symbol: d.symbol.toUpperCase(),
      iconUrl: d.image.replace('/large/', '/small/'),
    }))
    _topCoinsCacheLimit = limit
    return _topCoinsCache
  } catch {
    return COINS.map((c) => ({ id: c.id, symbol: c.symbol, iconUrl: '' }))
  }
}

export interface CoinSearchResult {
  id: string
  name: string
  symbol: string
  rank: number | null
  thumb: string
  iconUrl: string
}

/** Returns up to 5 search results for the confirm-coin dropdown. */
export async function searchCoins(query: string): Promise<CoinSearchResult[]> {
  if (!query.trim()) return []
  try {
    const res = await cgFetch(`/search?query=${encodeURIComponent(query)}`)
    if (!res.ok) return []
    const data = await res.json() as {
      coins: Array<{ id: string; name: string; symbol: string; market_cap_rank: number | null; thumb: string; large: string }>
    }
    return (data.coins ?? []).slice(0, 5).map((c) => ({
      id: c.id,
      name: c.name,
      symbol: c.symbol.toUpperCase(),
      rank: c.market_cap_rank,
      thumb: c.thumb,
      iconUrl: c.large || c.thumb || '',
    }))
  } catch { return [] }
}

/**
 * Search CoinGecko for a coin by symbol/name. Returns the best match.
 * Used to resolve coinHint (e.g. "TROLL") → a coin ID for OHLC fetching.
 */
export async function searchCoin(query: string): Promise<{ id: string; symbol: string; iconUrl: string } | null> {
  try {
    const res = await cgFetch(`/search?query=${encodeURIComponent(query)}`)
    if (!res.ok) return null
    const data = await res.json() as {
      coins: Array<{ id: string; symbol: string; market_cap_rank: number | null; thumb: string; large: string }>
    }
    const coins = data.coins ?? []
    const exact = coins
      .filter((c) => c.symbol.toLowerCase() === query.toLowerCase())
      .sort((a, b) => (a.market_cap_rank ?? 9999) - (b.market_cap_rank ?? 9999))
    const hit = exact[0] ?? coins[0] ?? null
    if (!hit) return null
    return { id: hit.id, symbol: hit.symbol.toUpperCase(), iconUrl: hit.large || hit.thumb || '' }
  } catch { return null }
}

/** Fetch OHLC candles for a coin. days=365 → daily candles (Pro key required) */
export async function fetchOHLC(coinId: string, days: 1 | 7 | 30 | 90 | 365): Promise<OHLCCandle[]> {
  const cacheKey = `${coinId}:${days}`
  const cached = _ohlcCache.get(cacheKey)
  if (cached && Date.now() - cached.fetchedAt < OHLC_CACHE_TTL_MS) {
    return cached.data
  }

  const res = await cgFetch(`/coins/${coinId}/ohlc?vs_currency=usd&days=${days}`)
  if (!res.ok) {
    // Serve slightly stale cached candles if rate-limited during a live match
    if (cached) return cached.data
    throw new Error(`CG OHLC ${res.status}`)
  }
  const raw = await res.json() as [number, number, number, number, number][]
  const data = raw.map(([timestamp, open, high, low, close]) => ({ timestamp, open, high, low, close }))
  _ohlcCache.set(cacheKey, { data, fetchedAt: Date.now() })
  return data
}

const CLIP_SIZE        = 30   // 30 OHLC candles → 120 micro-points → 60s smooth animation
const VOLATILITY_TRIES = 24  // sample more windows to find a genuinely spicy one
// range * reversal_bonus must exceed this or we throw and retry with another coin
const MIN_VOL_SCORE = 0.015

function volatilityScore(candles: OHLCCandle[]): number {
  const closes = candles.map(c => c.close)
  const lo = Math.min(...closes)
  const hi = Math.max(...closes)
  const avg = closes.reduce((a, b) => a + b) / closes.length
  if (!avg) return 0
  const range = (hi - lo) / avg
  // Reward reversals — price that swings back creates the most tension
  let reversals = 0
  for (let i = 2; i < closes.length; i++) {
    const d1 = closes[i-1] - closes[i-2]
    const d2 = closes[i]   - closes[i-1]
    if (d1 * d2 < 0) reversals++
  }
  return range * (1 + reversals / closes.length * 2)
}

/**
 * Pick the target price that maximises crossings within the candle window.
 * Tries 20 evenly-spaced candidates between the 20th and 80th percentile so
 * the target is never at an extreme, and the chart seesaws over/under it.
 */
function pickTarget(candles: OHLCCandle[]): number {
  const closes = candles.map(c => c.close).sort((a, b) => a - b)
  const p20 = closes[Math.floor(closes.length * 0.20)]
  const p80 = closes[Math.floor(closes.length * 0.80)]
  const ordered = candles.map(c => c.close)

  let bestTarget = closes[Math.floor(closes.length / 2)]
  let bestCrossings = -1

  for (let i = 1; i <= 19; i++) {
    const candidate = p20 + (p80 - p20) * (i / 20)
    let crossings = 0
    for (let j = 1; j < ordered.length; j++) {
      const prev = ordered[j - 1]
      const curr = ordered[j]
      if ((prev >= candidate && curr < candidate) || (prev < candidate && curr >= candidate)) {
        crossings++
      }
    }
    if (crossings > bestCrossings) {
      bestCrossings = crossings
      bestTarget = candidate
    }
  }

  return bestTarget
}

/** Build a clip: pick the most volatile 30-candle window. Target maximises crossings. */
export async function buildChartClip(): Promise<ChartClip> {
  const coin = COINS[Math.floor(Math.random() * COINS.length)]
  const days = Math.random() < 0.6 ? 1 as const : 7 as const
  const timeframe = days === 1 ? '30m' : '4h'

  // 100-coin list catches mid-cap tokens like JUP that fall outside top 50
  const topCoins  = await fetchTopCoins(100)
  const topCoin   = topCoins.find(c => c.id === coin.id)
  const iconUrl   = topCoin?.iconUrl ?? ''
  const brandColor = COIN_COLORS[coin.id] ?? '#F7931A'

  const all = await fetchOHLC(coin.id, days)
  if (all.length < CLIP_SIZE + 2) throw new Error('Not enough candles')

  let best: OHLCCandle[] = []
  let bestScore = -1
  const maxStart = all.length - CLIP_SIZE
  for (let t = 0; t < VOLATILITY_TRIES; t++) {
    const start = Math.floor(Math.random() * maxStart)
    const w = all.slice(start, start + CLIP_SIZE)
    const score = volatilityScore(w)
    if (score > bestScore) { bestScore = score; best = w }
  }
  const candles = best

  if (bestScore < MIN_VOL_SCORE) throw new Error(`Low volatility (${bestScore.toFixed(4)}) for ${coin.id}`)

  const targetPrice = pickTarget(candles)
  const answer: 'up' | 'down' = candles[CLIP_SIZE - 1].close >= targetPrice ? 'up' : 'down'

  return { coinId: coin.id, coinSymbol: coin.symbol, iconUrl, brandColor, candles, targetPrice, answer, timeframe }
}

export async function buildGameClips(count = 5): Promise<ChartClip[]> {
  const clips: ChartClip[] = []
  const errors: unknown[] = []
  while (clips.length < count) {
    try { clips.push(await buildChartClip()) } catch (e) {
      errors.push(e)
      if (errors.length > count * 3) throw new Error('Failed to build clips')
    }
  }
  return clips
}
