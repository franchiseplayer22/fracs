import { fetchTopCoins, fetchOHLC, COIN_COLORS, type ChartClip, type OHLCCandle } from './coingecko'

export interface FractalMatch {
  coinId: string
  coinSymbol: string
  iconUrl?: string
  similarity: number
  candles: OHLCCandle[]
  revealCandle: OHLCCandle
  answer: 'up' | 'down'
  date: string
  matchStart: number   // epoch ms
  matchEnd: number     // epoch ms
}

function normalize(values: number[]): number[] {
  const min = Math.min(...values)
  const max = Math.max(...values)
  const range = max - min || 1
  return values.map((v) => (v - min) / range)
}

function pearson(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length)
  const meanA = a.slice(0, n).reduce((s, v) => s + v, 0) / n
  const meanB = b.slice(0, n).reduce((s, v) => s + v, 0) / n
  let num = 0, dA = 0, dB = 0
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA, db = b[i] - meanB
    num += da * db; dA += da * da; dB += db * db
  }
  const denom = Math.sqrt(dA * dB)
  return denom === 0 ? 0 : num / denom
}

function euclideanSim(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length)
  let sum = 0
  for (let i = 0; i < n; i++) sum += (a[i] - b[i]) ** 2
  return 1 - Math.sqrt(sum / n)
}

function resample(arr: number[], targetLen: number): number[] {
  if (arr.length === targetLen) return arr
  const out: number[] = []
  for (let i = 0; i < targetLen; i++) {
    const pos = (i / (targetLen - 1)) * (arr.length - 1)
    const lo = Math.floor(pos), hi = Math.min(lo + 1, arr.length - 1)
    out.push(arr[lo] + (arr[hi] - arr[lo]) * (pos - lo))
  }
  return out
}

/**
 * Find fractal matches for the given series.
 *
 * If startDate/endDate are provided we know how long the scanned chart spans.
 * We fetch 365 days of daily OHLC and slide windows of `durationDays` length,
 * resampling each window to 20 points for shape comparison. This means a 7-month
 * scan matches 7-month historical windows rather than arbitrary 20-candle slices.
 */
export async function findFractalMatches(
  inputSeries: number[],
  topN = 5,
  startDate?: string | null,
  endDate?: string | null,
): Promise<FractalMatch[]> {
  const normalizedInput = normalize(inputSeries)
  const POINTS = normalizedInput.length  // how many points we compare (20)

  // Preferred window size from extracted chart dates — capped below
  const preferredWindow = (startDate && endDate)
    ? Math.max(7, Math.round(
        (new Date(endDate).getTime() - new Date(startDate).getTime()) / (1000 * 60 * 60 * 24)
      ))
    : 45

  const coinList = await fetchTopCoins(50)

  // Always fetch 365 days — daily candles give ~365 windows to slide across
  const settled = await Promise.allSettled(
    coinList.map((c) => fetchOHLC(c.id, 365).then((candles) => ({ coin: c, candles })))
  )

  const candidates: FractalMatch[] = []

  for (const result of settled) {
    if (result.status !== 'fulfilled') continue
    const { coin, candles } = result.value
    if (candles.length < 10) continue

    // Cap windowSize to 40% of available candles — guarantees at least 60% left to slide over.
    // Without this cap, a 365-day extracted chart would set windowSize=364, leaving 0 iterations.
    const windowSize = Math.min(preferredWindow, Math.floor(candles.length * 0.4))
    if (windowSize < 5) continue

    for (let start = 0; start <= candles.length - windowSize - 1; start++) {
      const window = candles.slice(start, start + windowSize)
      const revealCandle = candles[start + windowSize]

      const closes = window.map((c) => c.close)
      const resampled = resample(closes, POINTS)
      const normalizedWindow = normalize(resampled)

      const pearsonSim = (pearson(normalizedInput, normalizedWindow) + 1) / 2
      const eucSim = Math.max(0, euclideanSim(normalizedInput, normalizedWindow))
      const similarity = 0.5 * pearsonSim + 0.5 * eucSim

      // No threshold — always collect, sort later, return top N best matches
      candidates.push({
        coinId: coin.id,
        coinSymbol: coin.symbol,
        iconUrl: coin.iconUrl || undefined,
        similarity,
        candles: window,
        revealCandle,
        answer: revealCandle.close >= revealCandle.open ? 'up' : 'down',
        date: fmtDateRange(window[0].timestamp, window[window.length - 1].timestamp),
        matchStart: window[0].timestamp,
        matchEnd: window[window.length - 1].timestamp,
      })
    }
  }

  candidates.sort((a, b) => b.similarity - a.similarity)

  const seenCoins = new Map<string, number>()
  const filtered: FractalMatch[] = []
  for (const c of candidates) {
    const count = seenCoins.get(c.coinId) ?? 0
    if (count < 2) {
      filtered.push(c)
      seenCoins.set(c.coinId, count + 1)
    }
    if (filtered.length >= topN) break
  }

  return filtered
}

/**
 * Convert completed fractal matches directly into playable ChartClip rounds
 * so scanned chart matches plug straight into the main game loop.
 */
export function fractalMatchesToClips(matches: FractalMatch[]): ChartClip[] {
  return matches.map((m) => {
    const tail = m.candles.slice(-29)
    const candles = [...tail, m.revealCandle]
    const targetPrice = m.revealCandle.open
    const answer: 'up' | 'down' = m.revealCandle.close >= targetPrice ? 'up' : 'down'
    return {
      coinId: m.coinId,
      coinSymbol: m.coinSymbol,
      iconUrl: m.iconUrl ?? '',
      brandColor: COIN_COLORS[m.coinId] ?? '#F7931A',
      candles,
      targetPrice,
      answer,
      timeframe: '1D',
      fractalSimilarity: Math.round(m.similarity * 100),
      fractalDate: m.date,
    }
  })
}

const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
function fmtDateRange(startMs: number, endMs: number): string {
  const s = new Date(startMs)
  const e = new Date(endMs)
  const sy = String(s.getFullYear()).slice(2)
  const ey = String(e.getFullYear()).slice(2)
  const startStr = `${MONTHS[s.getMonth()]} '${sy}`
  const endStr   = `${MONTHS[e.getMonth()]} '${ey}`
  return startStr === endStr ? startStr : `${startStr} → ${endStr}`
}
