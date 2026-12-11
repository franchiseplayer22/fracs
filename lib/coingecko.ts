const CG_KEY = process.env.EXPO_PUBLIC_COINGECKO_KEY ?? ''
const BASE = 'https://pro-api.coingecko.com/api/v3'

function cgHeaders(): Record<string, string> {
  return CG_KEY ? { 'x-cg-pro-api-key': CG_KEY } : {}
}

// Hardcoded fallback if markets API fails
export const COINS = [
  { id: 'bitcoin', symbol: 'BTC' },
  { id: 'ethereum', symbol: 'ETH' },
  { id: 'solana', symbol: 'SOL' },
  { id: 'dogecoin', symbol: 'DOGE' },
  { id: 'pepe', symbol: 'PEPE' },
  { id: 'sui', symbol: 'SUI' },
  { id: 'avalanche-2', symbol: 'AVAX' },
  { id: 'chainlink', symbol: 'LINK' },
  { id: 'bonk', symbol: 'BONK' },
  { id: 'jupiter-exchange-solana', symbol: 'JUP' },
]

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
  candles: OHLCCandle[]
  revealCandle: OHLCCandle
  answer: 'up' | 'down'
  timeframe: string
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
    const url = `${BASE}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${limit}&page=1&sparkline=false`
    const res = await fetch(url, { headers: cgHeaders() })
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
    const url = `${BASE}/search?query=${encodeURIComponent(query)}`
    const res = await fetch(url, { headers: cgHeaders() })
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
    const url = `${BASE}/search?query=${encodeURIComponent(query)}`
    const res = await fetch(url, { headers: cgHeaders() })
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
  const url = `${BASE}/coins/${coinId}/ohlc?vs_currency=usd&days=${days}`
  const res = await fetch(url, { headers: cgHeaders() })
  if (!res.ok) throw new Error(`CG OHLC ${res.status}`)
  const raw = await res.json() as [number, number, number, number, number][]
  return raw.map(([timestamp, open, high, low, close]) => ({ timestamp, open, high, low, close }))
}

/** Build a random chart clip: pick a coin, fetch candles, pick a random window, reveal +1 candle. */
export async function buildChartClip(): Promise<ChartClip> {
  const coin = COINS[Math.floor(Math.random() * COINS.length)]
  const daysOpts: (1 | 7 | 30)[] = [1, 7, 30]
  const days = daysOpts[Math.floor(Math.random() * daysOpts.length)]
  const timeframe = days === 1 ? '30m' : days === 7 ? '4h' : '1d'

  const all = await fetchOHLC(coin.id, days)
  if (all.length < 15) throw new Error('Not enough candles')

  const minWindow = 10
  const maxWindow = Math.min(20, all.length - 2)
  const windowSize = minWindow + Math.floor(Math.random() * (maxWindow - minWindow + 1))
  const maxStart = all.length - windowSize - 1
  const start = Math.floor(Math.random() * maxStart)

  const candles = all.slice(start, start + windowSize)
  const revealCandle = all[start + windowSize]

  return { coinId: coin.id, coinSymbol: coin.symbol, candles, revealCandle, answer: revealCandle.close >= revealCandle.open ? 'up' : 'down', timeframe }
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
