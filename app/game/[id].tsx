import React, { useEffect, useRef, useState, useCallback } from 'react'
import { View, Text, StyleSheet, Animated, Pressable, Image, Alert, useWindowDimensions } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import Svg, { Circle } from 'react-native-svg'
import { useGameStore } from '../../stores/useGameStore'
import ChartClip, { ROUND_MS } from '../../components/ChartClip'
import GuessButtons from '../../components/GuessButtons'
import { supabase } from '../../lib/supabase'
import { formatSol } from '../../lib/solana'

const ROUND_SECS = ROUND_MS / 1000
const ORANGE     = '#F7931A'
const RED        = '#EF4444'
const TIMER_R    = 10
const TIMER_CIRC = 2 * Math.PI * TIMER_R

const AnimatedCircle = Animated.createAnimatedComponent(Circle)

function addCommas(n: number) {
  return n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}
function fmtFull(p: number) {
  if (p >= 1_000_000) return `$${(p / 1_000_000).toFixed(2)}M`
  if (p >= 1000)      return `$${addCommas(p)}`
  if (p >= 0.01)      return `$${p.toFixed(2)}`
  if (p >= 0.000001)  return `$${p.toFixed(7)}`
  return `$${p.toFixed(10)}`
}
function fmtDelta(diff: number) {
  const a = Math.abs(diff)
  if (a >= 1000)     return `$${addCommas(a)}`
  if (a >= 0.01)     return `$${a.toFixed(2)}`
  if (a >= 0.000001) return `$${a.toFixed(7)}`
  return `$${a.toFixed(10)}`
}

function botGuess(answer: 'up' | 'down'): 'up' | 'down' {
  return Math.random() < 0.45 ? answer : (answer === 'up' ? 'down' : 'up')
}

export default function GameScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const {
    clips, currentRound, myScore, opponentScore,
    hasGuessed, submitGuess, recordMissedRound, applyMove, nextRound,
    resetGame, results, isPlayer1, walletAddress, opponentMode, potLamports,
  } = useGameStore()

  const [myGuess,    setMyGuess]    = useState<'up' | 'down' | null>(null)
  const [oppGuess,   setOppGuess]   = useState<'up' | 'down' | null>(null)
  const [showResult, setShowResult] = useState(false)
  const [livePrice,  setLivePrice]  = useState<number | null>(null)
  const [timeLeft,   setTimeLeft]   = useState(ROUND_SECS)

  const feedbackOpacity = useRef(new Animated.Value(0)).current
  const timerProg       = useRef(new Animated.Value(0)).current
  const endTimerRef     = useRef<ReturnType<typeof setTimeout>  | null>(null)
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout>  | null>(null)
  const botTimerRef     = useRef<ReturnType<typeof setTimeout>  | null>(null)
  const timerAnimRef    = useRef<Animated.CompositeAnimation   | null>(null)
  const timerIntRef     = useRef<ReturnType<typeof setInterval> | null>(null)

  const { width: screenW, height: screenH } = useWindowDimensions()
  const chartW = screenW - 32
  const [chartHeight, setChartHeight] = useState(() => Math.floor(screenH * 0.44))

  const totalRounds = clips.length || 3
  const clip        = clips[currentRound]
  const myResult    = results.find((r) => r.round === currentRound)
  const isCorrect   = myResult?.correct
  const isBot       = opponentMode === 'bot'

  // Guard against deep-linking into an empty/stale game state
  useEffect(() => {
    if (clips.length === 0) {
      resetGame()
      router.replace('/')
    }
  }, [clips.length, resetGame])

  // ── Reset & start each round ───────────────────────────────────────────────
  useEffect(() => {
    if (!clip) return
    setMyGuess(null)
    setOppGuess(null)
    setShowResult(false)
    setLivePrice(null)
    setTimeLeft(ROUND_SECS)
    feedbackOpacity.setValue(0)
    timerProg.setValue(0)

    if (endTimerRef.current)     clearTimeout(endTimerRef.current)
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
    if (botTimerRef.current)     clearTimeout(botTimerRef.current)
    if (timerIntRef.current)     clearInterval(timerIntRef.current)
    timerAnimRef.current?.stop()

    // Schedule bot guess automatically for every round in solo-wager mode
    if (isBot) {
      const botDelay = 2500 + Math.random() * 3500
      botTimerRef.current = setTimeout(() => {
        const bg = botGuess(clip.answer)
        setOppGuess(bg)
        applyMove('FRACS_BOT', currentRound, bg, bg === clip.answer)
      }, botDelay)
    }

    // Schedule round end
    endTimerRef.current = setTimeout(() => {
      // Ensure missed rounds are recorded so results stay aligned with rounds
      recordMissedRound()
      setShowResult(true)
      Animated.timing(feedbackOpacity, { toValue: 1, duration: 200, useNativeDriver: true }).start()
      advanceTimerRef.current = setTimeout(() => {
        if (currentRound >= totalRounds - 1) {
          router.replace({ pathname: '/result/[id]', params: { id: id ?? 'match' } })
        } else {
          nextRound()
        }
      }, 1400)
    }, ROUND_MS)

    // Timer animation (drives the arc)
    timerAnimRef.current = Animated.timing(timerProg, {
      toValue: 1, duration: ROUND_MS, useNativeDriver: false,
    })
    timerAnimRef.current.start()

    // 1-second countdown
    let t = ROUND_SECS
    timerIntRef.current = setInterval(() => {
      t -= 1
      setTimeLeft(Math.max(0, t))
      if (t <= 0 && timerIntRef.current) clearInterval(timerIntRef.current)
    }, 1000)

    return () => {
      if (endTimerRef.current)     clearTimeout(endTimerRef.current)
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
      if (botTimerRef.current)     clearTimeout(botTimerRef.current)
      if (timerIntRef.current)     clearInterval(timerIntRef.current)
      timerAnimRef.current?.stop()
    }
  }, [currentRound, clip, id, isBot, totalRounds, applyMove, feedbackOpacity, nextRound, recordMissedRound, timerProg])

  // Stop visual timer when result banner shows
  useEffect(() => {
    if (!showResult) return
    timerAnimRef.current?.stop()
    if (timerIntRef.current) clearInterval(timerIntRef.current)
  }, [showResult])

  // ── Realtime opponent moves (P2P mode) ─────────────────────────────────────
  useEffect(() => {
    if (!id || isBot) return
    const ch = supabase.channel(`moves:${id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'game_moves',
        filter: `game_id=eq.${id}`,
      }, (payload) => {
        const m = payload.new as { player: string; round: number; guess: 'up' | 'down'; correct: boolean }
        if (m.player !== walletAddress && m.round === currentRound) {
          setOppGuess(m.guess)
          applyMove(m.player, m.round, m.guess, m.correct)
        }
      })
      .subscribe()
    return () => { ch.unsubscribe() }
  }, [id, currentRound, walletAddress, isBot, applyMove])

  // ── Guess handler ──────────────────────────────────────────────────────────
  const handleGuess = useCallback(async (guess: 'up' | 'down') => {
    if (!clip || hasGuessed) return
    setMyGuess(guess)
    submitGuess(guess)

    if (!isBot && walletAddress && id) {
      const correct = guess === clip.answer
      try {
        await supabase.from('game_moves').insert({
          game_id: id,
          player: walletAddress,
          round: currentRound,
          guess,
          correct,
        })
        const scoreField = isPlayer1 ? 'p1_score' : 'p2_score'
        await supabase.from('games').update({ [scoreField]: myScore + (correct ? 1 : 0) }).eq('id', id)
      } catch {
        // Non-fatal; local score + on-chain settlement remains authoritative
      }
    }
  }, [clip, hasGuessed, submitGuess, isBot, walletAddress, id, currentRound, isPlayer1, myScore])

  function handleExitPress() {
    Alert.alert(
      'Leave Match?',
      'Leaving now ends this session and clears match progress.',
      [
        { text: 'Stay', style: 'cancel' },
        {
          text: 'Leave',
          style: 'destructive',
          onPress: () => {
            resetGame()
            router.replace('/')
          },
        },
      ],
    )
  }

  // ── Timer arcs / interpolation ─────────────────────────────────────────────
  const timerDash = timerProg.interpolate({ inputRange: [0, 1], outputRange: [0, TIMER_CIRC] })
  const timerCol  = timerProg.interpolate({
    inputRange: [0, 0.5, 0.8, 1],
    outputRange: [ORANGE, '#F59E0B', '#FF7B1A', '#FF453A'],
  })
  const mins = Math.floor(timeLeft / 60)
  const secs = timeLeft % 60
  const timerLabel = `${mins}:${String(secs).padStart(2, '0')}`

  if (!clip) {
    return (
      <SafeAreaView style={s.safe}>
        <View style={s.center}><Text style={s.dimTxt}>Loading…</Text></View>
      </SafeAreaView>
    )
  }

  const diff  = livePrice !== null ? livePrice - clip.targetPrice : 0
  const above = livePrice !== null ? livePrice >= clip.targetPrice : true

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.page}>

        {/* Top bar: X close + score pill */}
        <View style={s.topBar}>
          <Pressable onPress={handleExitPress} style={s.closeBtn} hitSlop={12}>
            <Text style={s.closeTxt}>✕</Text>
          </Pressable>
          <View style={s.scorePill}>
            <Text style={s.scorePillMuted}>You </Text>
            <Text style={s.scorePillNum}>{myScore}</Text>
            <Text style={s.scorePillDot}> · </Text>
            <Text style={s.scorePillNum}>{opponentScore}</Text>
            <Text style={s.scorePillMuted}> {isBot ? 'Bot' : 'P2P'}</Text>
          </View>
        </View>

        {/* Coin row: icon + name/round + timer */}
        <View style={s.coinRow}>
          <View style={s.coinIcon}>
            {clip.iconUrl ? (
              <Image source={{ uri: clip.iconUrl }} style={s.coinIconImg} />
            ) : (
              <Text style={s.coinIconTxt}>{clip.coinSymbol[0]}</Text>
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={s.coinName}>{clip.coinSymbol}</Text>
            <Text style={s.coinRound}>
              Round {currentRound + 1} of {totalRounds} ·{' '}
              {clip.fractalSimilarity
                ? `Fractal ${clip.fractalSimilarity}% · CoinGecko`
                : clip.isOnchainLongTail
                  ? 'Solana DEX · CoinGecko Onchain'
                  : `CoinGecko ${clip.timeframe} OHLC`}
            </Text>
          </View>
          <View style={s.timerWrap}>
            <Animated.Text style={[s.timerNum, { color: timerCol as unknown as string }]}>
              {timerLabel}
            </Animated.Text>
            <Svg width={28} height={28} style={{ transform: [{ rotate: '-90deg' }] }}>
              <Circle cx={14} cy={14} r={TIMER_R}
                stroke="rgba(255,255,255,0.1)" strokeWidth={3} fill="none" />
              <AnimatedCircle
                cx={14} cy={14} r={TIMER_R}
                stroke={timerCol as unknown as string}
                strokeWidth={3} fill="none"
                strokeDasharray={`${TIMER_CIRC} ${TIMER_CIRC}`}
                strokeDashoffset={timerDash as unknown as number}
                strokeLinecap="round"
              />
            </Svg>
          </View>
        </View>

        {/* Price to beat / Now header */}
        <View style={s.priceHeader}>
          <View style={s.priceCol}>
            <Text style={s.priceLabel}>Price to beat</Text>
            <Text style={s.priceVal}>{fmtFull(clip.targetPrice)}</Text>
          </View>
          <View style={s.priceDivider} />
          <View style={s.priceCol}>
            <View style={s.priceNowRow}>
              <Text style={s.priceLabel}>Now</Text>
              {livePrice !== null && (
                <Text style={[s.priceDelta, { color: above ? ORANGE : RED }]}>
                  {' '}{above ? '▲' : '▼'} {fmtDelta(diff)}
                </Text>
              )}
            </View>
            <Text style={s.priceVal}>
              {livePrice !== null ? fmtFull(livePrice) : '—'}
            </Text>
          </View>
        </View>

        {/* Chart — flex:1 so it fills all space between fixed rows */}
        <View
          style={{ flex: 1 }}
          onLayout={e => {
            const h = Math.floor(e.nativeEvent.layout.height)
            if (h > 50) setChartHeight(h)
          }}
        >
          <ChartClip
            candles={clip.candles}
            targetPrice={clip.targetPrice}
            coinSymbol={clip.coinSymbol}
            timeframe={clip.timeframe}
            brandColor={clip.brandColor}
            width={chartW}
            height={chartHeight}
            onPriceUpdate={setLivePrice}
          />
        </View>

        {/* Past row + status */}
        <View style={s.pastRow}>
          <View style={s.pastPill}>
            <Text style={s.pastLabel}>Past</Text>
            <View style={s.pastArrows}>
              {results.length === 0 ? (
                <Text style={s.pastEmpty}>–</Text>
              ) : (
                results.map((r, i) => (
                  <Text key={i} style={[s.pastArrow, {
                    color: r.clip.answer === 'up' ? ORANGE : RED,
                  }]}>
                    {r.clip.answer === 'up' ? '▲' : '▼'}
                  </Text>
                ))
              )}
            </View>
          </View>
          {myGuess && !showResult && (
            <Text style={s.statusTxt}>You picked {myGuess === 'up' ? 'Up' : 'Down'}</Text>
          )}
        </View>

        {/* Result banner */}
        {showResult && (
          <Animated.View style={[
            s.resultBanner,
            myGuess ? (isCorrect ? s.bannerRight : s.bannerWrong) : s.bannerNeutral,
            { opacity: feedbackOpacity },
          ]}>
            <Text style={s.bannerIcon}>{!myGuess ? '—' : isCorrect ? '✓' : '✗'}</Text>
            <View style={{ flex: 1 }}>
              <Text style={s.bannerMain}>{!myGuess ? 'No guess' : isCorrect ? 'Correct!' : 'Wrong'}</Text>
              {oppGuess && (
                <Text style={s.bannerSub}>{isBot ? 'Bot' : 'Opponent'} guessed {oppGuess.toUpperCase()}</Text>
              )}
            </View>
          </Animated.View>
        )}

        {/* Buttons */}
        {!showResult && (
          <GuessButtons
            onGuess={handleGuess}
            disabled={hasGuessed}
            selected={myGuess}
          />
        )}

        {/* Real SOL Pot + CoinGecko Attribution */}
        <View style={s.potRow}>
          <Text style={s.potTxt}>
            Pot {formatSol(potLamports * 2)} · Data by CoinGecko
          </Text>
        </View>

      </View>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: '#000' },
  page:   { flex: 1, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 8, gap: 10 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  dimTxt: { color: 'rgba(255,255,255,0.3)', fontSize: 16 },

  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  closeBtn: {
    width: 36, height: 36, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center', justifyContent: 'center',
  },
  closeTxt: { fontSize: 15, color: 'rgba(255,255,255,0.65)', fontWeight: '600' },
  scorePill: {
    flexDirection: 'row', alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: 20,
    paddingHorizontal: 14, paddingVertical: 7,
  },
  scorePillMuted: { fontSize: 14, color: 'rgba(255,255,255,0.45)', fontWeight: '400' },
  scorePillNum:   { fontSize: 14, color: '#fff', fontWeight: '700' },
  scorePillDot:   { fontSize: 14, color: 'rgba(255,255,255,0.3)' },

  coinRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  coinIcon: {
    width: 44, height: 44, borderRadius: 12,
    backgroundColor: '#1c1c1e', overflow: 'hidden',
    alignItems: 'center', justifyContent: 'center',
  },
  coinIconImg: { width: 44, height: 44 },
  coinIconTxt: { fontSize: 22, fontWeight: '700', color: '#fff' },
  coinName:  { fontSize: 26, fontWeight: '700', color: '#fff', letterSpacing: -0.5, lineHeight: 30 },
  coinRound: { fontSize: 12, color: 'rgba(255,255,255,0.45)' },
  timerWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  timerNum:  { fontSize: 26, fontWeight: '600', letterSpacing: -0.5 },

  priceHeader: {
    flexDirection: 'row',
    backgroundColor: '#111', borderRadius: 12,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)', overflow: 'hidden',
  },
  priceCol:     { flex: 1, paddingVertical: 10, paddingHorizontal: 14, gap: 2 },
  priceDivider: { width: 1, backgroundColor: 'rgba(255,255,255,0.08)' },
  priceLabel:   { fontSize: 13, color: 'rgba(255,255,255,0.4)' },
  priceNowRow:  { flexDirection: 'row', alignItems: 'center' },
  priceDelta:   { fontSize: 12, fontWeight: '600' },
  priceVal:     { fontSize: 20, fontWeight: '700', color: '#fff', letterSpacing: -0.4 },

  pastRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pastPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', borderRadius: 999,
    paddingVertical: 5, paddingHorizontal: 12,
  },
  pastLabel:  { fontSize: 13, color: 'rgba(255,255,255,0.4)', fontWeight: '500' },
  pastArrows: { flexDirection: 'row', gap: 3 },
  pastArrow:  { fontSize: 12, fontWeight: '700' },
  pastEmpty:  { fontSize: 12, color: 'rgba(255,255,255,0.2)' },
  statusTxt:  { fontSize: 13, color: 'rgba(255,255,255,0.4)' },

  resultBanner: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingVertical: 12, paddingHorizontal: 16, borderRadius: 14, borderWidth: 1,
  },
  bannerRight:   { backgroundColor: 'rgba(50,210,100,0.08)',  borderColor: 'rgba(50,210,100,0.22)' },
  bannerWrong:   { backgroundColor: 'rgba(255,69,58,0.08)',   borderColor: 'rgba(255,69,58,0.22)' },
  bannerNeutral: { backgroundColor: 'rgba(255,255,255,0.04)', borderColor: 'rgba(255,255,255,0.12)' },
  bannerIcon: { fontSize: 20, color: '#fff', fontWeight: '800' },
  bannerMain: { fontSize: 15, fontWeight: '700', color: '#fff' },
  bannerSub:  { fontSize: 12, color: 'rgba(255,255,255,0.4)', marginTop: 1 },

  potRow: { alignItems: 'center' },
  potTxt: { fontSize: 13, color: 'rgba(255,255,255,0.35)', fontWeight: '400' },
})
