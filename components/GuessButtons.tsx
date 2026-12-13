import React, { useRef } from 'react'
import { View, Text, Pressable, StyleSheet, Animated } from 'react-native'

const BLUE  = '#3d7bf5'
const WHITE = '#f2f2f2'

interface Props {
  onGuess: (g: 'up' | 'down') => void
  disabled?: boolean
  selected?: 'up' | 'down' | null
}

export default function GuessButtons({ onGuess, disabled = false, selected = null }: Props) {
  const upScale = useRef(new Animated.Value(1)).current
  const dnScale = useRef(new Animated.Value(1)).current

  const bump = (anim: Animated.Value) =>
    Animated.sequence([
      Animated.spring(anim, { toValue: 0.93, useNativeDriver: true, tension: 300, friction: 10 }),
      Animated.spring(anim, { toValue: 1,    useNativeDriver: true, tension: 300, friction: 10 }),
    ]).start()

  const press = (g: 'up' | 'down') => {
    if (disabled || selected) return
    bump(g === 'up' ? upScale : dnScale)
    onGuess(g)
  }

  const dimUnselected = !!selected

  return (
    <View style={s.row}>
      <Animated.View style={[s.btnWrap, {
        transform: [{ scale: dnScale }],
        opacity: (dimUnselected && selected !== 'down') ? 0.2 : 1,
      }]}>
        <Pressable onPress={() => press('down')} style={[s.btn, s.btnDown, selected === 'down' && s.sel]}>
          <Text style={s.btnTxt}>Down</Text>
        </Pressable>
      </Animated.View>

      <Animated.View style={[s.btnWrap, {
        transform: [{ scale: upScale }],
        opacity: (dimUnselected && selected !== 'up') ? 0.2 : 1,
      }]}>
        <Pressable onPress={() => press('up')} style={[s.btn, s.btnUp, selected === 'up' && s.sel]}>
          <Text style={s.btnTxtDark}>Up</Text>
        </Pressable>
      </Animated.View>
    </View>
  )
}

const s = StyleSheet.create({
  row:    { flexDirection: 'row', gap: 10 },
  btnWrap: { flex: 1 },
  btn: {
    alignItems: 'center', justifyContent: 'center',
    height: 56, borderRadius: 28,
    borderWidth: 1.5, borderColor: 'transparent',
  },
  btnDown: { backgroundColor: BLUE },
  btnUp:   { backgroundColor: WHITE },
  sel:     { borderColor: 'rgba(255,255,255,0.6)' },
  btnTxt:  { fontSize: 17, fontWeight: '700', color: '#fff' },
  btnTxtDark: { fontSize: 17, fontWeight: '700', color: '#000' },
})
