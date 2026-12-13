import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { View, Text, StyleSheet, Animated } from 'react-native'
import Svg, { Path, Line } from 'react-native-svg'
import type { OHLCCandle } from '../lib/coingecko'

export const ROUND_MS = 18_000

const DEFAULT_ABOVE = '#F7931A'  // fallback if no brandColor
const RED           = '#EF4444'  // below target

function resolveAboveColor(hex: string): string {
  const c = hex.replace('#', '')
  const r = parseInt(c.slice(0, 2), 16)
  const g = parseInt(c.slice(2, 4), 16)
  const b = parseInt(c.slice(4, 6), 16)
  return r > 180 && g < 110 && b < 110 ? '#ffffff' : hex
}

const WIN_POINTS = 48      // micro-points visible at once (~24 seconds)
const FRAME_MS   = 32      // ~30fps


function expandCandles(candles: OHLCCandle[]): number[] {
  const pts: number[] = []
  for (const c of candles) {
    const r = c.high - c.low
    if (c.close >= c.open) {
      pts.push(c.open)
      pts.push(c.low + r * 0.15)
      pts.push(c.low + r * 0.72)
      pts.push(c.close)
    } else {
      pts.push(c.open)
      pts.push(c.low + r * 0.85)
      pts.push(c.low + r * 0.28)
      pts.push(c.close)
    }
  }
  return pts
}

export function fmtPrice(p: number) {
  if (p >= 1_000_000) return `${(p / 1_000_000).toFixed(2)}M`
  if (p >= 10_000)    return `${(p / 1000).toFixed(1)}k`
  if (p >= 1000)      return p.toFixed(0)
  if (p >= 10)        return p.toFixed(1)
  if (p >= 1)         return p.toFixed(2)
  if (p >= 0.01)      return p.toFixed(4)
  if (p >= 0.000001)  return p.toFixed(7)
  return p.toFixed(10)
}

/** Fill polygon clamped to one side of targetY — no clipPath needed. */
function buildClampedFill(
  pts: { x: number; y: number }[],
  tyY: number,
  mode: 'above' | 'below',
): string {
  if (pts.length < 2) return ''
  const cp = pts.map(p => ({
    x: p.x,
    y: mode === 'above' ? Math.min(p.y, tyY) : Math.max(p.y, tyY),
  }))
  let d = `M${cp[0].x.toFixed(1)},${cp[0].y.toFixed(1)}`
  for (let i = 1; i < cp.length; i++) d += ` L${cp[i].x.toFixed(1)},${cp[i].y.toFixed(1)}`
  d += ` L${cp[cp.length - 1].x.toFixed(1)},${tyY.toFixed(1)}`
  d += ` L${cp[0].x.toFixed(1)},${tyY.toFixed(1)} Z`
  return d
}

/** Split a polyline into above/below-target segments with exact crossing points. */
function buildSplitLinePaths(
  pts: { x: number; y: number }[],
  tyY: number,
): { above: string; below: string } {
  if (pts.length < 2) return { above: '', below: '' }
  const above: string[] = []
  const below: string[] = []
  let lastSide: 'above' | 'below' | null = null

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i]
    const side: 'above' | 'below' = p.y <= tyY ? 'above' : 'below'
    const target = side === 'above' ? above : below

    if (lastSide === null) {
      target.push(`M${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    } else if (side !== lastSide) {
      const prev = pts[i - 1]
      const dy = p.y - prev.y
      const t = dy !== 0 ? (tyY - prev.y) / dy : 0
      const ix = (prev.x + t * (p.x - prev.x)).toFixed(1)
      const iy = tyY.toFixed(1)
      // close previous segment at the crossing
      ;(lastSide === 'above' ? above : below).push(`L${ix},${iy}`)
      // open new segment from the crossing
      target.push(`M${ix},${iy}`, `L${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    } else {
      target.push(`L${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    }
    lastSide = side
  }
  return { above: above.join(' '), below: below.join(' ') }
}

interface Props {
  candles: OHLCCandle[]
  targetPrice: number
  coinSymbol?: string
  timeframe?: string
  brandColor?: string
  width?: number
  height?: number
  instant?: boolean
  onPriceUpdate?: (price: number) => void
}

const PAD = { top: 14, bottom: 26, left: 6, right: 62 }

export default React.memo(function ChartClip({
  candles, targetPrice,
  brandColor = DEFAULT_ABOVE,
  width = 340, height = 200,
  instant = false,
  onPriceUpdate,
}: Props) {
const micro    = useRef<number[]>([])
  const startRef = useRef<number | null>(null)
  const iRef     = useRef<ReturnType<typeof setInterval> | null>(null)
  const yMinRef  = useRef<number | null>(null)
  const yMaxRef  = useRef<number | null>(null)
  const cbRef    = useRef(onPriceUpdate)

  useLayoutEffect(() => { cbRef.current = onPriceUpdate }, [onPriceUpdate])

  const [progress, setProgress] = useState(instant ? 1 : 0)

  const pulse = useRef(new Animated.Value(0)).current
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 500, useNativeDriver: true }),
      ])
    ).start()
    return () => pulse.stopAnimation()
  }, [])

  useEffect(() => {
    const expanded = expandCandles(candles)
    micro.current  = expanded
    yMinRef.current = null
    yMaxRef.current = null

    if (instant) {
      const lo = Math.min(...expanded, targetPrice)
      const hi = Math.max(...expanded, targetPrice)
      const sp = Math.max(hi - lo, Math.abs(hi) * 0.005 || 1)
      yMinRef.current = lo - sp * 0.05
      yMaxRef.current = hi + sp * 0.05
      setProgress(1)
      return
    }

    setProgress(0)
    startRef.current = Date.now()
    if (iRef.current) clearInterval(iRef.current)

    iRef.current = setInterval(() => {
      const pts   = micro.current
      const total = pts.length
      const elapsed = Date.now() - (startRef.current ?? Date.now())
      const p = Math.min(1, elapsed / ROUND_MS)

      if (total > 1) {
        const rawIdx = p * (total - 1)
        const fi  = Math.min(Math.floor(rawIdx), total - 2)
        const fr  = rawIdx - fi
        const cp  = pts[fi] + (pts[fi + 1] - pts[fi]) * fr
        const ws  = Math.max(0, fi - WIN_POINTS)
        const vis = pts.slice(ws, fi + 1)

        if (vis.length > 0) {
          const lo = Math.min(...vis, targetPrice, cp)
          const hi = Math.max(...vis, targetPrice, cp)
          const sp = Math.max(hi - lo, Math.abs(hi) * 0.005 || 1)
          const dMin = lo - sp * 0.05
          const dMax = hi + sp * 0.05
          if (yMinRef.current === null) {
            yMinRef.current = dMin
            yMaxRef.current = dMax
          } else {
            yMinRef.current += (dMin - yMinRef.current) * 0.09
            yMaxRef.current = yMaxRef.current! + (dMax - yMaxRef.current!) * 0.09
          }
        }
        cbRef.current?.(cp)
      }

      setProgress(p)
      if (p >= 1 && iRef.current) clearInterval(iRef.current)
    }, FRAME_MS)

    return () => { if (iRef.current) clearInterval(iRef.current) }
  }, [candles, instant, targetPrice])

  // ─── Geometry ──────────────────────────────────────────────────────────────
  const pts   = micro.current
  const total = pts.length || 1

  const cH = height - PAD.top - PAD.bottom
  const cW = width  - PAD.left - PAD.right

  const rawIdx   = progress * (total - 1)
  const floorIdx = Math.min(Math.floor(rawIdx), total - 2)
  const frac     = rawIdx - floorIdx
  const curPrice = pts[floorIdx] !== undefined
    ? pts[floorIdx] + ((pts[floorIdx + 1] ?? pts[floorIdx]) - pts[floorIdx]) * frac
    : targetPrice

  const yMin = yMinRef.current ?? Math.min(...pts, targetPrice) - 1
  const yMax = yMaxRef.current ?? Math.max(...pts, targetPrice) + 1
  const yRange = Math.max(yMax - yMin, 0.0001)

  const getY = (p: number) => PAD.top + cH - ((p - yMin) / yRange) * cH

  // ── Smooth scrolling X ────────────────────────────────────────────────────
  // rawIdx is a continuous float — using it (not floorIdx integer) makes the
  // entire chart drift leftward smoothly at a constant px/frame rate.
  const effWin = instant ? total - 1 : WIN_POINTS
  const step   = cW / WIN_POINTS
  const dotX   = PAD.left + cW
  const getXByAbsIdx = (absIdx: number) => dotX - (rawIdx - absIdx) * step

  const winStart   = Math.max(0, Math.floor(rawIdx) - effWin)
  const dataPoints = pts.slice(winStart, floorIdx + 1).map((p, i) => ({
    x: getXByAbsIdx(winStart + i),
    y: getY(p),
  }))
  // Interpolated tip is always pinned at the right edge
  const screenPts = [...dataPoints, { x: dotX, y: getY(curPrice) }]

  const targetY  = getY(targetPrice)
  const clampTY  = Math.max(PAD.top - 2, Math.min(PAD.top + cH + 2, targetY))

  const aboveFillPath = buildClampedFill(screenPts, clampTY, 'above')
  const belowFillPath = buildClampedFill(screenPts, clampTY, 'below')
  const { above: aboveLinePath, below: belowLinePath } = buildSplitLinePaths(screenPts, clampTY)

  // ── Time labels (from OHLC timestamps at the bottom of chart) ────────────
  const labelEvery = Math.max(1, Math.round(WIN_POINTS / 12))  // ~4 labels visible
  const tLabels: { x: number; label: string }[] = []
  for (let ci = 0; ci < candles.length; ci++) {
    if (ci % labelEvery !== 0) continue
    const absIdx = ci * 4
    const x = getXByAbsIdx(absIdx)
    if (x < PAD.left + 16 || x > dotX - 16) continue
    const d = new Date(candles[ci].timestamp)
    const label = `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
    tLabels.push({ x, label })
  }

  const targetOnChart    = targetY >= PAD.top - 1 && targetY <= PAD.top + cH + 1
  const targetAboveChart = targetY < PAD.top

  const tip        = screenPts[screenPts.length - 1] ?? { x: dotX, y: getY(curPrice) }
  const aboveColor = resolveAboveColor(brandColor)
  const aboveFill  = `${aboveColor}21`  // 13% opacity for the area fill
  const dotColor   = curPrice >= targetPrice ? aboveColor : RED

  const pulseScale   = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.2] })
  const pulseOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.5, 0] })

  // Dynamic Y grid
  const span2   = yMax - yMin
  const rawStep = Math.max(span2 / 4, 0.0001)
  const mag     = Math.pow(10, Math.floor(Math.log10(rawStep)))
  const nn      = rawStep / mag
  const yStep   = (nn < 1.5 ? 1 : nn < 3.5 ? 2 : nn < 7.5 ? 5 : 10) * mag
  const yLevels: { v: number; y: number }[] = []
  for (let v = Math.ceil(yMin / yStep) * yStep; v <= yMax + yStep * 0.5; v += yStep) {
    const yy = getY(v)
    if (yy >= PAD.top - 2 && yy <= PAD.top + cH + 2) yLevels.push({ v, y: yy })
  }

  return (
    <View style={[s.wrap, { width }]}>
      <View style={{ position: 'relative' }}>
        <Svg width={width} height={height}>
          {/* Faint grid */}
          {yLevels.map(({ v, y }) => (
            <Line key={v}
              x1={PAD.left} y1={y} x2={PAD.left + cW} y2={y}
              stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
          ))}

          {/* Area fill — clamped polygons */}
          {aboveFillPath ? <Path d={aboveFillPath} fill={aboveFill} /> : null}
          {belowFillPath ? <Path d={belowFillPath} fill="#EF444421" /> : null}

          {/* Target dashed line */}
          {targetOnChart && (
            <Line x1={PAD.left} y1={targetY} x2={PAD.left + cW} y2={targetY}
              stroke="rgba(255,255,255,0.35)" strokeWidth={1.2} strokeDasharray="4,4" />
          )}

          {/* Price line — split exactly at target crossing, no clipPath */}
          {aboveLinePath ? (
            <Path d={aboveLinePath} stroke={aboveColor} strokeWidth={2.5}
              fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ) : null}
          {belowLinePath ? (
            <Path d={belowLinePath} stroke={RED} strokeWidth={2.5}
              fill="none" strokeLinecap="round" strokeLinejoin="round" />
          ) : null}
        </Svg>

        {/* Y price labels */}
        {yLevels.map(({ v, y }) => (
          <View key={v} style={[s.yLabel, { top: y - 7 }]}>
            <Text style={s.yTxt}>{fmtPrice(v)}</Text>
          </View>
        ))}

        {/* "Target" pill — right edge when on chart */}
        {targetOnChart && (
          <View style={[s.targetPill, { top: targetY - 11 }]}>
            <Text style={s.targetTxt}>Target</Text>
          </View>
        )}

        {/* Off-screen indicator — left edge */}
        {!targetOnChart && (
          <View style={[s.offPill, {
            top: targetAboveChart ? PAD.top + 3 : PAD.top + cH - 20,
          }]}>
            <Text style={s.offTxt}>{targetAboveChart ? 'Target ▲' : 'Target ▼'}</Text>
          </View>
        )}

        {/* Time labels */}
        {tLabels.map(({ x, label }) => (
          <View key={label + x.toFixed(0)} style={[s.xLabel, { left: x - 18, top: PAD.top + cH + 6 }]}>
            <Text style={s.xTxt}>{label}</Text>
          </View>
        ))}

        {/* Pulse halo */}
        <Animated.View style={[
          s.pulseRing,
          { left: tip.x - 10, top: tip.y - 10,
            backgroundColor: dotColor,
            transform: [{ scale: pulseScale }], opacity: pulseOpacity },
        ]} />

        {/* Dot */}
        <View style={[s.coreDot, { left: tip.x - 4, top: tip.y - 4, backgroundColor: dotColor }]} />
      </View>
    </View>
  )
})

const s = StyleSheet.create({
  wrap:      { backgroundColor: '#0a0a0a', borderRadius: 16, overflow: 'hidden' },
  yLabel:    { position: 'absolute', right: 4, width: 56 },
  yTxt:      { fontSize: 9.5, color: 'rgba(255,255,255,0.3)', textAlign: 'right' },
  targetPill: {
    position: 'absolute', right: 4,
    backgroundColor: 'rgba(229,229,234,0.9)', borderRadius: 20,
    paddingHorizontal: 8, paddingVertical: 2,
  },
  targetTxt: { fontSize: 10, fontWeight: '700', color: '#000' },
  offPill: {
    position: 'absolute', left: PAD.left + 6,
    backgroundColor: 'rgba(70,70,70,0.8)', borderRadius: 20,
    paddingHorizontal: 8, paddingVertical: 3,
  },
  offTxt:    { fontSize: 10, fontWeight: '600', color: 'rgba(255,255,255,0.75)' },
  pulseRing: { position: 'absolute', width: 20, height: 20, borderRadius: 10 },
  coreDot:   { position: 'absolute', width: 8, height: 8, borderRadius: 4, borderWidth: 1.5, borderColor: '#000' },
  xLabel:    { position: 'absolute', width: 36 },
  xTxt:      { fontSize: 9, color: 'rgba(255,255,255,0.3)', textAlign: 'center' },
})
