import React, { useState, useRef, useEffect, useCallback } from 'react'
import {
  View, Text, Pressable, StyleSheet, Animated, Easing,
  Dimensions, Alert, Share, ScrollView, Image,
} from 'react-native'
import Svg, { Rect, Line, G } from 'react-native-svg'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useFocusEffect } from 'expo-router'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useGameStore } from '../stores/useGameStore'
import { createPrivateGame, fetchOpenMatches } from '../lib/matchmaking'
import {
  buildLongTailMatchClips,
  fetchSolanaTrendingPools,
  type SolanaTrendingPool,
} from '../lib/coingecko'
import type { DbGame } from '../lib/supabase'
import {
  IS_MAINNET,
  STAKE_PRESETS_SOL,
  classifySolanaError,
  formatSol,
  shortenAddress,
  solToLamports,
  useSolBalance,
  verifySeekerGenesisToken,
} from '../lib/solana'
import { Ico } from '../components/Icon'
import DepositSheetModal from '../components/DepositSheetModal'
import PoolDrawerModal from '../components/PoolDrawerModal'

const SOL_ICON = 'https://assets.coingecko.com/coins/images/4128/small/solana.png'

const { width: SW } = Dimensions.get('window')

const COINS: [string, string][] = [['SOL', '1D'], ['BTC', '4H'], ['ETH', '1D'], ['XRP', '1H'], ['AVAX', '4H']]
const COIN_THUMB: Record<string, string> = {
  SOL:  'https://assets.coingecko.com/coins/images/4128/small/solana.png',
  BTC:  'https://assets.coingecko.com/coins/images/1/small/bitcoin.png',
  ETH:  'https://assets.coingecko.com/coins/images/279/small/ethereum.png',
  XRP:  'https://assets.coingecko.com/coins/images/44/small/xrp-symbol-white-128.png',
  AVAX: 'https://assets.coingecko.com/coins/images/12559/small/Avalanche_Circle_RedWhite_Trans.png',
}
const N       = COINS.length
const SIDE    = 136
const CARD_W  = 220
const CARD_H  = 139
const CHART_W = 190
const CHART_H = 84

const AVATAR_COLORS = ['#1a5c38', '#6b1a35', '#3b2a7a', '#1d4d72', '#6a4118']

// ── Candle generation (decorative home carousel preview) ──────────────────────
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

// ── Card layout math ──────────────────────────────────────────────────────────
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

// ── Candle chart SVG ──────────────────────────────────────────────────────────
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
        Animated.timing(a, { toValue: 1, duration: 350, delay: i * 28, easing: Easing.out(Easing.quad), useNativeDriver: true })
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
        return (
          <AnimatedG key={i} opacity={anims[i]}>
            <Line x1={cx} y1={getY(c.h)} x2={cx} y2={getY(c.l)} stroke={col} strokeWidth={1} />
            <Rect x={cx - bw / 2} y={bodyTop} width={bw} height={bodyH} fill={col} />
          </AnimatedG>
        )
      })}
    </Svg>
  )
}

function fmtAge(iso: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000))
  if (diffSec < 60) return `${diffSec}s ago`
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}m ago`
  return `${Math.floor(diffMin / 60)}h ago`
}

// ── Home screen ───────────────────────────────────────────────────────────────
interface CardState { candles: Candle[]; mountKey: number; animate: boolean }

export default function HomeScreen() {
  const [potSol, setPotSol]               = useState<number>(STAKE_PRESETS_SOL[0])
  const [busy, setBusy]                   = useState(false)
  const [activeTab, setActiveTab]         = useState<'play' | 'scan'>('play')
  const [showDeposit, setShowDeposit]     = useState(false)
  const [showStakePicker, setShowStakePicker] = useState(false)
  const [openMatches, setOpenMatches]     = useState<DbGame[]>([])
  const [loadingOpen, setLoadingOpen]     = useState(false)
  const [trendingPools, setTrendingPools] = useState<SolanaTrendingPool[]>([])
  const [selectedPool, setSelectedPool]   = useState<SolanaTrendingPool | null>(null)
  const [verifyingSgt, setVerifyingSgt]   = useState(false)

  const { account, connect, disconnect, signIn } = useMobileWallet()
  const { data: balanceLamports, isLoading: loadingBal, refetch: refetchBalance } = useSolBalance(account?.address)

  const setPotStore            = useGameStore((s) => s.setPot)
  const setPendingFractalClips = useGameStore((s) => s.setPendingFractalClips)
  const resetGame              = useGameStore((s) => s.resetGame)
  const sgtVerified            = useGameStore((s) => s.sgtVerified)
  const sgtMemberNumber        = useGameStore((s) => s.sgtMemberNumber)
  const setSgtStatus           = useGameStore((s) => s.setSgtStatus)

  const walletAddress = account?.address ?? null

  // Refresh open P2P lobbies + live SOL balance whenever home gains focus
  const loadOpenMatches = useCallback(async () => {
    setLoadingOpen(true)
    try {
      const rows = await fetchOpenMatches(walletAddress)
      setOpenMatches(rows)
    } finally {
      setLoadingOpen(false)
    }
  }, [walletAddress])

  useFocusEffect(
    useCallback(() => {
      setActiveTab('play')
      resetGame()
      loadOpenMatches()
      if (account?.address) refetchBalance()
    }, [account?.address, loadOpenMatches, refetchBalance, resetGame]),
  )

  // ── Carousel ────────────────────────────────────────────────────────────────
  const posRef = useRef(0)
  const cardAnims = useRef(
    COINS.map((_, i) => {
      const { tx, ty, sc, opacity, scrimOp } = getLayout(i, 0)
      return {
        tx: new Animated.Value(tx), ty: new Animated.Value(ty),
        sc: new Animated.Value(sc), op: new Animated.Value(opacity),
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
        i === front ? { candles: generateCandles(), mountKey: cs.mountKey + 1, animate: true } : { ...cs, animate: false }
      )
    )
  }
  useEffect(() => {
    fetchSolanaTrendingPools(6).then(setTrendingPools).catch(() => {})
  }, [])

  useEffect(() => {
    const timer = setInterval(step, 2600)
    return () => clearInterval(timer)
  }, [])

  // ── Wallet Connect / Disconnect ─────────────────────────────────────────────
  async function ensureConnected(): Promise<string | null> {
    if (account?.address) return account.address
    try {
      const connected = await connect()
      return connected.address
    } catch (err) {
      const info = classifySolanaError(err)
      if (info.kind !== 'CANCELED') {
        Alert.alert('Wallet Error', info.message)
      }
      return null
    }
  }

  async function handleWalletPillPress() {
    if (account?.address) {
      setShowDeposit(true)
    } else {
      await ensureConnected()
    }
  }

  async function handleDisconnect() {
    try {
      await disconnect()
    } catch {
      // Ignore disconnect errors
    }
  }

  async function handleVerifySgt() {
    if (!account?.address || verifyingSgt) return
    setVerifyingSgt(true)
    try {
      const res = await verifySeekerGenesisToken({
        playerAddress: account.address,
        signIn,
      })
      setSgtStatus(res.verified, res.mintCount, res.memberNumber ?? null)
      if (res.verified) {
        Alert.alert(
          'Seeker Verified',
          res.memberNumber
            ? `Confirmed Seeker Genesis Token #${res.memberNumber} on Solana Mainnet.`
            : `Confirmed ${res.mintCount} Seeker Genesis Token on Solana Mainnet.`,
        )
      } else {
        Alert.alert('No SGT Found', 'No Seeker Genesis Token was found in this wallet on Solana Mainnet.')
      }
    } catch (err) {
      const info = classifySolanaError(err)
      if (info.kind !== 'CANCELED') {
        Alert.alert('Verification Error', info.message)
      }
    } finally {
      setVerifyingSgt(false)
    }
  }

  async function handlePlayLongTailPool(pool: SolanaTrendingPool) {
    if (busy) return
    setBusy(true)
    try {
      const addr = await ensureConnected()
      if (!addr) return
      const lamports = solToLamports(potSol)
      setPotStore(lamports)
      const clips = await buildLongTailMatchClips(pool, trendingPools, 3)
      setPendingFractalClips(clips)
      setSelectedPool(null)
      router.push({ pathname: '/queue', params: { pot: String(lamports), wallet: addr, source: 'longtail' } })
    } catch {
      Alert.alert('Pool Data Error', `Could not load CoinGecko Onchain candles for ${pool.name}.`)
    } finally {
      setBusy(false)
    }
  }

  // ── Matchmaking Actions ─────────────────────────────────────────────────────
  async function handleFindMatch() {
    if (busy) return
    setBusy(true)
    try {
      const addr = await ensureConnected()
      if (!addr) return
      const lamports = solToLamports(potSol)
      setPotStore(lamports)
      setPendingFractalClips(null)
      router.push({ pathname: '/queue', params: { pot: String(lamports), wallet: addr } })
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateLink() {
    if (busy) return
    setBusy(true)
    try {
      const addr = await ensureConnected()
      if (!addr) return
      const lamports = solToLamports(potSol)
      setPotStore(lamports)
      const { gameId, joinUrl } = await createPrivateGame(addr, lamports)
      router.push({
        pathname: '/lobby/[code]',
        params: { code: gameId, wallet: addr, isPlayer1: '1', pot: String(lamports) },
      })
      Share.share({ message: `Join my fracs match (${potSol} SOL) — code: ${gameId}\n${joinUrl}` }).catch(() => {})
    } catch {
      Alert.alert('Lobby Error', 'Could not create private lobby. Check your connection.')
    } finally {
      setBusy(false)
    }
  }

  async function handleJoinOpenMatch(game: DbGame) {
    if (busy) return
    setBusy(true)
    try {
      const addr = await ensureConnected()
      if (!addr) return
      setPotStore(game.pot_lamports)
      router.push({
        pathname: '/lobby/[code]',
        params: {
          code: game.id,
          wallet: addr,
          isPlayer1: '0',
          pot: String(game.pot_lamports),
        },
      })
    } finally {
      setBusy(false)
    }
  }

  function handleTabPress(tab: typeof activeTab) {
    setActiveTab(tab)
    if (tab === 'scan') router.push('/scan')
  }

  const displayBalance = !account
    ? 'Connect'
    : loadingBal || balanceLamports === undefined
      ? '…'
      : `${(Number(balanceLamports) / 1_000_000_000).toFixed(3)}`

  return (
    <SafeAreaView style={s.safe} edges={['top']}>
      <View style={{ flex: 1 }}>

        <ScrollView contentContainerStyle={s.scroll} bounces={false} showsVerticalScrollIndicator={false}>

          {/* ── Header ───────────────────────────────────────────────────── */}
          <View style={s.header}>
            <Text style={s.logoTxt}>fracs</Text>
            <Pressable style={s.iconBtn} onPress={() => setShowDeposit(true)}>
              <Ico name="wallet" size={18} color={account ? '#00FF88' : '#8e8e93'} />
            </Pressable>
          </View>

          {/* ── User row: MWA identity pill + live SOL balance pill ───────── */}
          <View style={s.userRow}>
            <Pressable style={s.identityPill} onPress={handleWalletPillPress}>
              <View style={[s.avatarRing, !account && { borderColor: '#333' }]}>
                <View style={s.avatarInner}>
                  <Text style={s.avatarTxt}>
                    {account ? (account.label || account.address).slice(0, 2).toUpperCase() : 'MW'}
                  </Text>
                </View>
              </View>
              <View style={s.identityInfo}>
                <View style={s.userNameRow}>
                  <Text style={s.userName} numberOfLines={1}>
                    {account ? (account.label || shortenAddress(account.address)) : 'Connect Wallet'}
                  </Text>
                  <Ico name="chevronDown" size={13} color="#5c5c5c" />
                </View>
                <View style={s.rankRow}>
                  <Ico name="shield" size={11} color={sgtVerified ? '#C9A227' : account ? '#00FF88' : '#8a8a8a'} />
                  <Text style={[s.rankTxt, { color: sgtVerified ? '#C9A227' : account ? '#00FF88' : '#8a8a8a' }]}>
                    {sgtVerified
                      ? (sgtMemberNumber ? `Seeker #${sgtMemberNumber} ✓` : 'Seeker Verified ✓')
                      : account
                        ? (IS_MAINNET ? 'Solana Mainnet' : 'Solana Devnet')
                        : 'MWA · Seed Vault'}
                  </Text>
                </View>
              </View>
            </Pressable>

            <Pressable style={s.balancePill} onPress={() => setShowDeposit(true)}>
              <Image source={{ uri: SOL_ICON }} style={s.solCircle} />
              <Text style={s.balanceAmt}>{displayBalance}</Text>
            </Pressable>
          </View>

          {/* ── Market label ─────────────────────────────────────────────── */}
          <View style={s.marketLabelRow}>
            <Text style={s.marketLabel}>Live CoinGecko markets</Text>
            <Text style={s.marketSub}>3 rounds · 1v1</Text>
          </View>

          {/* ── Carousel ─────────────────────────────────────────────────── */}
          <View style={s.stage}>
            {COINS.map(([coin, tf], i) => {
              const cs = cardStates[i]
              return (
                <Animated.View
                  key={i}
                  style={[s.card, {
                    zIndex: zIdxs[i],
                    opacity: cardAnims[i].op,
                    transform: [
                      { translateX: cardAnims[i].tx },
                      { translateY: cardAnims[i].ty },
                      { scale: cardAnims[i].sc },
                    ],
                  }]}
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

          {/* ── CTA row ──────────────────────────────────────────────────── */}
          <View style={s.ctaRow}>
            <Pressable style={s.stakePill} onPress={() => setShowStakePicker(true)}>
              <View style={s.stakeTopRow}>
                <Text style={s.stakeAmt}>{potSol} SOL</Text>
                <Ico name="chevronUp" size={12} color="#8a8a8a" />
              </View>
              <Text style={s.stakeWinLine}>win {(potSol * 2).toFixed(2)}</Text>
            </Pressable>

            <Pressable
              style={[s.findMatchBtn, busy && { opacity: 0.6 }]}
              onPress={handleFindMatch}
              disabled={busy}
            >
              <Text style={s.findMatchTxt}>{busy ? 'Connecting…' : 'Find match'}</Text>
            </Pressable>

            <Pressable style={s.iconRoundBtn} onPress={handleCreateLink} disabled={busy}>
              <Ico name="link" size={18} color="#8a8a8a" />
            </Pressable>

            <Pressable style={s.iconRoundBtn} onPress={() => router.push('/scan')}>
              <Ico name="scan" size={18} color="#8a8a8a" />
            </Pressable>
          </View>

          {/* ── Trending on Solana (CoinGecko Onchain Long-Tail) ─────────── */}
          {trendingPools.length > 0 && (
            <View style={s.trendingWrap}>
              <View style={s.sectionHeader}>
                <Text style={s.sectionTitle}>Trending on Solana</Text>
                <Text style={s.seeAll}>CoinGecko Onchain</Text>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={s.trendingScroll}
              >
                {trendingPools.map((pool) => {
                  const up = pool.change24h >= 0
                  return (
                    <Pressable key={pool.id} style={s.trendPill} onPress={() => setSelectedPool(pool)}>
                      {pool.iconUrl ? (
                        <Image source={{ uri: pool.iconUrl }} style={s.trendIcon} />
                      ) : null}
                      <Text style={s.trendName} numberOfLines={1}>{pool.name}</Text>
                      <Text style={[s.trendChg, { color: up ? '#4ade80' : '#ff6b6b' }]}>
                        {up ? '+' : ''}{pool.change24h.toFixed(1)}%
                      </Text>
                    </Pressable>
                  )
                })}
              </ScrollView>
            </View>
          )}

          {/* ── Open matches (live Supabase waiting lobbies) ─────────────── */}
          <View style={s.sectionHeader}>
            <Text style={s.sectionTitle}>Open P2P matches</Text>
            <Pressable onPress={loadOpenMatches}>
              <Text style={s.seeAll}>{loadingOpen ? 'Refreshing…' : 'Refresh'}</Text>
            </Pressable>
          </View>

          <View style={s.matchList}>
            {openMatches.length === 0 ? (
              <View style={s.emptyMatches}>
                <Text style={s.emptyTitle}>No live P2P lobbies waiting right now</Text>
                <Text style={s.emptySub}>
                  Tap Find match to queue P2P — auto-matches solo bot in 5s
                </Text>
              </View>
            ) : (
              openMatches.map((m, i) => (
                <View key={m.id} style={[s.matchRow, i < openMatches.length - 1 && s.matchRowBorder]}>
                  <View style={[s.matchAvatar, { backgroundColor: AVATAR_COLORS[i % AVATAR_COLORS.length] }]}>
                    <Text style={s.matchAvatarTxt}>{m.player1.slice(0, 2).toUpperCase()}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={s.matchName}>{shortenAddress(m.player1)}</Text>
                    <Text style={s.matchInfo}>Code {m.id} · {fmtAge(m.created_at)}</Text>
                  </View>
                  <Text style={s.matchStake}>{formatSol(m.pot_lamports)}</Text>
                  <Pressable style={s.playBtn} onPress={() => handleJoinOpenMatch(m)}>
                    <Text style={s.playBtnTxt}>Play</Text>
                  </Pressable>
                </View>
              ))
            )}
          </View>

          <Text style={s.cgAttrib}>Market & onchain data powered by CoinGecko</Text>
          <View style={{ height: 18 }} />
        </ScrollView>

        {/* Stake picker sheet (real SOL presets) */}
        {showStakePicker && (
          <Pressable style={s.pickerBackdrop} onPress={() => setShowStakePicker(false)}>
            <Pressable style={s.pickerSheet} onPress={() => {}}>
              <View style={s.pickerHandle} />
              <Text style={s.pickerTitle}>Match Wager (SOL)</Text>
              <View style={s.pickerGrid}>
                {STAKE_PRESETS_SOL.map((p) => (
                  <Pressable
                    key={p}
                    style={[s.pickerChip, potSol === p && s.pickerChipActive]}
                    onPress={() => { setPotSol(p); setShowStakePicker(false) }}
                  >
                    <Text style={[s.pickerChipTxt, potSol === p && s.pickerChipTxtActive]}>
                      {p} SOL
                    </Text>
                  </Pressable>
                ))}
              </View>
            </Pressable>
          </Pressable>
        )}

        <DepositSheetModal
          visible={showDeposit}
          onClose={() => setShowDeposit(false)}
          walletAddress={walletAddress}
          balanceLamports={balanceLamports}
          sgtVerified={sgtVerified}
          sgtMemberNumber={sgtMemberNumber}
          verifyingSgt={verifyingSgt}
          onVerifySgt={handleVerifySgt}
          onConnectWallet={() => { ensureConnected() }}
          onDisconnectWallet={handleDisconnect}
        />

        <PoolDrawerModal
          pool={selectedPool}
          onClose={() => setSelectedPool(null)}
        />

        {/* ── Bottom nav ───────────────────────────────────────────────────── */}
        <View style={s.bottomNav}>
          {([
            { key: 'play', icon: 'gamepad', label: 'Play' },
            { key: 'scan', icon: 'scan',    label: 'Scan Fracs' },
          ] as const).map(({ key, icon, label }) => {
            const active = activeTab === key
            return (
              <Pressable key={key} style={s.navTab} onPress={() => handleTabPress(key)}>
                <Ico name={icon} size={22} color={active ? '#fff' : '#5c5c5c'} />
                <Text style={[s.navLabel, active && s.navLabelActive]}>{label}</Text>
              </Pressable>
            )
          })}
        </View>

      </View>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  safe:   { flex: 1, backgroundColor: '#000' },
  scroll: { paddingBottom: 16 },

  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12,
  },
  logoTxt: { fontSize: 22, fontWeight: '700', color: '#fff', letterSpacing: -0.5 },
  iconBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: '#1c1c1e', alignItems: 'center', justifyContent: 'center',
  },

  userRow: {
    flexDirection: 'row', alignItems: 'stretch', gap: 10,
    paddingHorizontal: 16, marginBottom: 10,
  },
  identityPill: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#111', borderRadius: 100,
    borderWidth: 1, borderColor: '#222',
    paddingVertical: 7, paddingHorizontal: 10,
  },
  avatarRing: {
    width: 42, height: 42, borderRadius: 21,
    borderWidth: 2, borderColor: '#00FF88',
    alignItems: 'center', justifyContent: 'center',
  },
  avatarInner: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: '#5856d6',
    alignItems: 'center', justifyContent: 'center',
  },
  avatarTxt:    { fontSize: 13, fontWeight: '700', color: '#fff' },
  identityInfo: { flex: 1 },
  userNameRow:  { flexDirection: 'row', alignItems: 'center', gap: 4 },
  userName:     { fontSize: 14, fontWeight: '600', color: '#fff', flexShrink: 1 },
  rankRow:      { flexDirection: 'row', alignItems: 'center', gap: 3, marginTop: 1 },
  rankTxt:      { fontSize: 11, fontWeight: '600' },

  balancePill: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: '#111', borderRadius: 100,
    borderWidth: 1, borderColor: '#222',
    paddingHorizontal: 14,
  },
  solCircle:  { width: 22, height: 22, borderRadius: 11 },
  balanceAmt: { fontSize: 15, fontWeight: '700', color: '#fff', letterSpacing: -0.3 },

  marketLabelRow: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, marginBottom: 10,
  },
  marketLabel: { fontSize: 13, fontWeight: '500', color: '#8a8a8a' },
  marketSub:   { fontSize: 12, color: '#5c5c5c' },

  stage: { position: 'relative', height: 166, overflow: 'visible', marginBottom: 18 },
  card: {
    position: 'absolute',
    left: (SW - CARD_W) / 2,
    top: 6,
    width: CARD_W, height: CARD_H,
    backgroundColor: '#141414',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
    borderRadius: 12, padding: 12, gap: 8,
  },
  cardHead:    { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  coinThumb:   { width: 20, height: 20, borderRadius: 10 },
  cardCoin:    { fontSize: 16, fontWeight: '500', color: '#fff' },
  cardTf:      { fontSize: 11, color: '#aeaeb2', backgroundColor: '#222', borderRadius: 5, paddingHorizontal: 6, paddingVertical: 2 },
  cardScrim:   { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 11, backgroundColor: '#000' },

  ctaRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingHorizontal: 16, marginBottom: 24,
  },
  stakePill: {
    width: 94, height: 48, borderRadius: 24,
    backgroundColor: '#111',
    borderWidth: 0.5, borderColor: '#2a2a2a',
    alignItems: 'center', justifyContent: 'center',
  },
  stakeTopRow:  { flexDirection: 'row', alignItems: 'center', gap: 3 },
  stakeAmt:     { fontSize: 14, fontWeight: '600', color: '#fff' },
  stakeWinLine: { fontSize: 10, color: '#22c55e' },
  findMatchBtn: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    height: 48, borderRadius: 24, backgroundColor: '#fff',
  },
  findMatchTxt: { fontSize: 16, fontWeight: '600', color: '#000' },
  iconRoundBtn: {
    width: 48, height: 48, borderRadius: 24,
    backgroundColor: '#111',
    borderWidth: 0.5, borderColor: '#2a2a2a',
    alignItems: 'center', justifyContent: 'center',
  },

  pickerBackdrop: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end', zIndex: 99,
  },
  pickerSheet: {
    backgroundColor: '#111', borderTopLeftRadius: 24, borderTopRightRadius: 24,
    paddingHorizontal: 20, paddingBottom: 48, paddingTop: 14,
    borderTopWidth: 1, borderTopColor: '#222',
  },
  pickerHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#333', alignSelf: 'center', marginBottom: 18 },
  pickerTitle:  { fontSize: 16, fontWeight: '700', color: '#fff', marginBottom: 16 },
  pickerGrid:   { flexDirection: 'row', gap: 8 },
  pickerChip: {
    flex: 1, height: 48, borderRadius: 24,
    borderWidth: 1, borderColor: '#2a2a2a',
    alignItems: 'center', justifyContent: 'center',
  },
  pickerChipActive:    { backgroundColor: '#fff', borderColor: '#fff' },
  pickerChipTxt:       { fontSize: 13, fontWeight: '600', color: '#fff' },
  pickerChipTxtActive: { color: '#000' },

  sectionHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, marginBottom: 10,
  },
  sectionTitle: { fontSize: 13, fontWeight: '500', color: '#8a8a8a' },
  seeAll:       { fontSize: 13, color: '#8a8a8a' },
  matchList: {
    marginHorizontal: 16, backgroundColor: '#111',
    borderRadius: 16, borderWidth: 1, borderColor: '#222', overflow: 'hidden',
  },
  emptyMatches: {
    paddingVertical: 20, paddingHorizontal: 16, alignItems: 'center', gap: 4,
  },
  emptyTitle: { fontSize: 14, fontWeight: '600', color: '#fff' },
  emptySub:   { fontSize: 12, color: '#6b6b70', textAlign: 'center' },
  matchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    paddingVertical: 12, paddingHorizontal: 14,
  },
  matchRowBorder: { borderBottomWidth: 1, borderBottomColor: '#1f1f1f' },
  matchAvatar: {
    width: 38, height: 38, borderRadius: 19,
    alignItems: 'center', justifyContent: 'center',
  },
  matchAvatarTxt: { fontSize: 13, fontWeight: '700', color: '#fff' },
  matchName:  { fontSize: 14, fontWeight: '600', color: '#fff' },
  matchInfo:  { fontSize: 12, color: '#5c5c5c' },
  matchStake: { fontSize: 13, fontWeight: '600', color: '#fff', marginRight: 4 },
  playBtn: {
    backgroundColor: '#1c1c1e', borderRadius: 20,
    paddingHorizontal: 16, paddingVertical: 7,
  },
  playBtnTxt: { fontSize: 13, fontWeight: '600', color: '#fff' },

  trendingWrap: { marginBottom: 20 },
  trendingScroll: { paddingHorizontal: 16, gap: 8 },
  trendPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    backgroundColor: '#111', borderRadius: 999,
    borderWidth: 1, borderColor: '#222',
    paddingHorizontal: 10, paddingVertical: 6,
  },
  trendIcon: { width: 18, height: 18, borderRadius: 9, backgroundColor: '#1c1c1e' },
  trendName: { fontSize: 12, fontWeight: '600', color: '#fff', maxWidth: 84 },
  trendChg:  { fontSize: 12, fontWeight: '600' },
  cgAttrib: {
    fontSize: 11, color: '#5c5c5c', textAlign: 'center', marginTop: 16,
  },

  bottomNav: {
    flexDirection: 'row',
    borderTopWidth: 1, borderTopColor: '#1a1a1a',
    backgroundColor: '#000',
    paddingBottom: 24, paddingTop: 10,
  },
  navTab:         { flex: 1, alignItems: 'center', gap: 4 },
  navLabel:       { fontSize: 10, color: '#5c5c5c', fontWeight: '500' },
  navLabelActive: { color: '#fff' },
})
