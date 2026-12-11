import React, { useState } from 'react'
import { View, Text, Pressable, StyleSheet, ScrollView } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { useGameStore } from '../../stores/useGameStore'
import ChartClip from '../../components/ChartClip'
import { Ico } from '../../components/Icon'

export default function ResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { myScore, opponentScore, results, potLamports, resetGame } = useGameStore()
  const [expanded, setExpanded] = useState<number | null>(null)

  const iWon = myScore > opponentScore
  const isTie = myScore === opponentScore
  const pot = potLamports / 1_000_000
  const prize = iWon ? pot * 2 : 0

  function handlePlayAgain() {
    resetGame()
    router.replace('/')
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.resultHeader}>
          <View style={styles.resultIconCircle}>
            <Ico
              name={isTie ? 'handshake' : iWon ? 'trophy' : 'skull'}
              size={48}
              color={isTie ? '#FFB800' : iWon ? '#00FF88' : '#FF4444'}
            />
          </View>
          <Text style={styles.resultTitle}>
            {isTie ? 'Tie Game' : iWon ? 'You Win!' : 'You Lose'}
          </Text>
          {!isTie && (
            <Text style={[styles.prizeText, iWon ? styles.prizeWon : styles.prizeLost]}>
              {iWon ? `+$${prize.toFixed(2)}` : `-$${pot.toFixed(2)}`}
            </Text>
          )}
        </View>

        <View style={styles.scoreCard}>
          <View style={styles.scoreCol}>
            <Text style={[styles.scoreNum, iWon && styles.scoreNumWin]}>{myScore}</Text>
            <Text style={styles.scoreWho}>You</Text>
          </View>
          <Text style={styles.scoreDash}>—</Text>
          <View style={styles.scoreCol}>
            <Text style={[styles.scoreNum, !iWon && !isTie && styles.scoreNumWin]}>{opponentScore}</Text>
            <Text style={styles.scoreWho}>Opponent</Text>
          </View>
        </View>

        <Text style={styles.recapTitle}>Round Recap</Text>
        {results.map((r, i) => (
          <Pressable
            key={i}
            style={[styles.roundCard, r.correct ? styles.roundCorrect : styles.roundWrong]}
            onPress={() => setExpanded(expanded === i ? null : i)}
          >
            <View style={styles.roundHeader}>
              <Text style={styles.roundNum}>Round {r.round + 1}</Text>
              <View style={styles.roundGuesses}>
                <Text style={styles.roundGuessLabel}>You: {r.myGuess?.toUpperCase() ?? '—'}</Text>
                {r.opponentGuess && <Text style={styles.roundGuessLabel}>Them: {r.opponentGuess.toUpperCase()}</Text>}
              </View>
              <Ico name={r.correct ? 'check' : 'xMark'} size={22} color={r.correct ? '#00FF88' : '#FF4444'} />
            </View>

            {expanded === i && (
              <View style={styles.chartReveal}>
                <ChartClip
                  candles={r.clip.candles}
                  revealCandle={r.clip.revealCandle}
                  revealed
                  answer={r.clip.answer}
                  coinSymbol={r.clip.coinSymbol}
                  timeframe={r.clip.timeframe}
                  width={300}
                  height={160}
                />
              </View>
            )}
          </Pressable>
        ))}

        <Pressable style={styles.playAgainBtn} onPress={handlePlayAgain}>
          <Text style={styles.playAgainText}>Play Again</Text>
        </Pressable>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0A' },
  scroll: { padding: 24, gap: 16, paddingBottom: 48 },
  resultHeader: { alignItems: 'center', paddingVertical: 24, gap: 8 },
  resultIconCircle: { width: 96, height: 96, borderRadius: 48, backgroundColor: '#ffffff0A', alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  resultTitle: { fontSize: 36, fontWeight: '900', color: '#fff' },
  prizeText: { fontSize: 28, fontWeight: '900' },
  prizeWon: { color: '#00FF88' },
  prizeLost: { color: '#FF4444' },
  scoreCard: { flexDirection: 'row', backgroundColor: '#ffffff08', borderRadius: 16, padding: 20, alignItems: 'center', justifyContent: 'center', gap: 20, borderWidth: 1, borderColor: '#ffffff10' },
  scoreCol: { alignItems: 'center', flex: 1 },
  scoreNum: { fontSize: 48, fontWeight: '900', color: '#ffffff60' },
  scoreNumWin: { color: '#00FF88' },
  scoreWho: { color: '#ffffff50', fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  scoreDash: { color: '#ffffff30', fontSize: 24 },
  recapTitle: { color: '#ffffff60', fontSize: 12, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase' },
  roundCard: { borderRadius: 14, padding: 14, borderWidth: 1, gap: 8 },
  roundCorrect: { backgroundColor: '#00FF8808', borderColor: '#00FF8830' },
  roundWrong: { backgroundColor: '#FF444408', borderColor: '#FF444430' },
  roundHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roundNum: { color: '#fff', fontWeight: '700', fontSize: 14, flex: 1 },
  roundGuesses: { flex: 2, gap: 2 },
  roundGuessLabel: { color: '#ffffff80', fontSize: 11 },
  chartReveal: { alignItems: 'center', marginTop: 8 },
  playAgainBtn: { backgroundColor: '#00FF88', borderRadius: 16, paddingVertical: 18, alignItems: 'center', marginTop: 8 },
  playAgainText: { color: '#000', fontWeight: '900', fontSize: 18 },
})
