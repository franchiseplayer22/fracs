import React, { useEffect } from 'react'
import { Stack } from 'expo-router'
import { StatusBar } from 'expo-status-bar'
import { useFonts, Geist_400Regular, Geist_500Medium, Geist_600SemiBold } from '@expo-google-fonts/geist'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MobileWalletProvider, useMobileWallet } from '@wallet-ui/react-native-kit'
import { APP_IDENTITY, SOLANA_CLUSTER } from '../lib/solana'
import { useGameStore } from '../stores/useGameStore'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      retry: 1,
    },
  },
})

function WalletStoreSync() {
  const { account } = useMobileWallet()
  const setWallet = useGameStore((s) => s.setWallet)
  const resetGame = useGameStore((s) => s.resetGame)

  // Clear any stale local/test state on cold launch
  useEffect(() => {
    resetGame()
  }, [resetGame])

  // Keep Zustand walletAddress synced with MWA authorization state
  useEffect(() => {
    setWallet(account?.address ?? null)
  }, [account?.address, setWallet])

  return null
}

export default function RootLayout() {
  useFonts({ Geist_400Regular, Geist_500Medium, Geist_600SemiBold })

  return (
    <QueryClientProvider client={queryClient}>
      <MobileWalletProvider cluster={SOLANA_CLUSTER} identity={APP_IDENTITY}>
        <WalletStoreSync />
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
      </MobileWalletProvider>
    </QueryClientProvider>
  )
}
