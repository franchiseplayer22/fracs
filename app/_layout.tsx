import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useFonts, Geist_400Regular, Geist_500Medium, Geist_600SemiBold } from '@expo-google-fonts/geist'

export default function RootLayout() {
  useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold })

  return (
    <>
      <StatusBar style="light" />
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: '#0A0A0A' },
          headerTintColor: '#fff',
          headerTitleStyle: { fontWeight: '800' },
          contentStyle: { backgroundColor: '#0A0A0A' },
          headerBackTitle: '',
        }}
      >
        <Stack.Screen name="index" options={{ title: 'fracs', headerShown: false }} />
        <Stack.Screen name="queue" options={{ title: 'Finding Match', headerShown: false }} />
        <Stack.Screen name="lobby/[code]" options={{ title: 'Lobby', headerShown: false }} />
        <Stack.Screen name="game/[id]" options={{ title: 'Game', headerShown: false }} />
        <Stack.Screen name="result/[id]" options={{ title: 'Result', headerShown: false }} />
        <Stack.Screen name="scan" options={{ title: 'Scan Chart', headerShown: false }} />
      </Stack>
    </>
  )
}
