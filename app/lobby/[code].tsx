import React, { useEffect, useState, useRef } from 'react'
import { View, Text, Pressable, StyleSheet, Share, Alert } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { supabase } from '../../lib/supabase'
import { joinPrivateGame, subscribeToGame } from '../../lib/matchmaking'
import { useGameStore } from '../../stores/useGameStore'
import type { DbGame } from '../../lib/supabase'
import type { ChartClip } from '../../lib/coingecko'
import { Ico } from '../../components/Icon'

export default function LobbyScreen() {
  const { code, wallet, isPlayer1 } = useLocalSearchParams<{ code: string; wallet: string; isPlayer1: string }>()
  const [waiting, setWaiting] = useState(true)
  const startGame = useGameStore((s) => s.startGame)
  const loadClips = useGameStore((s) => s.loadClips)
  const unsubRef = useRef<(() => void) | null>(null)
  const p1 = isPlayer1 === '1'

  useEffect(() => {
    if (!code) return
    const unsub = subscribeToGame(code, async (game) => {
      if (game.state === 'active' && game.player2) {
        const clips: ChartClip[] = JSON.parse(game.clips || '[]')
        startGame(code, p1, game)
        loadClips(clips)
        setWaiting(false)
        unsub()
        router.replace({ pathname: '/game/[id]', params: { id: code } })
      }
    })
    unsubRef.current = unsub
    return () => unsub()
  }, [code])

  async function handleShare() {
    await Share.share({ message: `Join my fracs game! fracs://join/${code}` })
  }

  async function handleJoinAsGuest() {
    if (!wallet || !code) return
    try {
      await joinPrivateGame(wallet, code)
      const { data } = await supabase.from('games').select('*').eq('id', code).single()
      if (!data) return
      const game = data as DbGame
      const clips: ChartClip[] = JSON.parse(game.clips || '[]')
      startGame(code, false, game)
      loadClips(clips)
      router.replace({ pathname: '/game/[id]', params: { id: code } })
    } catch (e) {
      Alert.alert('Error', (e as Error).message)
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        <Text style={styles.title}>Game Lobby</Text>
        <Text style={styles.code}>{code}</Text>
        <Text style={styles.hint}>Share this code with your opponent</Text>

        <View style={styles.players}>
          <View style={[styles.playerSlot, styles.filled]}>
            <Ico name="user" size={32} color="#00FF88" />
            <Text style={styles.playerLabel}>You</Text>
          </View>
          <Text style={styles.vs}>vs</Text>
          <View style={[styles.playerSlot, waiting && styles.empty]}>
            {waiting
              ? <Ico name="hourglass" size={32} color="#ffffff40" />
              : <Ico name="user" size={32} color="#fff" />
            }
            <Text style={styles.playerLabel}>{waiting ? 'Waiting…' : 'Joined!'}</Text>
          </View>
        </View>

        <Pressable style={styles.shareBtn} onPress={handleShare}>
          <Ico name="link" size={18} color="#fff" />
          <Text style={styles.shareBtnText}>Share Link</Text>
        </Pressable>

        {!p1 && (
          <Pressable style={styles.joinBtn} onPress={handleJoinAsGuest}>
            <Text style={styles.joinBtnText}>Join Game</Text>
          </Pressable>
        )}

        <Pressable onPress={() => router.back()} style={styles.backBtn}>
          <Text style={styles.backText}>Cancel</Text>
        </Pressable>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0A' },
  container: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 20, padding: 24 },
  title: { fontSize: 28, fontWeight: '900', color: '#fff' },
  code: { fontSize: 42, fontWeight: '900', color: '#00FF88', letterSpacing: 6 },
  hint: { color: '#ffffff60', fontSize: 13 },
  players: { flexDirection: 'row', alignItems: 'center', gap: 20, marginTop: 8 },
  playerSlot: { width: 100, height: 100, borderRadius: 20, alignItems: 'center', justifyContent: 'center', gap: 6, borderWidth: 2 },
  filled: { backgroundColor: '#00FF8815', borderColor: '#00FF8840' },
  empty: { backgroundColor: '#ffffff08', borderColor: '#ffffff20' },
  playerLabel: { color: '#ffffff80', fontSize: 12, fontWeight: '600' },
  vs: { color: '#ffffff40', fontSize: 20, fontWeight: '900' },
  shareBtn: { backgroundColor: '#ffffff10', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 32, borderWidth: 1, borderColor: '#ffffff20', marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 8 },
  shareBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  joinBtn: { backgroundColor: '#00FF88', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 32 },
  joinBtnText: { color: '#000', fontSize: 16, fontWeight: '900' },
  backBtn: { marginTop: 8, padding: 12 },
  backText: { color: '#ffffff50', fontSize: 14 },
})
