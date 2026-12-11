import React, { useMemo } from 'react'
import { View, Text, StyleSheet } from 'react-native'
import Svg, { Line, Rect, Text as SvgText } from 'react-native-svg'
import type { OHLCCandle } from '../lib/coingecko'

const UP = '#e4e4e7'
const DOWN = '#3b82f6'

interface Props {
  candles: OHLCCandle[]
  width?: number
  height?: number
  revealed?: boolean
  revealCandle?: OHLCCandle
  answer?: 'up' | 'down'
  coinSymbol?: string
  timeframe?: string
}

function formatPrice(p: number): string {
  if (p >= 1000) return `$${(p / 1000).toFixed(1)}K`
  if (p >= 1) return `$${p.toFixed(2)}`
  return `$${p.toPrecision(4)}`
}

export default function ChartClip({
  candles,
  width = 340,
  height = 200,
  revealed = false,
  revealCandle,
  answer,
  coinSymbol = '',
  timeframe = '',
}: Props) {
  const allCandles = useMemo(
    () => (revealed && revealCandle ? [...candles, revealCandle] : candles),
    [candles, revealCandle, revealed],
  )

  const { minP, maxP, candleWidth, spacing } = useMemo(() => {
    if (allCandles.length === 0) return { minP: 0, maxP: 1, candleWidth: 8, spacing: 10 }
    const lows = allCandles.map((c) => c.low)
    const highs = allCandles.map((c) => c.high)
    const minP = Math.min(...lows)
    const maxP = Math.max(...highs)
    const total = allCandles.length
    const spacing = Math.max(4, Math.min(12, (width - 20) / total))
    const candleWidth = Math.max(2, spacing * 0.6)
    return { minP, maxP, candleWidth, spacing }
  }, [allCandles, width])

  const pad = { top: 16, bottom: 24, left: 8, right: 54 }
  const chartH = height - pad.top - pad.bottom
  const range = maxP - minP || 1

  function yCoord(price: number) {
    return pad.top + chartH - ((price - minP) / range) * chartH
  }

  const xCoord = (i: number) => pad.left + i * spacing + spacing / 2

  const revealX = revealed && revealCandle ? xCoord(candles.length) : null

  return (
    <View style={[styles.container, { width, height: height + 32 }]}>
      <View style={styles.header}>
        <Text style={styles.symbol}>{coinSymbol}</Text>
        <Text style={styles.timeframe}>{timeframe}</Text>
      </View>

      <Svg width={width} height={height}>
        {/* Gridlines */}
        {[0.25, 0.5, 0.75].map((frac) => {
          const y = pad.top + chartH * frac
          return (
            <Line
              key={frac}
              x1={pad.left}
              y1={y}
              x2={width - 4}
              y2={y}
              stroke="rgba(255,255,255,0.04)"
              strokeWidth={1}
            />
          )
        })}

        {/* Candles */}
        {allCandles.map((c, i) => {
          const isUp = c.close >= c.open
          const color = isUp ? UP : DOWN
          const x = xCoord(i)
          const bodyTop = yCoord(Math.max(c.open, c.close))
          const bodyBot = yCoord(Math.min(c.open, c.close))
          const bodyH = Math.max(1, bodyBot - bodyTop)
          const wickTop = yCoord(c.high)
          const wickBot = yCoord(c.low)
          return (
            <React.Fragment key={i}>
              <Line x1={x} y1={wickTop} x2={x} y2={wickBot} stroke={color} strokeWidth={1} />
              <Rect x={x - candleWidth / 2} y={bodyTop} width={candleWidth} height={bodyH} fill={color} />
            </React.Fragment>
          )
        })}

        {/* Reveal divider */}
        {revealed && revealX !== null && (
          <Line
            x1={revealX - spacing / 2}
            y1={pad.top}
            x2={revealX - spacing / 2}
            y2={pad.top + chartH}
            stroke="rgba(255,255,255,0.3)"
            strokeWidth={1}
            strokeDasharray="4,3"
          />
        )}

        {/* Y-axis price labels */}
        <SvgText x={width - 2} y={pad.top + 10} fill="rgba(255,255,255,0.4)" fontSize={9} textAnchor="end">
          {formatPrice(maxP)}
        </SvgText>
        <SvgText x={width - 2} y={pad.top + chartH - 2} fill="rgba(255,255,255,0.4)" fontSize={9} textAnchor="end">
          {formatPrice(minP)}
        </SvgText>
      </Svg>

      {revealed && answer && (
        <View style={[styles.answerBadge, answer === 'up' ? styles.up : styles.down]}>
          <Text style={[styles.answerText, { color: answer === 'up' ? UP : DOWN }]}>
            {answer === 'up' ? '▲ UP' : '▼ DOWN'}
          </Text>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#000', borderRadius: 12, overflow: 'hidden', padding: 4 },
  header: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8, paddingTop: 4, paddingBottom: 2 },
  symbol: { color: '#fff', fontWeight: '700', fontSize: 14 },
  timeframe: { color: 'rgba(255,255,255,0.4)', fontSize: 11, fontWeight: '600', letterSpacing: 0.5 },
  answerBadge: { alignSelf: 'center', paddingHorizontal: 14, paddingVertical: 4, borderRadius: 20, marginTop: 4, borderWidth: 1 },
  up: { borderColor: 'rgba(228,228,231,0.2)', backgroundColor: 'rgba(228,228,231,0.08)' },
  down: { borderColor: 'rgba(59,130,246,0.3)', backgroundColor: 'rgba(59,130,246,0.1)' },
  answerText: { fontWeight: '700', fontSize: 13 },
})
