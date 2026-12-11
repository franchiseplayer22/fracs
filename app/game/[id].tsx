import React, { useEffect, useRef, useState, useCallback } from 'react'
import { View, Text, StyleSheet, Animated } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { Ico } from '../../components/Icon'
import { router, useLocalSearchParams } from 'expo-router'
import { useGameStore } from '../../stores/useGameStore'
import ChartClip from '../../components/ChartClip'
import GuessButtons from '../../components/GuessButtons'
import { supabase } from '../../lib/supabase'

const ROUNDS = 5
const ROUND_DURATION = 10 // seconds
const REVEAL_PAUSE = 2500 // ms after guessing before next round

export default function GameScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const {
    clips, currentRound, myScore, opponentScore, hasGuessed,
    submitGuess, applyMove, nextRound, results, gameId, isPlayer1, walletAddress,
  } = useGameStore()

  const [showReveal, setShowReveal] = useState(false)
  const [myGuessThisRound, setMyGuessThisRound] = useState<'up' | 'down' | null>(null)
  const [opponentGuessThisRound, setOpponentGuessThisRound] = useState<'up' | 'down' | null>(null)
  const roundStartRef = useRef(Date.now())
  const revealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scoreAnim = useRef(new Animated.Value(1)).current

  const clip = clips[currentRound]
  const isLastRound = currentRound >= ROUNDS - 1

  useEffect(() => {
    setShowReveal(false)
    setMyGuessThisRound(null)
    setOpponentGuessThisRound(null)
    roundStartRef.current = Date.now()
  }, [currentRound])

  // Subscribe to opponent moves
  useEffect(() => {
    if (!id) return
    const channel = supabase
      .channel(`moves:${id}`)
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'game_moves',
        filter: `game_id=eq.${id}`,
      }, (payload) => {
        const move = payload.new as { player: string; round: number; guess: 'up' | 'down'; correct: boolean }
        if (move.player !== walletAddress && move.round === currentRound) {
          setOpponentGuessThisRound(move.guess)
          applyMove(move.player, move.round, move.guess, move.correct)
        }
      })
      .subscribe()

    return () => { channel.unsubscribe() }
  }, [id, currentRound, walletAddress])

  const handleGuess = useCallback(async (guess: 'up' | 'down') => {
    if (!clip || hasGuessed) return
    setMyGuessThisRound(guess)
    submitGuess(guess)
    const correct = guess === clip.answer

    // Write move to Supabase
    if (id && walletAddress) {
      await supabase.from('game_moves').insert({
        game_id: id,
        player: walletAddress,
        round: currentRound,
        guess,
        correct,
      })

      // Update player's score in games table
      const scoreField = isPlayer1 ? 'p1_score' : 'p2_score'
      const newScore = myScore + (correct ? 1 : 0)
      await supabase.from('games').update({ [scoreField]: newScore }).eq('id', id)
    }

    // Animate score bump
    if (correct) {
      Animated.sequence([
        Animated.timing(scoreAnim, { toValue: 1.3, duration: 150, useNativeDriver: true }),
        Animated.timing(scoreAnim, { toValue: 1, duration: 150, useNativeDriver: true }),
      ]).start()
    }

    // Show reveal after short pause
    setTimeout(() => {
      setShowReveal(true)
      revealTimerRef.current = setTimeout(() => {
        if (currentRound >= ROUNDS - 1) {
          // End game
          finishGame()
        } else {
          nextRound()
        }
      }, REVEAL_PAUSE)
    }, 400)
  }, [clip, hasGuessed, currentRound, id, walletAddress, myScore, isPlayer1])

  const handleTimeout = useCallback(() => {
    if (!hasGuessed) {
      handleGuess('up') // default to up on timeout (or could skip)
    }
  }, [hasGuessed, handleGuess])

  async function finishGame() {
    if (!id) return
    router.replace({ pathname: '/result/[id]', params: { id } })
  }

  if (!clip) {
    return (
      <SafeAreaView style={styles.safe}>
        <View style={styles.loading}>
          <Text style={styles.loadingText}>Loading charts…</Text>
        </View>
      </SafeAreaView>
    )
  }

  const myResult = results[currentRound]
  const isCorrect = myResult?.correct

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.container}>
        {/* Score bar */}
        <View style={styles.scoreBar}>
          <View style={styles.scoreBlock}>
            <Animated.Text style={[styles.scoreBig, { transform: [{ scale: scoreAnim }] }]}>
              {myScore}
            </Animated.Text>
            <Text style={styles.scoreLabel}>You</Text>
          </View>

          <View style={styles.roundPips}>
            {Array.from({ length: ROUNDS }).map((_, i) => (
              <View
                key={i}
                style={[
                  styles.pip,
                  i < currentRound && styles.pipDone,
                  i === currentRound && styles.pipActive,
                ]}
              />
            ))}
          </View>

          <View style={styles.scoreBlock}>
            <Text style={styles.scoreBig}>{opponentScore}</Text>
            <Text style={styles.scoreLabel}>Them</Text>
          </View>
        </View>

        {/* Round label */}
        <Text style={styles.roundLabel}>Round {currentRound + 1} of {ROUNDS}</Text>

        {/* Chart */}
        <View style={styles.chartWrap}>
          <ChartClip
            candles={clip.candles}
            revealCandle={clip.revealCandle}
            revealed={showReveal}
            answer={showReveal ? clip.answer : undefined}
            coinSymbol={clip.coinSymbol}
            timeframe={clip.timeframe}
            width={340}
            height={200}
          />
        </View>

        {/* Reveal feedback */}
        {showReveal && myGuessThisRound && (
          <View style={[styles.feedback, isCorrect ? styles.feedbackCorrect : styles.feedbackWrong]}>
            <Ico name={isCorrect ? 'check' : 'xMark'} size={28} color={isCorrect ? '#00FF88' : '#FF4444'} />
            <Text style={styles.feedbackText}>
              {isCorrect ? 'Correct!' : 'Wrong!'} Chart went {clip.answer.toUpperCase()}
            </Text>
            {opponentGuessThisRound && (
              <Text style={styles.feedbackSub}>Opponent guessed {opponentGuessThisRound.toUpperCase()}</Text>
            )}
          </View>
        )}

        {/* Guess buttons */}
        {!showReveal && (
          <GuessButtons
            onGuess={handleGuess}
            disabled={hasGuessed}
            selected={myGuessThisRound}
            timeLimit={ROUND_DURATION}
            onTimeout={handleTimeout}
          />
        )}
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0A0A0A' },
  container: { flex: 1, padding: 20, gap: 16 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  loadingText: { color: '#ffffff60', fontSize: 16 },
  scoreBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 8,
    paddingTop: 8,
  },
  scoreBlock: { alignItems: 'center', width: 60 },
  scoreBig: { fontSize: 36, fontWeight: '900', color: '#fff' },
  scoreLabel: { color: '#ffffff50', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  roundPips: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  pip: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#ffffff20' },
  pipDone: { backgroundColor: '#00FF88' },
  pipActive: { backgroundColor: '#fff', width: 10, height: 10, borderRadius: 5 },
  roundLabel: { textAlign: 'center', color: '#ffffff60', fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  chartWrap: { alignItems: 'center' },
  feedback: {
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
  },
  feedbackCorrect: { backgroundColor: '#00FF8815', borderColor: '#00FF8830' },
  feedbackWrong: { backgroundColor: '#FF444415', borderColor: '#FF444430' },
  feedbackIcon: { fontSize: 28 },
  feedbackText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  feedbackSub: { color: '#ffffff60', fontSize: 12 },
})
