import React, { useEffect, useRef, useState, useCallback } from 'react'
import { View, Text, Pressable, StyleSheet, Animated, ActivityIndicator } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import {
  activateSoloFallback,
  joinQueue,
  type MatchResult,
} from '../lib/matchmaking'
import {
  classifySolanaError,
  formatSol,
  shortenAddress,
  submitMatchEntryTx,
} from '../lib/solana'
import { useGameStore } from '../stores/useGameStore'
import type { ChartClip } from '../lib/coingecko'
import { Ico } from '../components/Icon'

const SOLO_FALLBACK_SECONDS = 5

type QueuePhase =
  | 'connect'
  | 'searching'
  | 'matched'
  | 'signing'
  | 'error'

export default function QueueScreen() {
  const { pot, source } = useLocalSearchParams<{ pot?: string; source?: string }>()
  const { account, connect, client, getTransactionSigner } = useMobileWallet()

  const storePotLamports    = useGameStore((s) => s.potLamports)
  const pendingFractalClips = useGameStore((s) => s.pendingFractalClips)
  const startGame           = useGameStore((s) => s.startGame)
  const resetGame           = useGameStore((s) => s.resetGame)

  const stakeLamports = pot && Number(pot) > 0 ? Number(pot) : storePotLamports
  const isFractalMatch = source === 'fractal' || Boolean(pendingFractalClips && pendingFractalClips.length > 0)

  const [phase, setPhase]         = useState<QueuePhase>(account ? 'searching' : 'connect')
  const [countdown, setCountdown] = useState(SOLO_FALLBACK_SECONDS)
  const [statusMsg, setStatusMsg] = useState(
    isFractalMatch ? 'Loading fractal rounds & searching P2P…' : 'Searching for P2P opponent…',
  )
  const [matchResult, setMatchResult] = useState<MatchResult | null>(null)
  const [errorMsg, setErrorMsg]       = useState<string | null>(null)
  const [signingBusy, setSigningBusy] = useState(false)

  const pulseAnim        = useRef(new Animated.Value(1)).current
  const cancelQueueRef   = useRef<(() => void) | null>(null)
  const waitingGameIdRef = useRef<string | null>(null)
  const preloadedRef     = useRef<ChartClip[]>(pendingFractalClips ?? [])
  const resolvedRef      = useRef(false)
  const mountedRef       = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.07, duration: 750, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 750, useNativeDriver: true }),
      ]),
    )
    loop.start()
    return () => loop.stop()
  }, [pulseAnim])

  // ── One-tap MWA SOL Stake Entry & Launch ────────────────────────────────────
  const signAndEnterMatch = useCallback(async (match: MatchResult) => {
    if (!account?.address || signingBusy) return
    setSigningBusy(true)
    setErrorMsg(null)
    setPhase('signing')
    setStatusMsg(`Approve ${formatSol(stakeLamports)} wager in wallet…`)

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
      setErrorMsg(classified.message)
      setPhase('matched')
    } finally {
      if (mountedRef.current) setSigningBusy(false)
    }
  }, [account?.address, client, getTransactionSigner, signingBusy, stakeLamports, startGame])

  // ── Handle match found (human P2P OR 5-second solo-wager fallback) ─────────
  const handleMatchReady = useCallback((match: MatchResult) => {
    if (resolvedRef.current || !mountedRef.current) return
    resolvedRef.current = true
    cancelQueueRef.current?.()
    cancelQueueRef.current = null
    setMatchResult(match)
    setPhase('matched')
    setStatusMsg(
      match.opponentMode === 'bot'
        ? 'Solo Wager Opponent ready'
        : `Matched vs ${shortenAddress(match.isPlayer1 ? (match.game?.player2 ?? '') : (match.game?.player1 ?? ''))}`,
    )
    // Trigger one-tap MWA signing right away
    signAndEnterMatch(match)
  }, [signAndEnterMatch])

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

    let queueHandlePromise: Promise<{
      cancel: () => void
      waitingGameId: string | null
      clips: ChartClip[]
      matchedImmediately: boolean
    }> | null = null

    queueHandlePromise = joinQueue(
      account.address,
      stakeLamports,
      (match) => handleMatchReady(match),
      () => {
        // Non-fatal: 5-second solo fallback will still start cleanly with live CoinGecko clips
      },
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
        if (res.clips.length > 0) preloadedRef.current = res.clips
      })
      .catch(() => {
        // Handled by fallback timer below
      })

    // 1-second visible countdown
    let remaining = SOLO_FALLBACK_SECONDS
    const tick = setInterval(() => {
      remaining -= 1
      if (mountedRef.current && !resolvedRef.current) {
        setCountdown(Math.max(0, remaining))
      }
      if (remaining <= 0) clearInterval(tick)
    }, 1000)

    // Strict 5-second auto-fallback so a single hackathon judge is never stuck
    const fallbackTimer = setTimeout(async () => {
      if (resolvedRef.current || !mountedRef.current) return
      setStatusMsg('No second player yet — matching Solo Wager Bot…')
      try {
        if (queueHandlePromise) {
          const res = await queueHandlePromise.catch(() => null)
          if (res?.clips?.length) preloadedRef.current = res.clips
          if (res?.waitingGameId) waitingGameIdRef.current = res.waitingGameId
        }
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
        setErrorMsg('Could not load live CoinGecko charts. Check your internet connection and retry.')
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

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Animated.View style={[styles.orb, { transform: [{ scale: pulseAnim }] }]}>
          {phase === 'signing' ? (
            <ActivityIndicator size="large" color="#00FF88" />
          ) : (
            <Ico name={phase === 'connect' ? 'wallet' : 'swords'} size={44} color="#00FF88" />
          )}
        </Animated.View>

        <Text style={styles.title}>
          {phase === 'connect'
            ? 'Connect Wallet'
            : phase === 'searching'
              ? 'Finding Match'
              : phase === 'signing'
                ? 'Confirm Entry Stake'
                : phase === 'error'
                  ? 'Connection Issue'
                  : 'Match Ready'}
        </Text>

        <Text style={styles.status}>{statusMsg}</Text>

        {phase === 'searching' && (
          <View style={styles.countdownPill}>
            <Text style={styles.countdownTxt}>
              Solo wager fallback in {countdown}s
            </Text>
          </View>
        )}

        {errorMsg && (
          <View style={styles.errorBox}>
            <Text style={styles.errorTxt}>{errorMsg}</Text>
          </View>
        )}

        <View style={styles.infoCard}>
          <Text style={styles.infoRow}>Your stake</Text>
          <Text style={styles.infoValue}>{formatSol(stakeLamports)}</Text>
          <Text style={styles.infoRow}>Total pot</Text>
          <Text style={styles.infoValue}>{formatSol(stakeLamports * 2)}</Text>
          <Text style={styles.infoRow}>Chart feed</Text>
          <Text style={styles.infoValue}>
            {isFractalMatch ? 'Scanned Fracs · CoinGecko' : 'Live CoinGecko OHLC'}
          </Text>
          {matchResult && (
            <>
              <Text style={styles.infoRow}>Opponent</Text>
              <Text style={styles.infoValue}>
                {matchResult.opponentMode === 'bot' ? 'Solo Wager Bot' : 'Live P2P Player'}
              </Text>
            </>
          )}
        </View>

        {phase === 'connect' && (
          <Pressable style={styles.primaryBtn} onPress={handleConnectWallet}>
            <Text style={styles.primaryBtnTxt}>Connect Solana Wallet</Text>
          </Pressable>
        )}

        {phase === 'matched' && matchResult && (
          <Pressable
            style={[styles.primaryBtn, signingBusy && { opacity: 0.6 }]}
            onPress={() => signAndEnterMatch(matchResult)}
            disabled={signingBusy}
          >
            <Text style={styles.primaryBtnTxt}>
              {signingBusy ? 'Confirming…' : `Sign ${formatSol(stakeLamports)} & Start`}
            </Text>
          </Pressable>
        )}

        {phase === 'error' && (
          <Pressable
            style={styles.primaryBtn}
            onPress={() => router.replace({ pathname: '/queue', params: { pot: String(stakeLamports), source } })}
          >
            <Text style={styles.primaryBtnTxt}>Retry</Text>
          </Pressable>
        )}

        <Pressable style={styles.cancelBtn} onPress={handleCancel} disabled={signingBusy}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0A' },
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 },
  orb: {
    width: 110, height: 110, borderRadius: 55,
    backgroundColor: '#00FF8818', borderWidth: 2, borderColor: '#00FF8840',
    alignItems: 'center', justifyContent: 'center', marginBottom: 4,
  },
  title: { fontSize: 26, fontWeight: '800', color: '#fff', textAlign: 'center' },
  status: { color: '#ffffff80', fontSize: 14, textAlign: 'center', paddingHorizontal: 12 },
  countdownPill: {
    backgroundColor: '#00FF8818',
    borderWidth: 1,
    borderColor: '#00FF8840',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  countdownTxt: { color: '#00FF88', fontWeight: '700', fontSize: 13 },
  errorBox: {
    backgroundColor: '#FF444418',
    borderWidth: 1,
    borderColor: '#FF444445',
    borderRadius: 12,
    padding: 12,
    width: '100%',
  },
  errorTxt: { color: '#ff8a80', fontSize: 13, textAlign: 'center', lineHeight: 18 },
  infoCard: {
    backgroundColor: '#ffffff08', borderRadius: 14, padding: 16, width: '100%', gap: 6,
    borderWidth: 1, borderColor: '#ffffff10', flexDirection: 'row', flexWrap: 'wrap',
    justifyContent: 'space-between', marginTop: 4,
  },
  infoRow: { color: '#ffffff60', fontSize: 13, width: '44%' },
  infoValue: { color: '#fff', fontWeight: '700', fontSize: 13, width: '56%', textAlign: 'right' },
  primaryBtn: {
    width: '100%', height: 52, borderRadius: 26,
    backgroundColor: '#00FF88', alignItems: 'center', justifyContent: 'center',
    marginTop: 4,
  },
  primaryBtnTxt: { color: '#000', fontWeight: '800', fontSize: 16 },
  cancelBtn: { marginTop: 4, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: '#ffffff20', paddingHorizontal: 32 },
  cancelText: { color: '#ffffff80', fontSize: 15 },
})
