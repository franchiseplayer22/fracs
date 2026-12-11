import React, { useEffect, useRef, useState } from 'react'
import { View, Text, Pressable, StyleSheet, Animated } from 'react-native'
import { Ico } from './Icon'

interface Props {
  onGuess: (guess: 'up' | 'down') => void
  disabled?: boolean
  selected?: 'up' | 'down' | null
  timeLimit?: number
  onTimeout?: () => void
}

export default function GuessButtons({ onGuess, disabled, selected, timeLimit = 10, onTimeout }: Props) {
  const [timeLeft, setTimeLeft] = useState(timeLimit)
  const shakeAnim = useRef(new Animated.Value(0)).current
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    setTimeLeft(timeLimit)
    if (intervalRef.current) clearInterval(intervalRef.current)
    if (disabled) return
    intervalRef.current = setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) { clearInterval(intervalRef.current!); onTimeout?.(); return 0 }
        return t - 1
      })
    }, 1000)
    return () => { if (intervalRef.current) clearInterval(intervalRef.current) }
  }, [timeLimit, disabled])

  const progress = timeLeft / timeLimit
  const timerColor = progress > 0.5 ? '#00FF88' : progress > 0.25 ? '#FFB800' : '#FF4444'

  function handlePress(guess: 'up' | 'down') {
    if (disabled || selected) return
    Animated.sequence([
      Animated.timing(shakeAnim, { toValue: 8, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: -8, duration: 60, useNativeDriver: true }),
      Animated.timing(shakeAnim, { toValue: 0, duration: 60, useNativeDriver: true }),
    ]).start()
    onGuess(guess)
  }

  return (
    <View style={styles.container}>
      <View style={styles.timerTrack}>
        <View style={[styles.timerFill, { width: `${progress * 100}%` as `${number}%`, backgroundColor: timerColor }]} />
      </View>
      <Text style={[styles.timerText, { color: timerColor }]}>{timeLeft}s</Text>

      <Animated.View style={[styles.buttons, { transform: [{ translateX: shakeAnim }] }]}>
        <Pressable
          onPress={() => handlePress('down')}
          disabled={!!(disabled || selected)}
          style={[styles.btn, styles.downBtn, selected === 'down' && styles.selectedDown, selected === 'up' && styles.dimmed]}
        >
          <Ico name="arrowDown" size={36} color={selected === 'down' ? '#FF4444' : '#FF4444'} />
          <Text style={styles.label}>DOWN</Text>
        </Pressable>

        <Pressable
          onPress={() => handlePress('up')}
          disabled={!!(disabled || selected)}
          style={[styles.btn, styles.upBtn, selected === 'up' && styles.selectedUp, selected === 'down' && styles.dimmed]}
        >
          <Ico name="arrowUp" size={36} color={selected === 'up' ? '#00FF88' : '#00FF88'} />
          <Text style={styles.label}>UP</Text>
        </Pressable>
      </Animated.View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { gap: 12 },
  timerTrack: { height: 4, backgroundColor: '#ffffff15', borderRadius: 2, overflow: 'hidden' },
  timerFill: { height: '100%', borderRadius: 2 },
  timerText: { textAlign: 'center', fontSize: 13, fontWeight: '700' },
  buttons: { flexDirection: 'row', gap: 12 },
  btn: { flex: 1, paddingVertical: 24, borderRadius: 16, alignItems: 'center', gap: 8, borderWidth: 2, borderColor: 'transparent' },
  downBtn: { backgroundColor: '#FF444420' },
  upBtn: { backgroundColor: '#00FF8820' },
  selectedDown: { backgroundColor: '#FF444440', borderColor: '#FF4444' },
  selectedUp: { backgroundColor: '#00FF8840', borderColor: '#00FF88' },
  dimmed: { opacity: 0.3 },
  label: { fontSize: 14, fontWeight: '800', color: '#fff', letterSpacing: 1 },
})
