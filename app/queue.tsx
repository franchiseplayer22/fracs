import React, { useEffect, useRef, useState, useCallback } from 'react'
import {
  View, Text, Pressable, StyleSheet, Animated, Easing,
  ActivityIndicator, Image, Linking, AppState, PanResponder,
  useWindowDimensions,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import Svg, { Path } from 'react-native-svg'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import {
  activateSoloFallback,
  joinQueue,
  type MatchResult,
} from '../lib/matchmaking'
import {
  IS_MAINNET,
  classifySolanaError,
  formatSol,
  shortenAddress,
  submitMatchEntryTx,
  useSolBalance,
} from '../lib/solana'
import { fetchTopCoins, type ChartClip } from '../lib/coingecko'
import { useGameStore } from '../stores/useGameStore'
import { Ico } from '../components/Icon'

const SOLO_FALLBACK_SECONDS = 5
const ESTIMATED_FEE_LAMPORTS = 5_000n

type QueuePhase = 'connect' | 'searching' | 'matched' | 'signing' | 'error'

interface CarouselCoin {
  id: string
  symbol: string
  name: string
  color: string
  iconUrl: string
  inset?: boolean
}

const DEFAULT_CAROUSEL_COINS: CarouselCoin[] = [
  {
    id: 'bitcoin',
    symbol: 'BTC',
    name: 'Bitcoin',
    color: '#F7931A',
    iconUrl: 'https://assets.coingecko.com/coins/images/1/large/bitcoin.png',
  },
  {
    id: 'ethereum',
    symbol: 'ETH',
    name: 'Ethereum',
    color: '#627EEA',
    iconUrl: 'https://assets.coingecko.com/coins/images/279/large/ethereum.png',
  },
  {
    id: 'solana',
    symbol: 'SOL',
    name: 'Solana',
    color: '#141414',
    iconUrl: 'https://assets.coingecko.com/coins/images/4128/large/solana.png',
    inset: true,
  },
  {
    id: 'sui',
    symbol: 'SUI',
    name: 'Sui',
    color: '#4DA2FF',
    iconUrl: 'https://assets.coingecko.com/coins/images/26375/large/sui-ocean-square.png',
  },
  {
    id: 'dogecoin',
    symbol: 'DOGE',
    name: 'Dogecoin',
    color: '#C2A633',
    iconUrl: 'https://assets.coingecko.com/coins/images/5/large/dogecoin.png',
  },
  {
    id: 'avalanche-2',
    symbol: 'AVAX',
    name: 'Avalanche',
    color: '#E84142',
    iconUrl: 'https://assets.coingecko.com/coins/images/12559/large/Avalanche_Circle_RedWhite_Trans.png',
  },
  {
    id: 'chainlink',
    symbol: 'LINK',
    name: 'Chainlink',
    color: '#2A5ADA',
    iconUrl: 'https://assets.coingecko.com/coins/images/877/large/chainlink-new-logo.png',
  },
  {
    id: 'ripple',
    symbol: 'XRP',
    name: 'XRP',
    color: '#346AA9',
    iconUrl: 'https://assets.coingecko.com/coins/images/44/large/xrp-symbol-white-128.png',
  },
]

const COIN_SIZE = 84
const COIN_SP = 92

function wrapOffset(d: number, n: number) {
  let r = ((d % n) + n) % n
  if (r > n / 2) r -= n
  return r
}

function CoinCarouselHeader({ coins }: { coins: CarouselCoin[] }) {
  const { width: screenW } = useWindowDimensions()
  const n = coins.length
  const [pos, setPos] = useState(0)

  const posRef = useRef(0)
  const targetRef = useRef(0)
  const draggingRef = useRef(false)
  const startPosRef = useRef(0)
  const lastXRef = useRef(0)
  const lastTRef = useRef(0)
  const velRef = useRef(0)
  const idleRef = useRef(0)

  // Smooth rAF animation loop matching the HTML carousel 1:1
  useEffect(() => {
    let rafId = 0
    const tick = () => {
      if (!draggingRef.current) {
        const diff = targetRef.current - posRef.current
        if (Math.abs(diff) > 0.001) {
          posRef.current += diff * 0.16
          setPos(posRef.current)
        } else if (posRef.current !== targetRef.current) {
          posRef.current = targetRef.current
          setPos(posRef.current)
        }
      }
      rafId = requestAnimationFrame(tick)
    }
    rafId = requestAnimationFrame(tick)

    const autoIv = setInterval(() => {
      if (!draggingRef.current && Date.now() - idleRef.current > 2600) {
        targetRef.current = Math.round(targetRef.current) + 1
      }
    }, 1800)

    return () => {
      cancelAnimationFrame(rafId)
      clearInterval(autoIv)
    }
  }, [])

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, gs) =>
        Math.abs(gs.dx) > 4 && Math.abs(gs.dx) > Math.abs(gs.dy),
      onPanResponderGrant: (e) => {
        draggingRef.current = true
        startPosRef.current = posRef.current
        lastXRef.current = e.nativeEvent.pageX
        lastTRef.current = Date.now()
        velRef.current = 0
      },
      onPanResponderMove: (e, gs) => {
        const now = Date.now()
        const dt = Math.max(1, now - lastTRef.current)
        velRef.current = (e.nativeEvent.pageX - lastXRef.current) / dt
        lastXRef.current = e.nativeEvent.pageX
        lastTRef.current = now

        posRef.current = startPosRef.current - gs.dx / COIN_SP
        setPos(posRef.current)
      },
      onPanResponderRelease: () => {
        draggingRef.current = false
        idleRef.current = Date.now()
        const r = Math.round(posRef.current)
        const flick = Math.round(posRef.current - (velRef.current * 160) / COIN_SP)
        targetRef.current = Math.max(r - 2, Math.min(r + 2, flick))
      },
      onPanResponderTerminate: () => {
        draggingRef.current = false
        idleRef.current = Date.now()
        targetRef.current = Math.round(posRef.current)
      },
    }),
  ).current

  const activeIdx = ((Math.round(pos) % n) + n) % n
  const activeCoin = coins[activeIdx] ?? coins[0]
  const centerX = screenW / 2 - COIN_SIZE / 2

  return (
    <View>
      <View style={s.track} {...panResponder.panHandlers}>
        {coins.map((c, i) => {
          const d = wrapOffset(i - pos, n)
          const a = Math.min(Math.abs(d), 2.5)
          const scale = 1 - a * 0.24
          const opacity = a > 2.2 ? 0 : Math.max(0, 1 - a * 0.36)
          const zIndex = 10 - Math.round(a * 2)

          return (
            <Pressable
              key={c.id}
              onPress={() => {
                idleRef.current = Date.now()
                targetRef.current = Math.round(posRef.current + wrapOffset(i - posRef.current, n))
              }}
              style={[
                s.coinBubble,
                c.inset && s.coinBubbleInset,
                {
                  left: centerX,
                  backgroundColor: c.color,
                  opacity,
                  zIndex,
                  transform: [{ translateX: d * COIN_SP }, { scale }],
                },
              ]}
            >
              <Image
                source={{ uri: c.iconUrl }}
                style={c.inset ? s.coinBubbleImgInset : s.coinBubbleImg}
                resizeMode={c.inset ? 'contain' : 'cover'}
              />
            </Pressable>
          )
        })}
      </View>

      <View style={s.coinTitleRow}>
        <Text style={s.coinTicker}>{activeCoin.symbol} </Text>
        <Text style={s.coinFullName}>{activeCoin.name}</Text>
      </View>
    </View>
  )
}

function SpinningLoader() {
  const spin = useRef(new Animated.Value(0)).current
  useEffect(() => {
    const anim = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 1000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    )
    anim.start()
    return () => anim.stop()
  }, [spin])

  const rotate = spin.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
  return (
    <Animated.View style={{ transform: [{ rotate }] }}>
      <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
        <Path
          d="M12 3a9 9 0 1 0 9 9"
          stroke="#777"
          strokeWidth={2}
          strokeLinecap="round"
        />
      </Svg>
    </Animated.View>
  )
}

export default function QueueScreen() {
  const { pot, source } = useLocalSearchParams<{ pot?: string; source?: string }>()
  const { account, connect, client, getTransactionSigner } = useMobileWallet()
  const { data: balanceLamports, refetch: refetchBalance } = useSolBalance(account?.address)

  const storePotLamports    = useGameStore((s) => s.potLamports)
  const pendingFractalClips = useGameStore((s) => s.pendingFractalClips)
  const startGame           = useGameStore((s) => s.startGame)
  const resetGame           = useGameStore((s) => s.resetGame)

  const stakeLamports = pot && Number(pot) > 0 ? Number(pot) : storePotLamports

  const [phase, setPhase]             = useState<QueuePhase>(account ? 'searching' : 'connect')
  const [countdown, setCountdown]     = useState(SOLO_FALLBACK_SECONDS)
  const [matchResult, setMatchResult] = useState<MatchResult | null>(null)
  const [carouselCoins, setCarouselCoins] = useState<CarouselCoin[]>(DEFAULT_CAROUSEL_COINS)
  const [errorMsg, setErrorMsg]       = useState<string | null>(null)
  const [insufficient, setInsufficient] = useState(false)
  const [signingBusy, setSigningBusy] = useState(false)

  const cancelQueueRef   = useRef<(() => void) | null>(null)
  const waitingGameIdRef = useRef<string | null>(null)
  const preloadedRef     = useRef<ChartClip[]>(pendingFractalClips ?? [])
  const resolvedRef      = useRef(false)
  const signingBusyRef   = useRef(false)
  const mountedRef       = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // Hydrate carousel icons from live CoinGecko /coins/markets cache
  useEffect(() => {
    fetchTopCoins(50)
      .then((top) => {
        if (!mountedRef.current || !top.length) return
        setCarouselCoins((prev) =>
          prev.map((c) => {
            const hit = top.find((t) => t.id === c.id)
            if (hit?.iconUrl) {
              return { ...c, iconUrl: hit.iconUrl.replace('/small/', '/large/') }
            }
            return c
          }),
        )
      })
      .catch(() => {})
  }, [])

  // Refresh live SOL balance when returning from Solana Faucet browser tab
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && account?.address) {
        refetchBalance()
      }
    })
    return () => sub.remove()
  }, [account?.address, refetchBalance])

  const balanceKnown = balanceLamports !== undefined
  const liveInsufficient =
    balanceKnown && balanceLamports < BigInt(stakeLamports) + ESTIMATED_FEE_LAMPORTS

  useEffect(() => {
    if (balanceKnown && !liveInsufficient) {
      setInsufficient(false)
    }
  }, [balanceKnown, liveInsufficient])

  // ── One-tap MWA SOL Stake Entry & Launch ────────────────────────────────────
  const signAndEnterMatch = useCallback(async (match: MatchResult) => {
    if (!account?.address || signingBusyRef.current) return
    signingBusyRef.current = true
    setSigningBusy(true)
    setErrorMsg(null)
    setInsufficient(false)
    setPhase('signing')

    try {
      const tx = await submitMatchEntryTx({
        playerAddress: account.address,
        client,
        getTransactionSigner,
        gameId: match.gameId,
        stakeLamports,
      })

      if (!mountedRef.current) return
      startGame(match.gameId, match.isPlayer1, match.game, {
        opponentMode: match.opponentMode,
        opponentAddress: match.opponentMode === 'bot'
          ? 'FRACS_BOT'
          : (match.isPlayer1 ? match.game?.player2 ?? null : match.game?.player1 ?? null),
        clips: match.clips,
        entryTxSignature: tx.signature,
      })
      router.replace({ pathname: '/game/[id]', params: { id: match.gameId } })
    } catch (err) {
      if (!mountedRef.current) return
      const classified = classifySolanaError(err)
      if (classified.kind === 'INSUFFICIENT_SOL') {
        setInsufficient(true)
        setErrorMsg(null)
      } else if (classified.kind === 'CANCELED') {
        setErrorMsg('Signature canceled. Tap below to try again.')
      } else {
        setErrorMsg(classified.message)
      }
      setPhase('matched')
      refetchBalance()
    } finally {
      signingBusyRef.current = false
      if (mountedRef.current) setSigningBusy(false)
    }
  }, [account?.address, client, getTransactionSigner, refetchBalance, stakeLamports, startGame])

  const signAndEnterRef = useRef(signAndEnterMatch)
  useEffect(() => {
    signAndEnterRef.current = signAndEnterMatch
  }, [signAndEnterMatch])

  const liveInsufficientRef = useRef(liveInsufficient)
  useEffect(() => {
    liveInsufficientRef.current = liveInsufficient
  }, [liveInsufficient])

  // ── Handle match found (human P2P OR 5-second solo-wager fallback) ─────────
  const handleMatchReady = useCallback((match: MatchResult) => {
    if (resolvedRef.current || !mountedRef.current) return
    resolvedRef.current = true
    cancelQueueRef.current?.()
    cancelQueueRef.current = null
    setMatchResult(match)
    setPhase('matched')

    if (liveInsufficientRef.current) {
      setInsufficient(true)
      return
    }
    signAndEnterRef.current(match)
  }, [])

  // ── Start P2P queue + 5-second solo-judge auto-fallback ────────────────────
  useEffect(() => {
    if (!account?.address) {
      setPhase('connect')
      return
    }

    resolvedRef.current = false
    setPhase('searching')
    setCountdown(SOLO_FALLBACK_SECONDS)
    setErrorMsg(null)
    setInsufficient(false)

    const queueHandlePromise = joinQueue(
      account.address,
      stakeLamports,
      (match) => handleMatchReady(match),
      () => {},
      preloadedRef.current.length > 0 ? preloadedRef.current : null,
    )

    queueHandlePromise
      .then((res) => {
        if (!mountedRef.current || resolvedRef.current) {
          if (!res.matchedImmediately) res.cancel()
          return
        }
        cancelQueueRef.current = res.cancel
        waitingGameIdRef.current = res.waitingGameId
        if (res.clips.length > 0) {
          preloadedRef.current = res.clips
        }
      })
      .catch(() => {})

    let remaining = SOLO_FALLBACK_SECONDS
    const tick = setInterval(() => {
      remaining -= 1
      if (mountedRef.current && !resolvedRef.current) {
        setCountdown(Math.max(0, remaining))
      }
      if (remaining <= 0) clearInterval(tick)
    }, 1000)

    const fallbackTimer = setTimeout(async () => {
      if (resolvedRef.current || !mountedRef.current) return
      try {
        const res = await queueHandlePromise.catch(() => null)
        if (res?.clips?.length) preloadedRef.current = res.clips
        if (res?.waitingGameId) waitingGameIdRef.current = res.waitingGameId
        if (resolvedRef.current || !mountedRef.current) return
        const soloMatch = await activateSoloFallback(
          account.address,
          stakeLamports,
          waitingGameIdRef.current,
          preloadedRef.current,
        )
        handleMatchReady(soloMatch)
      } catch {
        if (!mountedRef.current) return
        setPhase('error')
        setErrorMsg('Could not load live CoinGecko charts. Check your connection and retry.')
      }
    }, SOLO_FALLBACK_SECONDS * 1000)

    return () => {
      clearInterval(tick)
      clearTimeout(fallbackTimer)
      if (!resolvedRef.current) {
        cancelQueueRef.current?.()
        cancelQueueRef.current = null
      }
    }
  }, [account?.address, stakeLamports, handleMatchReady])

  async function handleConnectWallet() {
    setErrorMsg(null)
    try {
      await connect()
    } catch (err) {
      const info = classifySolanaError(err)
      if (info.kind !== 'CANCELED') setErrorMsg(info.message)
    }
  }

  function handleCancel() {
    resolvedRef.current = true
    cancelQueueRef.current?.()
    cancelQueueRef.current = null
    resetGame()
    router.replace('/')
  }

  const playerLabel = account
    ? (account.label || shortenAddress(account.address))
    : 'You'
  const playerInitials = account
    ? (account.label || account.address).slice(0, 2).toUpperCase()
    : 'YO'
  const oppLabel = matchResult
    ? (matchResult.opponentMode === 'bot'
        ? 'House bot'
        : shortenAddress(
            matchResult.isPlayer1
              ? (matchResult.game?.player2 ?? '')
              : (matchResult.game?.player1 ?? ''),
          ))
    : 'Searching'

  const showMatchedState = phase === 'matched' || phase === 'signing'
  const showEmptyWalletState = showMatchedState && (insufficient || liveInsufficient)
  const roundCount = matchResult?.clips.length || preloadedRef.current.length || 3

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.page}>

        {/* Top-left close button */}
        <Pressable style={s.closeBtn} onPress={handleCancel} disabled={signingBusy} hitSlop={8}>
          <Ico name="x" size={18} color="#bbb" />
        </Pressable>

        {/* Swipeable looping CoinGecko thumbnail carousel */}
        <CoinCarouselHeader coins={carouselCoins} />

        <View style={{ flex: 1 }} />

        {/* VS Avatar Row */}
        <View style={s.vsRow}>
          <View style={s.avatarCol}>
            <View style={s.playerAvatar}>
              <Text style={s.playerAvatarTxt}>{playerInitials}</Text>
            </View>
            <Text style={s.avatarLabel} numberOfLines={1}>{playerLabel}</Text>
          </View>

          <Text style={s.vsTxt}>vs</Text>

          <View style={s.avatarCol}>
            {showMatchedState ? (
              <View style={s.botAvatar}>
                {matchResult?.opponentMode === 'bot' ? (
                  <Ico name="robot" size={20} color="#ccc" />
                ) : (
                  <Text style={s.playerAvatarTxt}>
                    {oppLabel.slice(0, 2).toUpperCase()}
                  </Text>
                )}
              </View>
            ) : (
              <View style={s.searchingAvatar}>
                <SpinningLoader />
              </View>
            )}
            <Text style={[s.avatarLabel, !showMatchedState && s.muted]} numberOfLines={1}>
              {oppLabel}
            </Text>
          </View>
        </View>

        {/* Centered title + subtitle */}
        <View style={s.copyBlock}>
          <Text style={s.title}>
            {phase === 'connect'
              ? 'Connect your wallet'
              : phase === 'error'
                ? 'Connection issue'
                : showMatchedState
                  ? 'Opponent found'
                  : 'Looking for an opponent'}
          </Text>
          <Text style={s.subtitle}>
            {phase === 'connect'
              ? 'Connect a Solana wallet to join a match.'
              : phase === 'error'
                ? 'Could not fetch live CoinGecko charts.'
                : showMatchedState
                  ? `${roundCount} rounds. Call each one up or down.`
                  : `A bot takes the seat in 0:0${countdown} if no one joins`}
          </Text>
        </View>

        <View style={{ flex: 1 }} />

        {/* Bottom stake / fee / balance table card */}
        <View>
          <View style={s.tableCard}>
            <View style={s.rowFirst}>
              <Text style={s.muted}>Your stake</Text>
              <Text style={s.rowVal}>{formatSol(stakeLamports)}</Text>
            </View>

            {showMatchedState && (
              <View style={s.row}>
                <Text style={s.muted}>Network fee</Text>
                <Text style={s.rowVal}>{'< 0.001 SOL'}</Text>
              </View>
            )}

            <View style={s.row}>
              <Text style={s.muted}>Winner takes</Text>
              <Text style={[s.rowVal, { color: '#4ade80' }]}>
                {formatSol(stakeLamports * 2)}
              </Text>
            </View>

            {showMatchedState && (
              <View style={s.row}>
                <Text style={s.muted}>Wallet balance</Text>
                <Text style={[s.rowVal, showEmptyWalletState && { color: '#ff6b6b' }]}>
                  {balanceKnown ? formatSol(balanceLamports) : '…'}
                </Text>
              </View>
            )}
          </View>

          {showEmptyWalletState && (
            <Text style={s.errHint}>
              You need a bit over {formatSol(stakeLamports)} to cover the stake and fee.
            </Text>
          )}

          {!showEmptyWalletState && errorMsg && (
            <Text style={s.errHint}>{errorMsg}</Text>
          )}
        </View>

        {/* Bottom CTA buttons */}
        {phase === 'connect' && (
          <Pressable style={s.primaryBtn} onPress={handleConnectWallet}>
            <Text style={s.primaryBtnTxt}>Connect wallet</Text>
          </Pressable>
        )}

        {showEmptyWalletState && !IS_MAINNET && (
          <Pressable
            style={s.primaryBtn}
            onPress={() => Linking.openURL('https://faucet.solana.com/')}
          >
            <Text style={s.primaryBtnTxt}>Get devnet SOL</Text>
            <Ico name="externalLink" size={16} color="#000" />
          </Pressable>
        )}

        {showMatchedState && !showEmptyWalletState && matchResult && (
          <Pressable
            style={[s.primaryBtn, signingBusy && { opacity: 0.7 }]}
            onPress={() => signAndEnterMatch(matchResult)}
            disabled={signingBusy}
          >
            {signingBusy ? (
              <>
                <ActivityIndicator size="small" color="#000" />
                <Text style={s.primaryBtnTxt}>Confirming in wallet…</Text>
              </>
            ) : (
              <Text style={s.primaryBtnTxt}>
                Sign {formatSol(stakeLamports)} & play
              </Text>
            )}
          </Pressable>
        )}

        {phase === 'error' && (
          <Pressable
            style={s.primaryBtn}
            onPress={() => router.replace({ pathname: '/queue', params: { pot: String(stakeLamports), source } })}
          >
            <Text style={s.primaryBtnTxt}>Try again</Text>
          </Pressable>
        )}

        <Pressable style={s.secondaryBtn} onPress={handleCancel} disabled={signingBusy}>
          <Text style={s.secondaryBtnTxt}>Cancel</Text>
        </Pressable>

        <Text style={s.cgCredit}>Market data by CoinGecko</Text>

      </View>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },
  page: { flex: 1, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 18, gap: 14 },

  closeBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: '#1c1c1c',
    alignItems: 'center', justifyContent: 'center',
  },

  // CoinGecko swipeable looping carousel
  track: {
    position: 'relative',
    height: 120,
    marginHorizontal: -18,
    overflow: 'hidden',
    justifyContent: 'center',
  },
  coinBubble: {
    position: 'absolute',
    top: (120 - COIN_SIZE) / 2,
    width: COIN_SIZE,
    height: COIN_SIZE,
    borderRadius: COIN_SIZE / 2,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  coinBubbleImg: {
    width: COIN_SIZE,
    height: COIN_SIZE,
    borderRadius: COIN_SIZE / 2,
  },
  coinBubbleInset: {
    borderWidth: 1,
    borderColor: '#262626',
  },
  coinBubbleImgInset: {
    width: COIN_SIZE - 28,
    height: COIN_SIZE - 28,
  },
  coinTitleRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'baseline',
    marginTop: -4,
  },
  coinTicker: { color: '#fff', fontSize: 17, fontWeight: '500' },
  coinFullName: { color: '#8a8a8a', fontSize: 15 },

  vsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
  },
  avatarCol: { alignItems: 'center', maxWidth: 110 },
  playerAvatar: {
    width: 46, height: 46, borderRadius: 23,
    backgroundColor: '#5b5bd6',
    borderWidth: 2, borderColor: '#c9a227',
    alignItems: 'center', justifyContent: 'center',
  },
  playerAvatarTxt: { color: '#fff', fontSize: 14, fontWeight: '500' },
  searchingAvatar: {
    width: 46, height: 46, borderRadius: 23,
    borderWidth: 1.5, borderStyle: 'dashed', borderColor: '#444',
    alignItems: 'center', justifyContent: 'center',
  },
  botAvatar: {
    width: 46, height: 46, borderRadius: 23,
    backgroundColor: '#262626',
    alignItems: 'center', justifyContent: 'center',
  },
  avatarLabel: { color: '#fff', fontSize: 13, marginTop: 6 },
  vsTxt: { color: '#8a8a8a', fontSize: 14 },

  copyBlock: { alignItems: 'center', paddingHorizontal: 8 },
  title: { color: '#fff', fontSize: 20, fontWeight: '500', textAlign: 'center' },
  subtitle: { color: '#8a8a8a', fontSize: 14, marginTop: 4, textAlign: 'center' },

  tableCard: {
    backgroundColor: '#141414',
    borderWidth: 0.5,
    borderColor: '#262626',
    borderRadius: 20,
    paddingVertical: 2,
    paddingHorizontal: 16,
  },
  rowFirst: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 11,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 11,
    borderTopWidth: 0.5,
    borderTopColor: '#222',
  },
  muted: { color: '#8a8a8a', fontSize: 14 },
  rowVal: { color: '#fff', fontSize: 14, fontWeight: '400' },
  errHint: {
    fontSize: 13,
    color: '#ff8a8a',
    marginTop: 10,
    marginHorizontal: 4,
    lineHeight: 18,
  },

  primaryBtn: {
    height: 52,
    borderRadius: 999,
    backgroundColor: '#f2f2f2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnTxt: { color: '#000', fontSize: 16, fontWeight: '500' },

  secondaryBtn: {
    height: 52,
    borderRadius: 999,
    backgroundColor: '#1c1c1c',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnTxt: { color: '#fff', fontSize: 16, fontWeight: '500' },
  cgCredit: {
    color: '#444',
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 8,
  },
})
