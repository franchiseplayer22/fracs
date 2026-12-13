import React, { useEffect, useState, useRef, useCallback } from 'react'
import { View, Text, Pressable, StyleSheet, Share, ActivityIndicator } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { supabase } from '../../lib/supabase'
import {
  activateSoloFallback,
  joinPrivateGame,
  parseGameClips,
  subscribeToGame,
  type MatchResult,
} from '../../lib/matchmaking'
import {
  classifySolanaError,
  formatSol,
  submitMatchEntryTx,
} from '../../lib/solana'
import { useGameStore } from '../../stores/useGameStore'
import type { DbGame } from '../../lib/supabase'
import { Ico } from '../../components/Icon'

const FALLBACK_SECS = 5

export default function LobbyScreen() {
  const { code, isPlayer1, pot } = useLocalSearchParams<{
    code: string
    isPlayer1?: string
    pot?: string
  }>()

  const { account, connect, client, getTransactionSigner } = useMobileWallet()
  const storePot  = useGameStore((s) => s.potLamports)
  const startGame = useGameStore((s) => s.startGame)
  const resetGame = useGameStore((s) => s.resetGame)

  const p1 = isPlayer1 === '1'
  const stakeLamports = pot && Number(pot) > 0 ? Number(pot) : storePot

  const [waiting, setWaiting]           = useState(true)
  const [countdown, setCountdown]       = useState(FALLBACK_SECS)
  const [matchReady, setMatchReady]     = useState<MatchResult | null>(null)
  const [signingBusy, setSigningBusy]   = useState(false)
  const [errorMsg, setErrorMsg]         = useState<string | null>(null)

  const unsubRef       = useRef<(() => void) | null>(null)
  const resolvedRef    = useRef(false)
  const signingBusyRef = useRef(false)
  const mountedRef     = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const signAndEnter = useCallback(async (match: MatchResult) => {
    if (signingBusyRef.current) return
    let playerAddr = account?.address
    if (!playerAddr) {
      try {
        const connected = await connect()
        playerAddr = connected.address
      } catch (err) {
        const info = classifySolanaError(err)
        if (info.kind !== 'CANCELED') setErrorMsg(info.message)
        return
      }
    }

    signingBusyRef.current = true
    setSigningBusy(true)
    setErrorMsg(null)
    try {
      const tx = await submitMatchEntryTx({
        playerAddress: playerAddr,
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
      setErrorMsg(classifySolanaError(err).message)
    } finally {
      signingBusyRef.current = false
      if (mountedRef.current) setSigningBusy(false)
    }
  }, [account?.address, client, connect, getTransactionSigner, stakeLamports, startGame])

  const signAndEnterRef = useRef(signAndEnter)
  useEffect(() => {
    signAndEnterRef.current = signAndEnter
  }, [signAndEnter])

  // Subscribe to P2P opponent joining + 5-second solo fallback for host
  useEffect(() => {
    if (!code) return

    const unsub = subscribeToGame(code, (game) => {
      if (resolvedRef.current) return
      if (game.state === 'active' && game.player2 && game.player2 !== 'FRACS_BOT') {
        resolvedRef.current = true
        setWaiting(false)
        unsub()
        const match: MatchResult = {
          gameId: code,
          isPlayer1: p1,
          opponentMode: 'p2p',
          game,
          clips: parseGameClips(game.clips),
        }
        setMatchReady(match)
        signAndEnterRef.current(match)
      }
    })
    unsubRef.current = unsub

    if (!p1) {
      return () => unsub()
    }

    let rem = FALLBACK_SECS
    const iv = setInterval(() => {
      rem -= 1
      if (mountedRef.current && !resolvedRef.current) setCountdown(Math.max(0, rem))
      if (rem <= 0) clearInterval(iv)
    }, 1000)

    const fallback = setTimeout(async () => {
      if (resolvedRef.current || !mountedRef.current || !account?.address) return
      try {
        const { data } = await supabase.from('games').select('*').eq('id', code).single()
        const existingClips = data ? parseGameClips((data as DbGame).clips) : []
        const solo = await activateSoloFallback(account.address, stakeLamports, code, existingClips)
        if (resolvedRef.current || !mountedRef.current) return
        resolvedRef.current = true
        setWaiting(false)
        unsub()
        setMatchReady(solo)
        signAndEnterRef.current(solo)
      } catch {
        if (mountedRef.current) setErrorMsg('Could not start solo fallback. Tap Retry.')
      }
    }, FALLBACK_SECS * 1000)

    return () => {
      clearInterval(iv)
      clearTimeout(fallback)
      unsub()
    }
  }, [account?.address, code, p1, stakeLamports])

  async function handleShare() {
    await Share.share({ message: `Join my fracs match (${formatSol(stakeLamports)})! fracs://lobby/${code}` }).catch(() => {})
  }

  async function handleJoinAsGuest() {
    if (!code) return
    setErrorMsg(null)
    let playerAddr = account?.address
    if (!playerAddr) {
      try {
        playerAddr = (await connect()).address
      } catch (err) {
        const info = classifySolanaError(err)
        if (info.kind !== 'CANCELED') setErrorMsg(info.message)
        return
      }
    }
    try {
      const match = await joinPrivateGame(playerAddr, code)
      resolvedRef.current = true
      setWaiting(false)
      setMatchReady(match)
      await signAndEnter(match)
    } catch (e) {
      setErrorMsg((e as Error).message)
    }
  }

  function handleCancel() {
    resolvedRef.current = true
    unsubRef.current?.()
    if (p1 && code) {
      supabase.from('games').delete().eq('id', code).eq('state', 'waiting').then(() => {})
    }
    resetGame()
    router.replace('/')
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.title}>Game Lobby</Text>
        <Text style={styles.code}>{code}</Text>
        <Text style={styles.hint}>
          {waiting
            ? (p1 ? `Share code or auto-match solo bot in ${countdown}s` : `Stake: ${formatSol(stakeLamports)}`)
            : 'Opponent locked in'}
        </Text>

        <View style={styles.players}>
          <View style={[styles.playerSlot, styles.filled]}>
            <Ico name="user" size={32} color="#00FF88" />
            <Text style={styles.playerLabel}>You</Text>
          </View>
          <Text style={styles.vs}>vs</Text>
          <View style={[styles.playerSlot, waiting ? styles.empty : styles.filled]}>
            {waiting
              ? <Ico name="hourglass" size={32} color="#ffffff40" />
              : <Ico name="user" size={32} color="#fff" />}
            <Text style={styles.playerLabel}>
              {waiting ? 'Waiting…' : (matchReady?.opponentMode === 'bot' ? 'Solo Bot' : 'Joined!')}
            </Text>
          </View>
        </View>

        {errorMsg && (
          <View style={styles.errorBox}>
            <Text style={styles.errorTxt}>{errorMsg}</Text>
          </View>
        )}

        {signingBusy && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <ActivityIndicator color="#00FF88" />
            <Text style={styles.hint}>Confirming {formatSol(stakeLamports)} stake on Solana…</Text>
          </View>
        )}

        {p1 && waiting && (
          <Pressable style={styles.shareBtn} onPress={handleShare}>
            <Ico name="link" size={18} color="#fff" />
            <Text style={styles.shareBtnText}>Share Invite Link</Text>
          </Pressable>
        )}

        {!p1 && !matchReady && (
          <Pressable style={styles.joinBtn} onPress={handleJoinAsGuest} disabled={signingBusy}>
            <Text style={styles.joinBtnText}>Join & Stake {formatSol(stakeLamports)}</Text>
          </Pressable>
        )}

        {matchReady && !signingBusy && (
          <Pressable style={styles.joinBtn} onPress={() => signAndEnter(matchReady)}>
            <Text style={styles.joinBtnText}>Sign {formatSol(stakeLamports)} & Start</Text>
          </Pressable>
        )}

        <Pressable onPress={handleCancel} style={styles.backBtn} disabled={signingBusy}>
          <Text style={styles.backText}>Cancel</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0A' },
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24 },
  title: { fontSize: 28, fontWeight: '900', color: '#fff' },
  code: { fontSize: 40, fontWeight: '900', color: '#00FF88', letterSpacing: 6 },
  hint: { color: '#ffffff70', fontSize: 13, textAlign: 'center' },
  players: { flexDirection: 'row', alignItems: 'center', gap: 20, marginTop: 6 },
  playerSlot: { width: 100, height: 100, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 2 },
  filled: { backgroundColor: '#00FF8815', borderColor: '#00FF8840' },
  empty: { backgroundColor: '#ffffff08', borderColor: '#ffffff20' },
  playerLabel: { color: '#ffffff80', fontSize: 12, fontWeight: '600' },
  vs: { color: '#ffffff40', fontSize: 20, fontWeight: '900' },
  errorBox: {
    backgroundColor: '#FF444418', borderWidth: 1, borderColor: '#FF444445',
    borderRadius: 12, padding: 12, width: '100%',
  },
  errorTxt: { color: '#ff8a80', fontSize: 13, textAlign: 'center' },
  shareBtn: { backgroundColor: '#ffffff10', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 28, borderWidth: 1, borderColor: '#ffffff20', flexDirection: 'row', alignItems: 'center', gap: 8 },
  shareBtnText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  joinBtn: { backgroundColor: '#00FF88', borderRadius: 26, paddingVertical: 15, paddingHorizontal: 32, width: '100%', alignItems: 'center' },
  joinBtnText: { color: '#000', fontSize: 16, fontWeight: '900' },
  backBtn: { marginTop: 4, padding: 12 },
  backText: { color: '#ffffff50', fontSize: 14 },
})
