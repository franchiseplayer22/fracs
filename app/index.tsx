import React, { useState, useRef, useEffect } from 'react'
import {
  View, Text, Pressable, StyleSheet, Animated, Easing,
  Dimensions, Alert, Share, ScrollView, Image, TextInput,
} from 'react-native'
import Svg, { Rect, Line, G } from 'react-native-svg'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router } from 'expo-router'
import { useGameStore } from '../stores/useGameStore'
import { createPrivateGame } from '../lib/matchmaking'
import { Ico } from '../components/Icon'

const { width: SW } = Dimensions.get('window')

const COINS: [string, string][] = [['SOL','1D'],['BTC','4H'],['ETH','1D'],['JUP','1H'],['BONK','4H']]
const COIN_THUMB: Record<string, string> = {
  SOL:  'https://assets.coingecko.com/coins/images/4128/small/solana.png',
  BTC:  'https://assets.coingecko.com/coins/images/1/small/bitcoin.png',
  ETH:  'https://assets.coingecko.com/coins/images/279/small/ethereum.png',
  JUP:  'https://assets.coingecko.com/coins/images/34188/small/jup.png',
  BONK: 'https://assets.coingecko.com/coins/images/28600/small/bonk.jpg',
}
const N      = COINS.length
const SIDE   = 136
const CARD_W = 220
const CARD_H = 139
const CHART_W = 190
const CHART_H = 84

const POT_PRESETS = [0.5, 1, 2, 5]
const LAMPORTS_PER_USDC = 1_000_000

// ── Candle generation (mirrors HTML svg() function) ───────────────────────────
interface Candle { o: number; c: number; h: number; l: number }

function generateCandles(count = 30): Candle[] {
  let prev = 1
  const drift = (Math.random() - 0.5) * 0.05
  return Array.from({ length: count }, () => {
    const c = prev * (1 + drift + (Math.random() - 0.5) * 0.07)
    const h = Math.max(prev, c) * (1 + Math.random() * 0.02)
    const l = Math.min(prev, c) * (1 - Math.random() * 0.02)
    const o = prev
    prev = c
    return { o, c, h, l }
  })
}

// ── Card layout math (mirrors HTML place() function) ─────────────────────────
function getLayout(cardIdx: number, frontPos: number) {
  let p = ((cardIdx - frontPos) % N + N) % N
  if (p > N / 2) p -= N
  const a = Math.abs(p), sg = Math.sign(p)
  const tx      = a <= 1 ? p * SIDE : sg * (SIDE + (a - 1) * SIDE * 0.45)
  const sc      = a <= 1 ? 1 - 0.22 * a : 0.78 - 0.1 * (a - 1)
  const ty      = a <= 1 ? 14 * a : 14 + 4 * (a - 1)
  const opacity = Math.max(0, Math.min(1, 2 - a))
  const scrimOp = Math.min(a, 1) * 0.4
  const zIndex  = 100 - Math.round(a * 10)
  return { tx, ty, sc, opacity, scrimOp, zIndex }
}

// ── Candle chart — SVG with per-candle stagger fade-in ───────────────────────
interface ChartProps { candles: Candle[]; animate: boolean }

const AnimatedG = Animated.createAnimatedComponent(G)

function CandleChart({ candles, animate }: ChartProps) {
  const lo = Math.min(...candles.map(c => c.l))
  const hi = Math.max(...candles.map(c => c.h))
  const range = (hi - lo) || 1
  const getY = (v: number) => 2 + ((hi - v) / range) * (CHART_H - 4)
  const st   = CHART_W / candles.length
  const bw   = Math.max(1, st * 0.55)

  const anims = useRef(candles.map(() => new Animated.Value(animate ? 0 : 1))).current

  useEffect(() => {
    if (!animate) { anims.forEach(a => a.setValue(1)); return }
    Animated.parallel(
      anims.map((a, i) =>
        Animated.timing(a, {
          toValue: 1, duration: 350, delay: i * 28,
          easing: Easing.out(Easing.quad), useNativeDriver: true,
        })
      )
    ).start()
  }, [])

  return (
    <Svg width={CHART_W} height={CHART_H}>
      {candles.map((c, i) => {
        const col     = c.c >= c.o ? '#f2f2f2' : '#3d7bf5'
        const cx      = st * i + st / 2
        const bodyTop = getY(Math.max(c.o, c.c))
        const bodyH   = Math.max(1, getY(Math.min(c.o, c.c)) - bodyTop)
        const wickTop = getY(c.h)
        const wickBot = getY(c.l)
        return (
          <AnimatedG key={i} opacity={anims[i]}>
            <Line x1={cx} y1={wickTop} x2={cx} y2={wickBot} stroke={col} strokeWidth={1} />
            <Rect x={cx - bw / 2} y={bodyTop} width={bw} height={bodyH} fill={col} />
          </AnimatedG>
        )
      })}
    </Svg>
  )
}

// ── Home screen ───────────────────────────────────────────────────────────────
interface CardState { candles: Candle[]; mountKey: number; animate: boolean }

export default function HomeScreen() {
  const [pot, setPot]           = useState(2)
  const [customAmt, setCustomAmt] = useState('')
  const walletAddress = useGameStore((s) => s.walletAddress)
  const setWallet     = useGameStore((s) => s.setWallet)
  const setPotStore   = useGameStore((s) => s.setPot)

  // ── Carousel state ──────────────────────────────────────────────────────────
  const posRef = useRef(0)

  const cardAnims = useRef(
    COINS.map((_, i) => {
      const { tx, ty, sc, opacity, scrimOp } = getLayout(i, 0)
      return {
        tx:    new Animated.Value(tx),
        ty:    new Animated.Value(ty),
        sc:    new Animated.Value(sc),
        op:    new Animated.Value(opacity),
        scrim: new Animated.Value(scrimOp),
      }
    })
  ).current

  const [zIdxs, setZIdxs] = useState(() => COINS.map((_, i) => getLayout(i, 0).zIndex))

  const [cardStates, setCardStates] = useState<CardState[]>(
    COINS.map((_, i) => ({ candles: generateCandles(), mountKey: 0, animate: i === 0 }))
  )

  function step() {
    posRef.current += 1
    const p   = posRef.current
    const EAS = Easing.bezier(0.2, 0.8, 0.2, 1)

    Animated.parallel(
      COINS.flatMap((_, i) => {
        const { tx, ty, sc, opacity, scrimOp } = getLayout(i, p)
        const t = (anim: Animated.Value, toValue: number) =>
          Animated.timing(anim, { toValue, duration: 650, easing: EAS, useNativeDriver: true })
        return [t(cardAnims[i].tx, tx), t(cardAnims[i].ty, ty), t(cardAnims[i].sc, sc), t(cardAnims[i].op, opacity), t(cardAnims[i].scrim, scrimOp)]
      })
    ).start()

    setZIdxs(COINS.map((_, i) => getLayout(i, p).zIndex))

    const front = ((p % N) + N) % N
    setCardStates(prev =>
      prev.map((cs, i) =>
        i === front
          ? { candles: generateCandles(), mountKey: cs.mountKey + 1, animate: true }
          : { ...cs, animate: false }
      )
    )
  }

  useEffect(() => {
    const timer = setInterval(step, 2600)
    return () => clearInterval(timer)
  }, [])

  // ── Actions ─────────────────────────────────────────────────────────────────
  async function handleJoinQueue() {
    if (!walletAddress) { Alert.alert('Connect wallet first'); return }
    setPotStore(pot * LAMPORTS_PER_USDC)
    router.push({ pathname: '/queue', params: { pot: String(pot * LAMPORTS_PER_USDC), wallet: walletAddress } })
  }

  async function handleCreateLink() {
    if (!walletAddress) { Alert.alert('Connect wallet first'); return }
    setPotStore(pot * LAMPORTS_PER_USDC)
    try {
      const { gameId } = await createPrivateGame(walletAddress, pot * LAMPORTS_PER_USDC)
      router.push({ pathname: '/lobby/[code]', params: { code: gameId, wallet: walletAddress, isPlayer1: '1' } })
      await Share.share({ message: `Join my fracs game — code: ${gameId}\nfracs://join/${gameId}` })
    } catch { Alert.alert('Error', 'Could not create game') }
  }

  const displayAddr = walletAddress
    ? `${walletAddress.slice(0, 4)}…${walletAddress.slice(-4)}`
    : null

  return (
    <SafeAreaView style={s.safe} edges={['top']}>

      {/* Wallet chip + settings */}
      <View style={s.topRow}>
        <Pressable style={s.walletChip}>
          <Ico name="wallet" size={16} color="#fff" />
          <Text style={s.walletChipTxt}>{displayAddr ?? 'Connect wallet'}</Text>
        </Pressable>
        <Pressable style={s.settingsBtn}>
          <Ico name="settings" size={20} color="#8e8e93" />
        </Pressable>
      </View>

      {/* Auto-rotating card carousel */}
      <View style={s.stage}>
        {COINS.map(([coin, tf], i) => {
          const cs = cardStates[i]
          return (
            <Animated.View
              key={i}
              style={[
                s.card,
                {
                  zIndex: zIdxs[i],
                  opacity: cardAnims[i].op,
                  transform: [
                    { translateX: cardAnims[i].tx },
                    { translateY: cardAnims[i].ty },
                    { scale: cardAnims[i].sc },
                  ],
                },
              ]}
            >
              <View style={s.cardHead}>
                <View style={s.cardNameRow}>
                  <Image source={{ uri: COIN_THUMB[coin] }} style={s.coinThumb} />
                  <Text style={s.cardCoin}>{coin}</Text>
                </View>
                <Text style={s.cardTf}>{tf}</Text>
              </View>
              <CandleChart key={cs.mountKey} candles={cs.candles} animate={cs.animate} />
              <Animated.View style={[s.cardScrim, { opacity: cardAnims[i].scrim }]} />
            </Animated.View>
          )
        })}
      </View>

      {/* Scrollable content below carousel */}
      <ScrollView contentContainerStyle={s.scroll} bounces={false} showsVerticalScrollIndicator={false}>

        {/* Stake */}
        <View style={s.stakeHeader}>
          <Text style={s.stakeLabel}>Stake</Text>
          <Text style={s.usdcLabel}>USDC</Text>
        </View>
        <View style={s.potRow}>
          {POT_PRESETS.map((p) => (
            <Pressable
              key={p}
              style={[s.potChip, pot === p && !customAmt && s.potChipActive]}
              onPress={() => { setPot(p); setCustomAmt('') }}
            >
              <Text style={[s.potChipTxt, pot === p && !customAmt && s.potChipTxtActive]}>
                {p === 0.5 ? '$0.50' : `$${p}`}
              </Text>
            </Pressable>
          ))}
          <Pressable
            style={[s.potChip, s.potChipCustom, !!customAmt && s.potChipActive]}
            onPress={() => {}}
          >
            {customAmt ? (
              <TextInput
                style={[s.customInput, s.potChipTxtActive]}
                keyboardType="decimal-pad"
                value={customAmt}
                onChangeText={(v) => {
                  setCustomAmt(v)
                  const n = parseFloat(v)
                  if (!isNaN(n) && n > 0) setPot(n)
                }}
                autoFocus
                selectTextOnFocus
              />
            ) : (
              <Text
                style={s.potChipTxt}
                onPress={() => setCustomAmt(' ')}
              >
                Custom
              </Text>
            )}
          </Pressable>
        </View>

        {/* Info card */}
        <View style={s.infoCard}>
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Winner takes</Text>
            <Text style={s.infoValueGreen}>${(pot * 2).toFixed(2)}</Text>
          </View>
          <View style={s.infoDivider} />
          <View style={s.infoRow}>
            <Text style={s.infoLabel}>Rounds</Text>
            <Text style={s.infoValue}>5</Text>
          </View>
        </View>

        {/* Find match */}
        <Pressable style={s.findMatchBtn} onPress={handleJoinQueue}>
          <Text style={s.findMatchTxt}>Find match</Text>
        </Pressable>
        <Text style={s.findMatchSub}>Random opponent from the queue</Text>

        {/* Share link / NFC */}
        <View style={s.altRow}>
          <Pressable style={s.altBtn} onPress={handleCreateLink}>
            <Ico name="link" size={17} color="#8a8a8a" />
            <Text style={s.altBtnTxt}>Share link</Text>
          </Pressable>
          <Pressable style={s.altBtn} onPress={() => Alert.alert('NFC', 'Tap phones together')}>
            <Ico name="nfc" size={17} color="#8a8a8a" />
            <Text style={s.altBtnTxt}>NFC tap</Text>
          </Pressable>
        </View>

        {/* Scan a chart */}
        <Pressable style={s.scanCard} onPress={() => router.push('/scan')}>
          <View style={s.scanIconBox}>
            <Ico name="chartCandle" size={20} color="#8a8a8a" />
          </View>
          <View style={s.scanTextBlock}>
            <Text style={s.scanTitle}>Scan a chart</Text>
            <Text style={s.scanSub}>Find historical fractal matches</Text>
          </View>
          <Ico name="chevronRight" size={18} color="#5c5c5c" />
        </Pressable>

        <View style={s.homeBar} />
      </ScrollView>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },

  // Top bar
  topRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, paddingHorizontal: 16 },
  walletChip: { height: 40, borderRadius: 20, backgroundColor: '#1c1c1e', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14 },
  walletChipTxt: { fontSize: 14, fontWeight: '500', color: '#fff' },
  settingsBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#1c1c1e', alignItems: 'center', justifyContent: 'center' },

  // Carousel
  stage: { position: 'relative', height: 166, marginTop: 18, overflow: 'visible' },
  card: {
    position: 'absolute',
    left: (SW - CARD_W) / 2,
    top: 6,
    width: CARD_W, height: CARD_H,
    backgroundColor: '#141414',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 12, padding: 12,
    gap: 8,
  },
  cardHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  coinThumb: { width: 20, height: 20, borderRadius: 10 },
  cardCoin: { fontSize: 16, fontWeight: '500', color: '#fff' },
  cardTf: { fontSize: 11, color: '#aeaeb2' },
  cardScrim: { position: 'absolute', inset: 0, top: 0, left: 0, right: 0, bottom: 0, borderRadius: 11, backgroundColor: '#000' },

  // Scroll content
  scroll: { paddingHorizontal: 16, paddingBottom: 32 },
  stakeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 18 },
  stakeLabel: { fontSize: 13, fontWeight: '500', color: '#8a8a8a' },
  usdcLabel: { fontSize: 13, fontWeight: '500', color: '#5c5c5c' },
  potRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  potChip: { flex: 1, height: 35, borderRadius: 18, borderWidth: 1, borderColor: '#2a2a2a', alignItems: 'center', justifyContent: 'center' },
  potChipActive: { backgroundColor: '#fff', borderColor: '#fff' },
  potChipTxt: { fontSize: 12, fontFamily: 'Geist_500Medium', color: '#fff' },
  potChipTxtActive: { color: '#000' },
  potChipCustom: { flex: 1.2 },
  customInput: { fontSize: 12, fontFamily: 'Geist_500Medium', color: '#000', padding: 0, textAlign: 'center', width: '100%' },
  infoCard: { marginTop: 10, backgroundColor: '#0f0f0f', borderWidth: 1, borderColor: '#222', borderRadius: 14, paddingHorizontal: 14 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', height: 37 },
  infoLabel: { fontSize: 11, color: '#8a8a8a' },
  infoValueGreen: { fontSize: 11, fontFamily: 'Geist_500Medium', color: '#30d158' },
  infoValue: { fontSize: 11, fontFamily: 'Geist_500Medium', color: '#fff' },
  infoDivider: { height: 1, backgroundColor: '#1f1f1f' },
  findMatchBtn: { marginTop: 24, height: 56, borderRadius: 28, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  findMatchTxt: { fontSize: 17, fontWeight: '500', color: '#000' },
  findMatchSub: { textAlign: 'center', fontSize: 13, color: '#5c5c5c', marginTop: 8 },
  altRow: { flexDirection: 'row', gap: 10, marginTop: 16 },
  altBtn: { flex: 1, height: 48, borderRadius: 24, borderWidth: 1, borderColor: '#2a2a2a', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  altBtnTxt: { fontSize: 15, fontWeight: '500', color: '#fff' },
  scanCard: { marginTop: 16, backgroundColor: '#0f0f0f', borderWidth: 1, borderColor: '#222', borderRadius: 16, padding: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  scanIconBox: { width: 44, height: 44, borderRadius: 10, backgroundColor: '#1a1a1a', alignItems: 'center', justifyContent: 'center' },
  scanTextBlock: { flex: 1 },
  scanTitle: { fontSize: 16, fontWeight: '500', color: '#fff' },
  scanSub: { fontSize: 13, color: '#8a8a8a', marginTop: 2 },
  homeBar: { width: 120, height: 4, borderRadius: 2, backgroundColor: '#fff', alignSelf: 'center', marginTop: 24 },
})
