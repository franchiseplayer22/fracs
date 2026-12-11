import React, { useEffect, useRef, useState } from 'react'
import { View, Text, Pressable, StyleSheet, Animated } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { joinQueue } from '../lib/matchmaking'
import { useGameStore } from '../stores/useGameStore'
import { supabase } from '../lib/supabase'
import type { DbGame } from '../lib/supabase'
import type { ChartClip } from '../lib/coingecko'
import { Ico } from '../components/Icon'

const SEARCHING_LINES = [
  'Scanning the blockchain…',
  'Searching for a worthy opponent…',
  'Shuffling the charts…',
  'Warming up the candles…',
  'Almost there…',
]

export default function QueueScreen() {
  const { pot, wallet } = useLocalSearchParams<{ pot: string; wallet: string }>()
  const [status, setStatus] = useState(SEARCHING_LINES[0])
  const [elapsed, setElapsed] = useState(0)
  const cancelRef = useRef<(() => void) | null>(null)
  const pulseAnim = useRef(new Animated.Value(1)).current
  const startGame = useGameStore((s) => s.startGame)
  const loadClips = useGameStore((s) => s.loadClips)

  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.08, duration: 800, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 800, useNativeDriver: true }),
      ]),
    ).start()
  }, [])

  useEffect(() => {
    const iv = setInterval(() => {
      setElapsed((e) => e + 1)
      setStatus(SEARCHING_LINES[Math.floor(Math.random() * SEARCHING_LINES.length)])
    }, 3000)
    return () => clearInterval(iv)
  }, [])

  useEffect(() => {
    if (!wallet || !pot) return
    const cancel = joinQueue(
      wallet,
      Number(pot),
      async ({ gameId, isPlayer1 }) => {
        const { data } = await supabase.from('games').select('*').eq('id', gameId).single()
        if (!data) return
        const game = data as DbGame
        const clips: ChartClip[] = JSON.parse(game.clips || '[]')
        startGame(gameId, isPlayer1, game)
        loadClips(clips)
        router.replace({ pathname: '/game/[id]', params: { id: gameId } })
      },
      (err) => console.error(err),
    )
    cancel.then((fn) => { cancelRef.current = fn })
    return () => { cancelRef.current?.() }
  }, [wallet, pot])

  function handleCancel() {
    cancelRef.current?.()
    router.back()
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Animated.View style={[styles.orb, { transform: [{ scale: pulseAnim }] }]}>
          <Ico name="swords" size={48} color="#00FF88" />
        </Animated.View>

        <Text style={styles.title}>Finding Match</Text>
        <Text style={styles.status}>{status}</Text>
        <Text style={styles.elapsed}>{elapsed}s</Text>

        <View style={styles.infoCard}>
          <Text style={styles.infoRow}>Pot size</Text>
          <Text style={styles.infoValue}>${(Number(pot) / 1_000_000).toFixed(2)} × 2</Text>
          <Text style={styles.infoRow}>Rounds</Text>
          <Text style={styles.infoValue}>5</Text>
        </View>

        <Pressable style={styles.cancelBtn} onPress={handleCancel}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0A' },
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  orb: {
    width: 120, height: 120, borderRadius: 60,
    backgroundColor: '#00FF8818', borderWidth: 2, borderColor: '#00FF8840',
    alignItems: 'center', justifyContent: 'center', marginBottom: 8,
  },
  title: { fontSize: 28, fontWeight: '900', color: '#fff' },
  status: { color: '#ffffff60', fontSize: 14, textAlign: 'center' },
  elapsed: { color: '#00FF88', fontWeight: '700', fontSize: 20 },
  infoCard: {
    backgroundColor: '#ffffff08', borderRadius: 14, padding: 16, width: '100%', gap: 4,
    borderWidth: 1, borderColor: '#ffffff10', flexDirection: 'row', flexWrap: 'wrap',
    justifyContent: 'space-between', marginTop: 8,
  },
  infoRow: { color: '#ffffff60', fontSize: 13, width: '50%' },
  infoValue: { color: '#fff', fontWeight: '700', fontSize: 13, width: '50%', textAlign: 'right' },
  cancelBtn: { marginTop: 20, padding: 14, borderRadius: 12, borderWidth: 1, borderColor: '#ffffff20', paddingHorizontal: 32 },
  cancelText: { color: '#ffffff80', fontSize: 15 },
})
