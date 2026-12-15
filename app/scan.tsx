import React, { useRef, useState, useCallback, useMemo } from 'react'
import {
  View, Text, Pressable, StyleSheet, ActivityIndicator,
  Alert, Animated, Dimensions, PanResponder, ScrollView,
  Modal, Image, TextInput, KeyboardAvoidingView, Platform,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as ImagePicker from 'expo-image-picker'
import { router } from 'expo-router'
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg'
import { Ico } from '../components/Icon'
import { extractChartSeries } from '../lib/chartExtract'
import { findFractalMatches, fractalMatchesToClips, type FractalMatch } from '../lib/fractalMatch'
import { searchCoin, searchCoins, fetchOHLC, type OHLCCandle, type CoinSearchResult } from '../lib/coingecko'
import { useGameStore } from '../stores/useGameStore'
import LiveCandleChart from '../components/LiveCandleChart'

type Stage = 'camera' | 'processing' | 'confirm' | 'results'

const { width: SW, height: SH } = Dimensions.get('window')

// Cards +15% from original 234×184
const CARD_W = 269
const CARD_H = 212
const SIDE = 136
const STEP = 220   // px drag per card unit — higher = less sensitive
const DECK_H = CARD_H + 24

const UP_C = '#e4e4e7'
const DN_C = '#3b82f6'

// ── Chart helpers ──────────────────────────────────────────────────────────
const MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec']
function fmtDate(ts: number) {
  const d = new Date(ts)
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}
function fmtPrice(p: number): string {
  if (p >= 1_000_000) return `$${(p / 1_000_000).toFixed(1)}M`
  if (p >= 1000) return `$${(p / 1000).toFixed(1)}K`
  if (p >= 1) return `$${p.toFixed(2)}`
  if (p >= 0.01) return `$${p.toFixed(4)}`
  return `$${p.toPrecision(3)}`
}

// ── Match card chart — candlesticks + date x-axis + price y-axis ───────────
function MiniChart({ candles, revealCandle }: { candles: OHLCCandle[]; revealCandle: OHLCCandle }) {
  const W = CARD_W - 24
  const H = 128        // taller chart now that card is bigger
  const PT = 4
  const PB = 16
  const PL = 2
  const PR = 48
  const CH = H - PT - PB
  const CW = W - PL - PR

  const allC = useMemo(() => [...candles, revealCandle], [candles, revealCandle])
  const lo = useMemo(() => Math.min(...allC.map((c) => c.low)), [allC])
  const hi = useMemo(() => Math.max(...allC.map((c) => c.high)), [allC])
  const R = Math.max(hi - lo, hi * 0.001)
  const st = CW / allC.length
  const cw = Math.max(1.5, st * 0.6)

  const X = (i: number) => PL + i * st + st / 2
  const Y = (p: number) => PT + (1 - (p - lo) / R) * CH
  const revealX = PL + candles.length * st

  // 3 y-axis price labels
  const yLabels = [hi, (hi + lo) / 2, lo].map((p) => ({ p, y: Y(p) }))

  // 3 x-axis date labels (start, mid, last preview candle)
  const xIdxs = [0, Math.floor((candles.length - 1) / 2), candles.length - 1]
  const xLabels = xIdxs.map((i) => ({ i, label: candles[i] ? fmtDate(candles[i].timestamp) : '' }))

  return (
    <Svg width={W} height={H}>
      {/* Grid lines */}
      {[0.25, 0.5, 0.75].map((f) => {
        const gy = PT + f * CH
        return (
          <Line key={f} x1={PL} y1={gy} x2={W - PR + 2} y2={gy}
            stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
        )
      })}

      {/* Y-axis labels */}
      {yLabels.map(({ p, y }, idx) => (
        <SvgText key={idx} x={W - 1} y={y + 3}
          fill="rgba(255,255,255,0.4)" fontSize={8} textAnchor="end">
          {fmtPrice(p)}
        </SvgText>
      ))}

      {/* X-axis baseline */}
      <Line x1={PL} y1={PT + CH} x2={W - PR + 2} y2={PT + CH}
        stroke="rgba(255,255,255,0.07)" strokeWidth={1} />

      {/* Reveal zone */}
      <Rect x={revealX} y={PT} width={W - PR - revealX} height={CH}
        fill="rgba(255,255,255,0.05)" />
      <Line x1={revealX} y1={PT} x2={revealX} y2={PT + CH}
        stroke="rgba(255,255,255,0.2)" strokeWidth={1} />

      {/* Candles */}
      {allC.map((c, i) => {
        const isUp = c.close >= c.open
        const color = isUp ? UP_C : DN_C
        const x = X(i)
        const bt = Y(Math.max(c.open, c.close))
        const bb = Y(Math.min(c.open, c.close))
        const bh = Math.max(1, bb - bt)
        return (
          <React.Fragment key={i}>
            <Line x1={x} y1={Y(c.high)} x2={x} y2={Y(c.low)} stroke={color} strokeWidth={1} />
            <Rect x={x - cw / 2} y={bt} width={cw} height={bh} fill={color} />
          </React.Fragment>
        )
      })}

      {/* X-axis date labels */}
      {xLabels.map(({ i, label }) => (
        <SvgText key={i} x={X(i)} y={H - 3}
          fill="rgba(255,255,255,0.35)" fontSize={7} textAnchor="middle">
          {label}
        </SvgText>
      ))}
    </Svg>
  )
}

// ── Scan pattern chart — synthetic candles from normalized series ───────────
function ScanCandles({
  series, width, height, startDate, endDate, yTop, yMid, yBot,
}: {
  series: number[]; width: number; height: number
  startDate?: string | null; endDate?: string | null
  yTop?: string | null; yMid?: string | null; yBot?: string | null
}) {
  if (series.length < 2) return null
  const PT = 4
  const PB = 15
  const PL = 2
  // Wider right padding when we have real labels (can be "400.00M")
  const PR = (yTop || yMid || yBot) ? 54 : 36
  const CH = height - PT - PB
  const CW = width - PL - PR

  const minV = Math.min(...series)
  const maxV = Math.max(...series)
  const R = Math.max(maxV - minV, 0.01)

  const candles = series.map((close, i) => {
    const open = i === 0 ? close : series[i - 1]
    const h = Math.min(1, Math.max(open, close) + R * 0.08)
    const l = Math.max(0, Math.min(open, close) - R * 0.08)
    return { open, close, high: h, low: l }
  })

  const st = CW / candles.length
  const cw = Math.max(2, st * 0.65)

  const X = (i: number) => PL + i * st + st / 2
  const Y = (v: number) => PT + (1 - (v - minV) / R) * CH

  // Y-axis: use real extracted labels if available, otherwise blank
  const yLabels: { label: string; y: number }[] = [
    { label: yTop ?? '', y: Y(maxV) },
    { label: yMid ?? '', y: Y((maxV + minV) / 2) },
    { label: yBot ?? '', y: Y(minV) },
  ]

  // X-axis: use real dates if extracted, otherwise "D1/Dmid/Dlast"
  const xIdxs = [0, Math.round(series.length / 2 - 1), series.length - 1]
  const xLabels: string[] = (() => {
    if (startDate && endDate) {
      const s = new Date(startDate).getTime()
      const e = new Date(endDate).getTime()
      return [0, 0.5, 1].map((f) => fmtDate(s + (e - s) * f))
    }
    return xIdxs.map((i) => `D${i + 1}`)
  })()

  return (
    <Svg width={width} height={height}>
      {[0.25, 0.5, 0.75].map((f) => (
        <Line key={f} x1={PL} y1={PT + f * CH} x2={width - PR + 2} y2={PT + f * CH}
          stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
      ))}

      {yLabels.map(({ label, y }, idx) => label ? (
        <SvgText key={idx} x={width - 1} y={y + 3}
          fill="rgba(255,255,255,0.5)" fontSize={9} textAnchor="end">
          {label}
        </SvgText>
      ) : null)}

      <Line x1={PL} y1={PT + CH} x2={width - PR + 2} y2={PT + CH}
        stroke="rgba(255,255,255,0.07)" strokeWidth={1} />

      {candles.map((c, i) => {
        const isUp = c.close >= c.open
        const color = isUp ? UP_C : DN_C
        const x = X(i)
        const bt = Y(Math.max(c.open, c.close))
        const bb = Y(Math.min(c.open, c.close))
        const bh = Math.max(1, bb - bt)
        return (
          <React.Fragment key={i}>
            <Line x1={x} y1={Y(c.high)} x2={x} y2={Y(c.low)} stroke={color} strokeWidth={1} />
            <Rect x={x - cw / 2} y={bt} width={cw} height={bh} fill={color} />
          </React.Fragment>
        )
      })}

      {xIdxs.map((idx, pos) => (
        <SvgText key={idx} x={X(idx)} y={height - 3}
          fill="rgba(255,255,255,0.35)" fontSize={7} textAnchor="middle">
          {xLabels[pos]}
        </SvgText>
      ))}
    </Svg>
  )
}


// ── Real OHLC chart for the scanned coin (no synthetic candles) ───────────
function RealScanChart({ candles, width, height }: { candles: OHLCCandle[]; width: number; height: number }) {
  const PT = 8, PB = 20, PL = 2, PR = 58
  const CH = height - PT - PB
  const CW = width - PL - PR

  const lo = Math.min(...candles.map((c) => c.low))
  const hi = Math.max(...candles.map((c) => c.high))
  const R = Math.max(hi - lo, hi * 0.001)

  const st = CW / candles.length
  const cw = Math.max(1.5, st * 0.6)

  const X = (i: number) => PL + i * st + st / 2
  const Y = (p: number) => PT + (1 - (p - lo) / R) * CH

  const yLabels = [hi, (hi + lo) / 2, lo].map((p) => ({ p, y: Y(p) }))
  const xIdxs   = [0, Math.floor(candles.length / 2), candles.length - 1]

  return (
    <Svg width={width} height={height}>
      {[0.25, 0.5, 0.75].map((f) => (
        <Line key={f} x1={PL} y1={PT + f * CH} x2={width - PR + 2} y2={PT + f * CH}
          stroke="rgba(255,255,255,0.05)" strokeWidth={1} />
      ))}

      {yLabels.map(({ p, y }, idx) => (
        <SvgText key={idx} x={width - 1} y={y + 3}
          fill="rgba(255,255,255,0.5)" fontSize={9} textAnchor="end">
          {fmtPrice(p)}
        </SvgText>
      ))}

      <Line x1={PL} y1={PT + CH} x2={width - PR + 2} y2={PT + CH}
        stroke="rgba(255,255,255,0.07)" strokeWidth={1} />

      {candles.map((c, i) => {
        const isUp = c.close >= c.open
        const color = isUp ? UP_C : DN_C
        const x = X(i)
        const bt = Y(Math.max(c.open, c.close))
        const bb = Y(Math.min(c.open, c.close))
        const bh = Math.max(1, bb - bt)
        return (
          <React.Fragment key={i}>
            <Line x1={x} y1={Y(c.high)} x2={x} y2={Y(c.low)} stroke={color} strokeWidth={1} />
            <Rect x={x - cw / 2} y={bt} width={cw} height={bh} fill={color} />
          </React.Fragment>
        )
      })}

      {xIdxs.map((i) => candles[i] ? (
        <SvgText key={i} x={X(i)} y={height - 3}
          fill="rgba(255,255,255,0.35)" fontSize={7} textAnchor="middle">
          {fmtDate(candles[i].timestamp)}
        </SvgText>
      ) : null)}
    </Svg>
  )
}

const IV_OPTS = [
  { label: '1m', value: '1m' },
  { label: '5m', value: '5m' },
  { label: '15m', value: '15m' },
  { label: '1h', value: '1h' },
  { label: '4h', value: '4h' },
  { label: '1D', value: '1d' },
] as const

// ── Tap-to-fullscreen modal ────────────────────────────────────────────────
function MatchModal({
  match, onClose, scannedCoinSymbol, scannedSeries,
}: {
  match: FractalMatch
  onClose: () => void
  scannedCoinSymbol: string | null
  scannedSeries: number[]
}) {
  const [chartInterval, setChartInterval] = useState<string>('1d')
  const [showOverlay, setShowOverlay] = useState(false)
  const gain = ((match.revealCandle.close - match.revealCandle.open) / match.revealCandle.open) * 100
  const CHART_H = Math.round(SH * 0.44)

  return (
    <Modal animationType="slide" transparent visible statusBarTranslucent>
      <View style={mm.overlay}>
        <Pressable style={mm.backdrop} onPress={onClose} />
        <View style={mm.sheet}>
          <View style={mm.handle} />

          {/* Header */}
          <View style={mm.head}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {match.iconUrl ? (
                <Image source={{ uri: match.iconUrl }} style={mm.icon} />
              ) : (
                <View style={[mm.icon, { backgroundColor: '#222' }]} />
              )}
              <View>
                <Text style={mm.coin}>{match.coinSymbol}</Text>
                <Text style={mm.meta}>{match.date}</Text>
              </View>
            </View>
            <Pressable style={mm.closeBtn} onPress={onClose}>
              <Ico name="x" size={18} color="#fff" />
            </Pressable>
          </View>

          {/* Native interval buttons — above chart */}
          <View style={mm.intervals}>
            {IV_OPTS.map(({ label, value }) => (
              <Pressable
                key={value}
                style={[mm.ivBtn, chartInterval === value && mm.ivBtnOn]}
                onPress={() => setChartInterval(value)}
              >
                <Text style={[mm.ivTxt, chartInterval === value && mm.ivTxtOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>

          {/* Chart (100% CoinGecko OHLC via zero-key backend proxy) */}
          <LiveCandleChart
            coinId={match.coinId}
            coinSymbol={match.coinSymbol}
            matchStart={match.matchStart}
            matchEnd={match.matchEnd}
            width={SW}
            height={CHART_H}
            interval={chartInterval}
            overlaySeries={showOverlay ? scannedSeries : undefined}
            fallbackCandles={[...match.candles, match.revealCandle]}
          />

          {/* Stats — 2 clean label/value rows */}
          <View style={mm.statsSection}>
            <View style={mm.statRowItem}>
              <Text style={mm.statRowLabel}>What happened next</Text>
              <Text style={[mm.statRowValue, { color: gain >= 0 ? '#30d158' : '#ff453a' }]}>
                {gain >= 0 ? '▲' : '▼'} {Math.abs(gain).toFixed(2)}%
              </Text>
            </View>
            <View style={mm.statSep} />
            <View style={mm.statRowItem}>
              <Text style={mm.statRowLabel}>Match</Text>
              <Text style={mm.statRowValue}>
                {Math.round(match.similarity * 100)}%
              </Text>
            </View>
          </View>

          {/* Overlay button */}
          <Pressable
            style={[mm.overlayBtn, showOverlay && mm.overlayBtnOn]}
            onPress={() => setShowOverlay((v) => !v)}
          >
            <View style={[mm.overlayDot, showOverlay && mm.overlayDotOn]} />
            <Text style={[mm.overlayBtnTxt, showOverlay && mm.overlayBtnTxtOn]}>
              Overlay my {scannedCoinSymbol ?? 'scan'}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

export default function ScanScreen() {
  const [permission, requestPermission] = useCameraPermissions()
  const cameraRef = useRef<CameraView>(null)
  const [cameraReady, setCameraReady] = useState(false)
  const [stage, setStage] = useState<Stage>('camera')
  const [status, setStatus] = useState('')
  const [matches, setMatches] = useState<FractalMatch[]>([])
  const [activeIdx, setActiveIdx] = useState(0)
  const [coinHint, setCoinHint] = useState('')
  const [confirmedTicker, setConfirmedTicker] = useState('')
  const [scannedSeries, setScannedSeries] = useState<number[]>([])
  const [scannedB64, setScannedB64] = useState<string>('')
  const [scanStartDate, setScanStartDate] = useState<string | null>(null)
  const [scanEndDate, setScanEndDate] = useState<string | null>(null)
  const [scanYTop, setScanYTop] = useState<string | null>(null)
  const [scanYMid, setScanYMid] = useState<string | null>(null)
  const [scanYBot, setScanYBot] = useState<string | null>(null)
  const [scannedCoinCandles, setScannedCoinCandles] = useState<OHLCCandle[] | null>(null)
  const [scannedCoinIcon, setScannedCoinIcon] = useState<string | null>(null)
  const [scannedCoinSymbol, setScannedCoinSymbol] = useState<string | null>(null)
  const [fullscreenMatch, setFullscreenMatch] = useState<FractalMatch | null>(null)
  const [searchResults, setSearchResults] = useState<CoinSearchResult[]>([])
  const [selectedResult, setSelectedResult] = useState<CoinSearchResult | null>(null)
  const [isSearching, setIsSearching] = useState(false)
  const setPendingFractalClips = useGameStore((s) => s.setPendingFractalClips)

  const handlePlayMatches = useCallback(() => {
    if (matches.length === 0) return
    const clips = fractalMatchesToClips(matches)
    setPendingFractalClips(clips)
    router.push({ pathname: '/queue', params: { source: 'fractal' } })
  }, [matches, setPendingFractalClips])

  // ── Stacked carousel state ───────────────────────────────────────
  const posAnim = useRef(new Animated.Value(0)).current
  const posIdxRef = useRef(0)
  const matchesLenRef = useRef(0)
  const dragStartRef = useRef(0)
  const velRef = useRef(0)
  const lastDrag = useRef({ x: 0, t: 0 })

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gs) =>
        Math.abs(gs.dx) > 6 && Math.abs(gs.dx) > Math.abs(gs.dy),
      onPanResponderGrant: (e) => {
        posAnim.stopAnimation()
        dragStartRef.current = posIdxRef.current
        velRef.current = 0
        lastDrag.current = { x: e.nativeEvent.pageX, t: Date.now() }
      },
      onPanResponderMove: (e, gs) => {
        const now = Date.now()
        const dt = Math.max(1, now - lastDrag.current.t)
        velRef.current = (e.nativeEvent.pageX - lastDrag.current.x) / dt
        lastDrag.current = { x: e.nativeEvent.pageX, t: now }

        const last = matchesLenRef.current - 1
        let p = dragStartRef.current - gs.dx / STEP
        if (p < 0) p *= 0.3
        if (p > last) p = last + (p - last) * 0.3
        posAnim.setValue(p)
      },
      onPanResponderRelease: (_, gs) => {
        const last = matchesLenRef.current - 1
        const from = dragStartRef.current
        const fromInt = Math.round(from)
        const momentum = velRef.current * 160  // px/ms * assumed 160ms window
        let t = Math.round(from - (gs.dx + momentum) / STEP)
        t = Math.max(fromInt - 1, Math.min(fromInt + 1, t))
        t = Math.max(0, Math.min(last, t))
        posIdxRef.current = t
        setActiveIdx(t)
        Animated.spring(posAnim, {
          toValue: t,
          useNativeDriver: false,
          tension: 60,
          friction: 10,
        }).start()
      },
    }),
  ).current

  // ── Live coin search for confirm stage ──────────────────────────
  React.useEffect(() => {
    if (stage !== 'confirm') return
    setSelectedResult(null)
    if (!confirmedTicker.trim()) { setSearchResults([]); return }
    const id = setTimeout(async () => {
      setIsSearching(true)
      try {
        const results = await searchCoins(confirmedTicker)
        setSearchResults(results)
        if (results.length > 0) setSelectedResult(results[0])
      } finally { setIsSearching(false) }
    }, 350)
    return () => clearTimeout(id)
  }, [confirmedTicker, stage])

  // ── Helpers ──────────────────────────────────────────────────────
  const gainPct = (m: FractalMatch) =>
    ((m.revealCandle.close - m.revealCandle.open) / m.revealCandle.open) * 100

  // Phase 1: Claude extracts shape + coinHint → stop at confirm screen
  async function processBase64(b64: string) {
    setScannedB64(b64)
    setStatus('Reading chart…')
    const { series, coinHint: hint, startDate, endDate, yTop, yMid, yBot } = await extractChartSeries(b64)
    setScannedSeries(series)
    setCoinHint(hint ?? '')
    setConfirmedTicker(hint ?? '')   // pre-fill for user to confirm/correct
    setScanStartDate(startDate ?? null)
    setScanEndDate(endDate ?? null)
    setScanYTop(yTop ?? null)
    setScanYMid(yMid ?? null)
    setScanYBot(yBot ?? null)
    setScannedCoinCandles(null)
    setScannedCoinIcon(null)
    setScannedCoinSymbol(null)
    setStage('confirm')
  }

  // Phase 2: user confirmed the ticker → fetch real chart + fractal matches
  async function runMatching(ticker: string, preResolved?: {id: string; symbol: string; iconUrl: string}) {
    const t = ticker.trim().toUpperCase()
    setStage('processing')
    setStatus(`Scanning for ${t || 'matches'}…`)
    setSearchResults([])
    setSelectedResult(null)

    const capturedSeries    = scannedSeries
    const capturedStartDate = scanStartDate
    const capturedEndDate   = scanEndDate

    const realChartPromise = t ? (async () => {
      try {
        const coinResult = preResolved ?? await searchCoin(t)
        if (!coinResult) return
        setScannedCoinSymbol(coinResult.symbol)
        setScannedCoinIcon(coinResult.iconUrl || null)
        const allCandles = await fetchOHLC(coinResult.id, 365)
        if (!allCandles.length) return
        let filtered = allCandles
        if (capturedStartDate && capturedEndDate) {
          const from = new Date(capturedStartDate).getTime()
          const to   = new Date(capturedEndDate).getTime()
          const inRange = allCandles.filter((c) => c.timestamp >= from && c.timestamp <= to)
          if (inRange.length >= 3) filtered = inRange
        }
        setScannedCoinCandles(filtered)
      } catch { /* fall back to synthetic */ }
    })() : Promise.resolve()

    const [found] = await Promise.all([
      findFractalMatches(capturedSeries, 5, capturedStartDate, capturedEndDate),
      realChartPromise,
    ])

    if (found.length === 0) {
      Alert.alert('No matches', 'Could not load historical data. Check your connection and try again.')
      setStage('camera')
      return
    }
    matchesLenRef.current = found.length
    posIdxRef.current = 0
    posAnim.setValue(0)
    setMatches(found)
    setActiveIdx(0)
    setStage('results')
  }

  const handleCapture = useCallback(async () => {
    if (!cameraRef.current || !cameraReady) {
      Alert.alert('Camera not ready', 'Wait a moment and try again')
      return
    }
    try {
      const photo = await cameraRef.current.takePictureAsync({ quality: 0.5, base64: true })
      if (!photo?.base64) throw new Error('No image data returned')
      setStage('processing')
      setStatus('Capturing…')
      await processBase64(photo.base64)
    } catch (e) {
      Alert.alert('Error', (e as Error).message)
      setStage('camera')
    }
  }, [cameraReady])

  const handleUpload = useCallback(async () => {
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.7,
        base64: true,
        allowsEditing: false,
      })
      if (result.canceled || !result.assets[0]?.base64) return
      setStage('processing')
      await processBase64(result.assets[0].base64)
    } catch (e) {
      Alert.alert('Error', (e as Error).message)
      setStage('camera')
    }
  }, [])

  if (!permission) return <View style={s.safe} />

  if (!permission.granted) {
    let py = 26
    const permBars = [2, 1, -1, 2, 1, -1, 2, 1, 2, -1, 2, 1, -1, 2, 1, 2, -1, 1].map((d, i) => {
      const o = py
      const c = py + d * 1.4
      py = c
      return { x: i * 11 + 8, t: Math.min(o, c), b: Math.max(o, c), col: d > 0 ? '#4c7dff' : '#e8e8e8' }
    })

    return (
      <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
        <View style={s.permPage}>
          <Pressable style={s.permCloseBtn} onPress={() => router.back()} hitSlop={8}>
            <Ico name="x" size={18} color="#bbb" />
          </Pressable>

          <View style={s.permFrameWrap}>
            <View style={s.permFrame}>
              <View style={[s.permCorner, s.permTl]} />
              <View style={[s.permCorner, s.permTr]} />
              <View style={[s.permCorner, s.permBl]} />
              <View style={[s.permCorner, s.permBr]} />
              <Svg viewBox="0 0 210 72" width={200} height={72}>
                {permBars.map((bar, i) => (
                  <React.Fragment key={i}>
                    <Line x1={bar.x} x2={bar.x} y1={bar.t - 3} y2={bar.b + 3} stroke={bar.col} strokeWidth={1} />
                    <Rect x={bar.x - 3} y={bar.t} width={6} height={Math.max(bar.b - bar.t, 1.5)} rx={1} fill={bar.col} />
                  </React.Fragment>
                ))}
              </Svg>
            </View>
          </View>

          <View style={s.permCopy}>
            <Text style={s.permTitle}>Scan a chart</Text>
            <Text style={s.permSub}>
              Point your camera at a price chart on any screen. The camera's only on while this screen is open.
            </Text>
          </View>

          <View style={{ flex: 1 }} />

          <View style={s.permFooter}>
            <Pressable style={s.permPrimaryBtn} onPress={requestPermission}>
              <Ico name="camera" size={18} color="#000" />
              <Text style={s.permPrimaryTxt}>Allow camera</Text>
            </Pressable>
            <Pressable style={s.permSecondaryBtn} onPress={handleUpload}>
              <Ico name="photo" size={18} color="#fff" />
              <Text style={s.permSecondaryTxt}>Upload a screenshot</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    )
  }

  // ── Camera ───────────────────────────────────────────────────────
  if (stage === 'camera') {
    return (
      <View style={s.cameraWrap}>
        <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          facing="back"
          onCameraReady={() => setCameraReady(true)}
        />
        <View style={s.overlay}>
          <View style={s.frameTop} />
          <View style={s.frameRow}>
            <View style={s.frameSide} />
            <View style={s.frameWindow}>
              <View style={[s.corner, s.tl]} />
              <View style={[s.corner, s.tr]} />
              <View style={[s.corner, s.bl]} />
              <View style={[s.corner, s.br]} />
            </View>
            <View style={s.frameSide} />
          </View>
          <View style={s.frameBottom}>
            <Text style={s.frameHint}>
              {cameraReady ? 'Point at any price chart' : 'Starting camera…'}
            </Text>
          </View>
        </View>
        <View style={s.captureRow}>
          <Pressable style={s.uploadBtn} onPress={handleUpload}>
            <Ico name="upload" size={20} color="#fff" />
          </Pressable>
          <Pressable
            style={[s.captureBtn, !cameraReady && s.captureBtnOff]}
            onPress={handleCapture}
          >
            <View style={[s.captureBtnInner, !cameraReady && s.captureBtnInnerOff]} />
          </Pressable>
          <View style={{ width: 48 }} />
        </View>
        <Pressable style={s.closeBtn} onPress={() => router.back()}>
          <Ico name="x" size={22} color="#fff" />
        </Pressable>
      </View>
    )
  }

  // ── Processing ───────────────────────────────────────────────────
  if (stage === 'processing') {
    return (
      <SafeAreaView style={s.safe}>
        <View style={s.center}>
          <ActivityIndicator size="large" color="#e4e4e7" />
          <Text style={s.procText}>{status}</Text>
        </View>
      </SafeAreaView>
    )
  }

  // ── Confirm ticker ───────────────────────────────────────────────
  if (stage === 'confirm') {
    const ctaSymbol = selectedResult?.symbol ?? (confirmedTicker.trim() ? confirmedTicker.toUpperCase() : null)
    return (
      <SafeAreaView style={s.safe}>
        {/* Nav */}
        <View style={s.confirmNav}>
          <Pressable style={s.circleBtn} onPress={() => setStage('camera')}>
            <Ico name="chevronLeft" size={18} color="#e5e5ea" />
          </Pressable>
          <Text style={s.confirmNavTitle}>Confirm coin</Text>
          <Pressable onPress={() => runMatching('')} style={{ paddingHorizontal: 4 }}>
            <Text style={s.confirmNavSkip}>Skip</Text>
          </Pressable>
        </View>

        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={s.confirmScrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Chart thumbnail + Retake */}
            {scannedB64 ? (
              <View style={s.confirmThumbWrap}>
                <Image
                  source={{ uri: `data:image/jpeg;base64,${scannedB64}` }}
                  style={s.confirmThumb}
                  resizeMode="cover"
                />
                <Pressable style={s.retakeBadge} onPress={() => setStage('camera')}>
                  <Ico name="camera" size={12} color="#fff" />
                  <Text style={s.retakeBadgeTxt}>Retake</Text>
                </Pressable>
              </View>
            ) : null}

            <Text style={s.confirmTitle}>Which coin is this?</Text>
            <Text style={s.confirmSub}>Type the ticker shown on the chart.</Text>

            {/* Input row with $ prefix + clear */}
            <View style={s.confirmInputWrap}>
              <Text style={s.confirmDollar}>$</Text>
              <TextInput
                style={s.confirmInput}
                value={confirmedTicker}
                onChangeText={(t) => setConfirmedTicker(t.toUpperCase())}
                autoCapitalize="characters"
                autoCorrect={false}
                autoFocus
                placeholder="TROLL"
                placeholderTextColor="rgba(255,255,255,0.15)"
                returnKeyType="go"
                onSubmitEditing={() => {
                  const r = selectedResult ? { id: selectedResult.id, symbol: selectedResult.symbol, iconUrl: selectedResult.iconUrl } : undefined
                  runMatching(confirmedTicker, r)
                }}
              />
              {confirmedTicker.length > 0 && (
                <Pressable
                  hitSlop={8}
                  onPress={() => { setConfirmedTicker(''); setSearchResults([]); setSelectedResult(null) }}
                >
                  <Ico name="x" size={16} color="rgba(255,255,255,0.3)" />
                </Pressable>
              )}
            </View>

            {/* Search results dropdown */}
            {searchResults.length > 0 && (
              <View style={s.confirmResults}>
                {searchResults.map((r, i) => (
                  <React.Fragment key={r.id}>
                    {i > 0 && <View style={s.confirmResultSep} />}
                    <Pressable style={s.confirmResultRow} onPress={() => setSelectedResult(r)}>
                      {r.thumb ? (
                        <Image source={{ uri: r.thumb }} style={s.confirmAvatar} />
                      ) : (
                        <View style={[s.confirmAvatar, s.confirmAvatarFallback]}>
                          <Text style={s.confirmAvatarTxt}>{r.symbol[0]}</Text>
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={s.confirmResultName}>{r.name}</Text>
                        <Text style={s.confirmResultMeta}>
                          ${r.symbol} · {r.rank ? `rank ${r.rank.toLocaleString()}` : 'unranked'}
                        </Text>
                      </View>
                      {selectedResult?.id === r.id && (
                        <Ico name="check" size={16} color="#3b82f6" />
                      )}
                    </Pressable>
                  </React.Fragment>
                ))}
              </View>
            )}

            {confirmedTicker.length > 0 && searchResults.length === 0 && !isSearching && (
              <Text style={s.confirmNoResults}>No matches found</Text>
            )}

            {searchResults.length > 0 && (
              <Text style={s.confirmAttrib}>Data by CoinGecko API</Text>
            )}
          </ScrollView>

          {/* CTA button — ported from HTML: height 54, borderRadius 27, 17px/500 */}
          <View style={s.confirmFooter}>
            <Pressable
              style={[s.confirmCtaBtn, !ctaSymbol && { opacity: 0.45 }]}
              onPress={() => {
                const r = selectedResult ? { id: selectedResult.id, symbol: selectedResult.symbol, iconUrl: selectedResult.iconUrl } : undefined
                runMatching(confirmedTicker, r)
              }}
            >
              <Text style={s.confirmCtaTxt}>
                {ctaSymbol ? `Find matches for $${ctaSymbol}` : 'Find matches'}
              </Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    )
  }

  // ── Results ──────────────────────────────────────────────────────
  const activeMatch = matches[activeIdx]
  const upCount = matches.filter((m) => m.answer === 'up').length
  const avgNextPct = matches.length
    ? matches.reduce((acc, m) => acc + gainPct(m), 0) / matches.length
    : 0

  return (
    <SafeAreaView style={s.safe}>
      {/* Header */}
      <View style={s.header}>
        <Pressable onPress={() => setStage('camera')} style={s.circleBtn}>
          <Ico name="x" size={18} color="#e5e5ea" />
        </Pressable>
        <Text style={s.logo}>fracs</Text>
        <View style={{ width: 44 }} />
      </View>

      <Text style={s.scanSub}>
        {coinHint || matches[activeIdx]?.coinSymbol || ''} scan
      </Text>
      <Text style={s.scanTitle}>{matches.length} fractal matches</Text>
      <Text style={s.scanAttrib}>
        {matches.length > 0
          ? `${upCount}/${matches.length} moved up · avg ${avgNextPct >= 0 ? '+' : ''}${avgNextPct.toFixed(1)}% · CoinGecko OHLC`
          : 'Historical OHLC powered by CoinGecko'}
      </Text>

      {/* ── Stacked card deck ─────────────────────────────────────── */}
      <View style={s.deckOuter} {...panResponder.panHandlers}>
        {matches.map((m, i) => {
          const isUp = m.answer === 'up'
          // translateX: a<=1 → p*SIDE; a>1 → s*(SIDE+(a-1)*SIDE*0.45)
          const tx2 = SIDE + SIDE * 0.45  // at abs(offset)=2
          const translateX = posAnim.interpolate({
            inputRange: [i - 2, i - 1, i, i + 1, i + 2],
            outputRange: [tx2, SIDE, 0, -SIDE, -tx2],
            extrapolate: 'clamp',
          })
          const translateY = posAnim.interpolate({
            inputRange: [i - 2, i - 1, i, i + 1, i + 2],
            outputRange: [18, 14, 0, 14, 18],
            extrapolate: 'clamp',
          })
          const scale = posAnim.interpolate({
            inputRange: [i - 2, i - 1, i, i + 1, i + 2],
            outputRange: [0.68, 0.78, 1, 0.78, 0.68],
            extrapolate: 'clamp',
          })
          const opacity = posAnim.interpolate({
            inputRange: [i - 2, i - 1.5, i - 1, i, i + 1, i + 1.5, i + 2],
            outputRange: [0, 0.5, 1, 1, 1, 0.5, 0],
            extrapolate: 'clamp',
          })
          const shadeOpacity = posAnim.interpolate({
            inputRange: [i - 1, i - 0.5, i, i + 0.5, i + 1],
            outputRange: [0.4, 0.2, 0, 0.2, 0.4],
            extrapolate: 'clamp',
          })

          return (
            <Animated.View
              key={i}
              style={[
                s.card,
                {
                  zIndex: 100 - Math.abs(i - activeIdx) * 10,
                  transform: [{ translateX }, { translateY }, { scale }],
                  opacity,
                },
              ]}
            >
              <Pressable
                style={{ flex: 1 }}
                onPress={() => { if (i === activeIdx) setFullscreenMatch(m) }}
              >
                {/* Row 1: coin icon + name + date range */}
                <View style={s.cardHead}>
                  <View style={s.cardCoinRow}>
                    {m.iconUrl ? (
                      <Image source={{ uri: m.iconUrl }} style={s.coinIcon} />
                    ) : (
                      <View style={[s.coinIcon, { backgroundColor: '#2a2a2a' }]} />
                    )}
                    <Text style={s.cardCoin}>{m.coinSymbol}</Text>
                  </View>
                  <Text style={s.cardDate}>{m.date}</Text>
                </View>

                {/* Candlestick chart */}
                <MiniChart candles={m.candles} revealCandle={m.revealCandle} />

                {/* Row 3: after% | match% */}
                <View style={s.cardFoot}>
                  <View style={s.footStat}>
                    <Text style={[s.footNum, { color: isUp ? UP_C : DN_C }]}>
                      {isUp ? '+' : '–'}{Math.abs(gainPct(m)).toFixed(1)}%
                    </Text>
                    <Text style={s.footLabel}>after</Text>
                  </View>
                  <View style={s.footDivider} />
                  <View style={s.footStat}>
                    <Text style={s.footNum}>{Math.round(m.similarity * 100)}%</Text>
                    <Text style={s.footLabel}>match</Text>
                  </View>
                </View>
              </Pressable>

              {/* Shade overlay — darkens card when not active */}
              <Animated.View
                style={[s.shade, { opacity: shadeOpacity }]}
                pointerEvents="none"
              />
            </Animated.View>
          )
        })}
      </View>

      {/* Position dots */}
      <View style={s.dots}>
        {matches.map((_, i) => (
          <View key={i} style={[s.dot, i === activeIdx && s.dotActive]} />
        ))}
      </View>

      {/* Stats + scanned pattern */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={s.statsWrap}
        showsVerticalScrollIndicator={false}
      >
        {scannedSeries.length > 1 && (
          <View style={s.scanBox}>
            <View style={s.scanBoxHead}>
              {/* Coin icon */}
              {scannedCoinIcon ? (
                <Image source={{ uri: scannedCoinIcon }} style={s.scanCoinIcon} />
              ) : scannedB64 ? (
                <Image
                  source={{ uri: `data:image/jpeg;base64,${scannedB64}` }}
                  style={s.scanThumb}
                  resizeMode="cover"
                />
              ) : null}

              {/* Coin name + date range */}
              <View style={{ flex: 1 }}>
                <Text style={s.scanCoinSymbol}>
                  {scannedCoinSymbol ?? coinHint ?? 'Scanned pattern'}
                </Text>
                {(scanStartDate && scanEndDate) ? (
                  <Text style={s.scanBoxDates}>
                    {fmtDate(new Date(scanStartDate).getTime())} → {fmtDate(new Date(scanEndDate).getTime())}
                  </Text>
                ) : null}
              </View>

              {/* Scanned photo thumbnail on the right */}
              {scannedCoinIcon && scannedB64 ? (
                <Image
                  source={{ uri: `data:image/jpeg;base64,${scannedB64}` }}
                  style={s.scanThumb}
                  resizeMode="cover"
                />
              ) : null}
            </View>
            {scannedCoinCandles ? (
              <RealScanChart
                candles={scannedCoinCandles}
                width={SW - 48}
                height={120}
              />
            ) : (
              <ScanCandles
                series={scannedSeries}
                width={SW - 48}
                height={120}
                startDate={scanStartDate}
                endDate={scanEndDate}
                yTop={scanYTop}
                yMid={scanYMid}
                yBot={scanYBot}
              />
            )}
          </View>
        )}
      </ScrollView>

      {/* Fixed bottom pill buttons */}
      <View style={s.footerBtns}>
        <Pressable style={s.ghostPill} onPress={() => setStage('camera')}>
          <Text style={s.ghostPillTxt}>New Scan</Text>
        </Pressable>
        <Pressable style={s.whitePill} onPress={handlePlayMatches}>
          <Text style={s.whitePillTxt}>Play These Fracs</Text>
        </Pressable>
      </View>

      {/* Fullscreen modal — tap active card to open */}
      {fullscreenMatch && (
        <MatchModal
          match={fullscreenMatch}
          onClose={() => setFullscreenMatch(null)}
          scannedCoinSymbol={scannedCoinSymbol}
          scannedSeries={scannedSeries}
        />
      )}
    </SafeAreaView>
  )
}

const CORNER = 20

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  permText: { color: '#fff', fontSize: 16, textAlign: 'center' },

  // Camera
  cameraWrap: { flex: 1, backgroundColor: '#000' },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 },
  frameTop: { flex: 1, backgroundColor: '#00000080' },
  frameRow: { flexDirection: 'row', height: 220 },
  frameSide: { flex: 1, backgroundColor: '#00000080' },
  frameWindow: { width: 300, position: 'relative' },
  frameBottom: { flex: 1, backgroundColor: '#00000080', alignItems: 'center', paddingTop: 16 },
  frameHint: { color: '#ffffff80', fontSize: 13 },
  corner: { position: 'absolute', width: CORNER, height: CORNER, borderColor: '#e4e4e7', borderWidth: 3 },
  tl: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0 },
  tr: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0 },
  bl: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0 },
  br: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0 },
  captureRow: {
    position: 'absolute', bottom: 48, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 32,
  },
  captureBtn: {
    width: 72, height: 72, borderRadius: 36,
    borderWidth: 4, borderColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
  },
  captureBtnOff: { borderColor: '#ffffff40' },
  captureBtnInner: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#fff' },
  captureBtnInnerOff: { backgroundColor: '#ffffff40' },
  uploadBtn: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: '#ffffff20', alignItems: 'center', justifyContent: 'center',
  },
  closeBtn: {
    position: 'absolute', top: 56, right: 20,
    width: 40, height: 40, alignItems: 'center', justifyContent: 'center',
  },
  procText: { color: 'rgba(255,255,255,0.5)', fontSize: 15 },

  // Results header
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 20, paddingTop: 12, paddingBottom: 4,
  },
  circleBtn: {
    width: 44, height: 44, borderRadius: 22,
    backgroundColor: '#1c1c1e', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center', justifyContent: 'center',
  },
  logo: { fontSize: 24, fontWeight: '700', fontStyle: 'italic', letterSpacing: -1, color: '#fff' },
  scanSub: { textAlign: 'center', fontSize: 13, color: 'rgba(255,255,255,0.4)', marginTop: 10 },
  scanTitle: { textAlign: 'center', fontSize: 22, fontWeight: '600', color: '#fff', marginTop: 2 },
  scanAttrib: { textAlign: 'center', fontSize: 11, color: '#636366', marginTop: 4 },

  // Stacked card deck — explicit width so Android doesn't clip absolutely-positioned cards
  deckOuter: {
    width: SW,
    height: DECK_H,
    overflow: 'visible',
    marginTop: 16,
  },

  // Card — absolutely positioned, centered
  card: {
    position: 'absolute',
    left: (SW - CARD_W) / 2,
    top: 0,
    width: CARD_W,
    height: CARD_H,
    backgroundColor: '#141414',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
    padding: 12,
    gap: 8,
    overflow: 'hidden',
  },

  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardCoinRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  coinIcon: { width: 30, height: 30, borderRadius: 15 },
  cardCoin: { color: '#fff', fontSize: 16, fontWeight: '600' },
  cardDate: { color: '#aeaeb2', fontSize: 10, flexShrink: 1, textAlign: 'right', marginLeft: 4 },

  cardFoot: { flexDirection: 'row', alignItems: 'center', paddingTop: 6 },
  footStat: { flex: 1, alignItems: 'center', gap: 3 },
  footDivider: { width: 1, height: 30, backgroundColor: 'rgba(255,255,255,0.08)' },
  footNum: { color: '#fff', fontSize: 17, fontWeight: '700' },
  footLabel: { color: 'rgba(255,255,255,0.3)', fontSize: 10, letterSpacing: 0.4 },

  shade: {
    position: 'absolute',
    top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: '#000',
    borderRadius: 11,
  },

  // Position dots
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, marginTop: 10, marginBottom: 4 },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: 'rgba(255,255,255,0.15)' },
  dotActive: { backgroundColor: '#fff', width: 18, borderRadius: 3 },

  // Stats
  statsWrap: { paddingHorizontal: 16, gap: 8, paddingTop: 4, paddingBottom: 16 },
  statRow: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: '#111', borderRadius: 14,
    paddingHorizontal: 14, paddingVertical: 13,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)',
    gap: 10,
  },
  statIcon: {
    width: 28, height: 28, borderRadius: 7,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center', justifyContent: 'center',
  },
  statLabel: { flex: 1, color: 'rgba(255,255,255,0.6)', fontSize: 13 },
  statVal: { color: '#fff', fontWeight: '600', fontSize: 13, textAlign: 'right', flexShrink: 1 },

  // Scanned pattern box
  scanBox: {
    backgroundColor: '#111', borderRadius: 14,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 10,
  },
  scanBoxHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  scanCoinIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#2a2a2a' },
  scanThumb: { width: 56, height: 40, borderRadius: 6, backgroundColor: '#222' },
  scanCoinSymbol: { color: '#fff', fontSize: 15, fontWeight: '700' },
  scanBoxLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 13, fontWeight: '500' },
  scanBoxDates: { color: 'rgba(255,255,255,0.35)', fontSize: 11, marginTop: 2 },
  scanBoxCoin: { color: 'rgba(255,255,255,0.3)', fontSize: 11 },

  // Fixed footer pill buttons
  footerBtns: {
    flexDirection: 'row', gap: 12,
    paddingHorizontal: 16, paddingTop: 10, paddingBottom: 16,
    borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.06)',
  },
  ghostPill: {
    flex: 1, height: 50, borderRadius: 999,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center', justifyContent: 'center',
  },
  ghostPillTxt: { color: 'rgba(255,255,255,0.7)', fontWeight: '600', fontSize: 15 },
  whitePill: {
    flex: 1, height: 50, borderRadius: 999,
    backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
  },
  whitePillTxt: { color: '#000', fontWeight: '700', fontSize: 15 },

  // Confirm screen — ported 1:1 from HTML mockup
  // font: system default (-apple-system / Roboto), no monospace
  confirmNav: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, height: 52, marginTop: 4,
  },
  confirmNavTitle: { color: '#fff', fontSize: 17, fontWeight: '500' },
  confirmNavSkip: { color: '#aeaeb2', fontSize: 16 },
  confirmScrollContent: { paddingHorizontal: 16, paddingBottom: 16 },
  confirmThumbWrap: {
    position: 'relative', marginTop: 16, borderRadius: 16, overflow: 'hidden',
    borderWidth: 1, borderColor: '#2a2a2a', backgroundColor: '#0d1117',
  },
  confirmThumb: { width: '100%', height: 120, backgroundColor: '#0d1117' },
  retakeBadge: {
    position: 'absolute', bottom: 10, right: 10,
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: 'rgba(0,0,0,0.65)', paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 999,
  },
  retakeBadgeTxt: { color: '#fff', fontSize: 13, fontWeight: '500' },
  confirmTitle: { color: '#fff', fontSize: 22, fontWeight: '500', marginTop: 20 },
  confirmSub: { color: '#8e8e93', fontSize: 14, marginTop: 4 },
  confirmInputWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 3,
    backgroundColor: '#1c1c1e', borderRadius: 14,
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.25)',
    paddingHorizontal: 14, height: 56, marginTop: 14,
  },
  confirmDollar: { color: '#8e8e93', fontSize: 20 },
  confirmInput: {
    flex: 1, color: '#fff', fontSize: 20, fontWeight: '500',
    letterSpacing: 0.5, height: 56,
  },
  confirmResults: {
    backgroundColor: '#1c1c1e', borderRadius: 14, overflow: 'hidden', marginTop: 10,
  },
  confirmResultRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, height: 56, gap: 12 },
  confirmResultSep: { height: 1, backgroundColor: '#2c2c2e', marginLeft: 58 },
  confirmAvatar: { width: 32, height: 32, borderRadius: 16 },
  confirmAvatarFallback: { backgroundColor: '#2c2c2e', alignItems: 'center', justifyContent: 'center' },
  confirmAvatarTxt: { color: '#fff', fontSize: 13, fontWeight: '500' },
  confirmResultName: { color: '#fff', fontSize: 15 },
  confirmResultMeta: { color: '#8e8e93', fontSize: 13, marginTop: 1 },
  confirmAttrib: { color: '#636366', fontSize: 11, marginTop: 6, paddingLeft: 4 },
  confirmNoResults: { color: '#636366', fontSize: 13, textAlign: 'center', marginTop: 12 },
  confirmFooter: { paddingHorizontal: 16, paddingBottom: 20, paddingTop: 8 },
  confirmCtaBtn: {
    height: 54, borderRadius: 27, backgroundColor: '#fff',
    alignItems: 'center', justifyContent: 'center',
  },
  confirmCtaTxt: { color: '#000', fontSize: 17, fontWeight: '500' },

  // Camera permission screen (1:1 redesign)
  permPage: { flex: 1, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 18 },
  permCloseBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: '#1c1c1c', alignItems: 'center', justifyContent: 'center',
  },
  permFrameWrap: { alignItems: 'center', marginTop: 40, marginBottom: 32 },
  permFrame: {
    width: 248, height: 204, position: 'relative',
    alignItems: 'center', justifyContent: 'center',
  },
  permCorner: {
    position: 'absolute', width: 24, height: 24,
    borderColor: '#e5e5e5', borderWidth: 2,
  },
  permTl: { top: 0, left: 0, borderRightWidth: 0, borderBottomWidth: 0, borderTopLeftRadius: 12 },
  permTr: { top: 0, right: 0, borderLeftWidth: 0, borderBottomWidth: 0, borderTopRightRadius: 12 },
  permBl: { bottom: 0, left: 0, borderRightWidth: 0, borderTopWidth: 0, borderBottomLeftRadius: 12 },
  permBr: { bottom: 0, right: 0, borderLeftWidth: 0, borderTopWidth: 0, borderBottomRightRadius: 12 },
  permCopy: { alignItems: 'center', paddingHorizontal: 14, gap: 8 },
  permTitle: { color: '#fff', fontSize: 22, fontWeight: '600', textAlign: 'center' },
  permSub: { color: '#8a8a8a', fontSize: 14, lineHeight: 20, textAlign: 'center' },
  permFooter: { gap: 12 },
  permPrimaryBtn: {
    height: 52, borderRadius: 999, backgroundColor: '#f2f2f2',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  permPrimaryTxt: { color: '#000', fontSize: 16, fontWeight: '500' },
  permSecondaryBtn: {
    height: 52, borderRadius: 999, backgroundColor: '#1c1c1c',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  permSecondaryTxt: { color: '#fff', fontSize: 16, fontWeight: '500' },
})

// ── Match fullscreen modal styles ──────────────────────────────────────────
const mm = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.65)' },
  sheet: {
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 26, borderTopRightRadius: 26,
    paddingBottom: 32,
  },
  handle: {
    width: 32, height: 4, borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignSelf: 'center', marginTop: 10, marginBottom: 2,
  },
  head: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 18, paddingVertical: 10,
  },
  icon: { width: 34, height: 34, borderRadius: 17 },
  coin: { color: '#fff', fontSize: 19, fontWeight: '700', letterSpacing: -0.3 },
  meta: { color: 'rgba(255,255,255,0.35)', fontSize: 11, marginTop: 2 },
  closeBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center', justifyContent: 'center',
  },

  // Native interval buttons — segmented control matching HTML mockup
  intervals: {
    flexDirection: 'row', marginHorizontal: 14, marginBottom: 8,
    backgroundColor: '#2c2c2e', borderRadius: 9, padding: 2,
  },
  ivBtn: {
    flex: 1, height: 28, borderRadius: 7,
    alignItems: 'center', justifyContent: 'center',
  },
  ivBtnOn: { backgroundColor: '#636366' },
  ivTxt: { color: 'rgba(255,255,255,0.4)', fontSize: 13, fontWeight: '500' },
  ivTxtOn: { color: '#fff', fontWeight: '600' },

  // Stats — 2 clean rows
  statsSection: {
    marginHorizontal: 16, marginTop: 14,
    backgroundColor: '#2c2c2e', borderRadius: 14,
    overflow: 'hidden',
  },
  statRowItem: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 14,
  },
  statSep: { height: 1, backgroundColor: '#38383a', marginLeft: 16 },
  statRowLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 14 },
  statRowValue: { color: '#fff', fontSize: 16, fontWeight: '600' },

  // Overlay button — full pill matching HTML mockup (border-radius: 25px on height 50px)
  overlayBtn: {
    marginHorizontal: 16, marginTop: 12,
    height: 50, borderRadius: 25,
    backgroundColor: '#2c2c2e',
    alignItems: 'center', justifyContent: 'center',
    flexDirection: 'row', gap: 8,
  },
  overlayBtnOn: { borderWidth: 1.5, borderColor: '#ffd60a' },
  overlayBtnTxt: { color: 'rgba(255,255,255,0.6)', fontSize: 16, fontWeight: '500' },
  overlayBtnTxtOn: { color: '#ffd60a' },
  overlayDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ffd60a', opacity: 0.4 },
  overlayDotOn: { opacity: 1 },
})
