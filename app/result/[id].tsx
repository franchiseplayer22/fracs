import React, { useEffect, useState, useCallback } from 'react'
import {
  View, Text, Pressable, StyleSheet, ScrollView,
  Linking, ActivityIndicator, Alert,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { router, useLocalSearchParams } from 'expo-router'
import { useQueryClient } from '@tanstack/react-query'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useGameStore } from '../../stores/useGameStore'
import { markGameFinished } from '../../lib/matchmaking'
import {
  IS_MAINNET,
  classifySolanaError,
  formatSol,
  getSolscanTxUrl,
  shortenAddress,
  submitMatchSettlementTx,
} from '../../lib/solana'
import ChartClip from '../../components/ChartClip'
import { Ico } from '../../components/Icon'

export default function ResultScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { account, connect, client, getTransactionSigner } = useMobileWallet()
  const queryClient = useQueryClient()

  const {
    gameId,
    isPlayer1,
    opponentMode,
    opponentAddress,
    myScore,
    opponentScore,
    results,
    potLamports,
    entryTxSignature,
    settlementTxSignature,
    setSettlementTxSignature,
    resetGame,
  } = useGameStore()

  const [expanded, setExpanded]       = useState<number | null>(null)
  const [settling, setSettling]       = useState(false)
  const [settleError, setSettleError] = useState<string | null>(null)

  const matchId = gameId ?? id ?? 'match'
  const iWon = myScore > opponentScore
  const isTie = myScore === opponentScore
  const prizeLamports = iWon ? potLamports * 2 : 0

  // Persist finished state to Supabase (best-effort)
  useEffect(() => {
    if (!matchId || !account?.address) return
    const p1Score = isPlayer1 ? myScore : opponentScore
    const p2Score = isPlayer1 ? opponentScore : myScore
    const winner = isTie
      ? null
      : iWon
        ? account.address
        : (opponentAddress ?? 'FRACS_BOT')
    markGameFinished(matchId, p1Score, p2Score, winner)
  }, [account?.address, iWon, isPlayer1, isTie, matchId, myScore, opponentAddress, opponentScore])

  const handleSettleOnChain = useCallback(async () => {
    if (settling || settlementTxSignature) return
    setSettleError(null)

    let signerAddr = account?.address
    if (!signerAddr) {
      try {
        signerAddr = (await connect()).address
      } catch (err) {
        const info = classifySolanaError(err)
        if (info.kind !== 'CANCELED') setSettleError(info.message)
        return
      }
    }

    setSettling(true)
    try {
      const tx = await submitMatchSettlementTx({
        playerAddress: signerAddr,
        client,
        getTransactionSigner,
        gameId: matchId,
        myScore,
        opponentScore,
        stakeLamports: potLamports,
        opponentMode,
      })
      setSettlementTxSignature(tx.signature)
      queryClient.invalidateQueries({ queryKey: ['sol-balance'] })
    } catch (err) {
      const info = classifySolanaError(err)
      setSettleError(info.message)
    } finally {
      setSettling(false)
    }
  }, [
    account?.address,
    client,
    connect,
    getTransactionSigner,
    matchId,
    myScore,
    opponentMode,
    opponentScore,
    potLamports,
    queryClient,
    setSettlementTxSignature,
    settlementTxSignature,
    settling,
  ])

  async function openSolscan(signature: string) {
    const url = getSolscanTxUrl(signature)
    try {
      await Linking.openURL(url)
    } catch {
      Alert.alert('Transaction Hash', signature)
    }
  }

  function handlePlayAgain() {
    resetGame()
    queryClient.invalidateQueries({ queryKey: ['sol-balance'] })
    router.replace('/')
  }

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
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
          <Text style={[styles.prizeText, isTie ? styles.prizeTie : iWon ? styles.prizeWon : styles.prizeLost]}>
            {isTie
              ? `Stake ${formatSol(potLamports)}`
              : iWon
                ? `+${formatSol(prizeLamports)}`
                : `-${formatSol(potLamports)}`}
          </Text>
          <Text style={styles.modeMeta}>
            Match #{matchId} · {opponentMode === 'bot' ? 'Solo Wager' : 'Live P2P'} · Solana {IS_MAINNET ? 'Mainnet' : 'Devnet'}
          </Text>
        </View>

        <View style={styles.scoreCard}>
          <View style={styles.scoreCol}>
            <Text style={[styles.scoreNum, iWon && styles.scoreNumWin]}>{myScore}</Text>
            <Text style={styles.scoreWho}>You</Text>
          </View>
          <Text style={styles.scoreDash}>—</Text>
          <View style={styles.scoreCol}>
            <Text style={[styles.scoreNum, !iWon && !isTie && styles.scoreNumWin]}>{opponentScore}</Text>
            <Text style={styles.scoreWho}>{opponentMode === 'bot' ? 'Solo Bot' : 'Opponent'}</Text>
          </View>
        </View>

        {/* ── On-Chain Settlement & Solscan Verification ──────────────────── */}
        <View style={styles.txCard}>
          <Text style={styles.txCardTitle}>On-Chain Verification</Text>

          {entryTxSignature ? (
            <Pressable style={styles.txRow} onPress={() => openSolscan(entryTxSignature)}>
              <View style={{ flex: 1 }}>
                <Text style={styles.txLabel}>Entry Stake ({formatSol(potLamports)})</Text>
                <Text style={styles.txHash}>{shortenAddress(entryTxSignature, 8)}</Text>
              </View>
              <View style={styles.solscanPill}>
                <Text style={styles.solscanPillTxt}>Solscan ↗</Text>
              </View>
            </Pressable>
          ) : (
            <Text style={styles.txEmpty}>No entry transaction recorded</Text>
          )}

          <View style={styles.txDivider} />

          {settlementTxSignature ? (
            <Pressable style={styles.txRow} onPress={() => openSolscan(settlementTxSignature)}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.txLabel, { color: '#00FF88' }]}>Settlement Confirmed ✓</Text>
                <Text style={styles.txHash}>{shortenAddress(settlementTxSignature, 8)}</Text>
              </View>
              <View style={[styles.solscanPill, styles.solscanPillConfirmed]}>
                <Text style={[styles.solscanPillTxt, { color: '#000' }]}>Solscan ↗</Text>
              </View>
            </Pressable>
          ) : (
            <View style={{ gap: 10 }}>
              {settleError && (
                <Text style={styles.settleErr}>{settleError}</Text>
              )}
              <Pressable
                style={[styles.settleBtn, settling && { opacity: 0.7 }]}
                onPress={handleSettleOnChain}
                disabled={settling}
              >
                {settling ? (
                  <ActivityIndicator size="small" color="#000" />
                ) : (
                  <Text style={styles.settleBtnTxt}>
                    {iWon ? 'Claim & Settle On-Chain' : 'Record Settlement On-Chain'}
                  </Text>
                )}
              </Pressable>
            </View>
          )}
        </View>

        <Text style={styles.recapTitle}>Round Recap · CoinGecko OHLC</Text>
        {results.map((r, i) => (
          <Pressable
            key={i}
            style={[styles.roundCard, r.correct ? styles.roundCorrect : styles.roundWrong]}
            onPress={() => setExpanded(expanded === i ? null : i)}
          >
            <View style={styles.roundHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.roundNum}>
                  R{r.round + 1} · {r.clip.coinSymbol}
                </Text>
                {r.clip.fractalSimilarity ? (
                  <Text style={styles.roundSource}>Fractal {r.clip.fractalSimilarity}%</Text>
                ) : null}
              </View>
              <View style={styles.roundGuesses}>
                <Text style={styles.roundGuessLabel}>You: {r.myGuess?.toUpperCase() ?? '—'}</Text>
                {r.opponentGuess && (
                  <Text style={styles.roundGuessLabel}>
                    {opponentMode === 'bot' ? 'Bot' : 'Them'}: {r.opponentGuess.toUpperCase()}
                  </Text>
                )}
              </View>
              <Ico name={r.correct ? 'check' : 'xMark'} size={22} color={r.correct ? '#00FF88' : '#FF4444'} />
            </View>

            {expanded === i && (
              <View style={styles.chartReveal}>
                <ChartClip
                  candles={r.clip.candles}
                  targetPrice={r.clip.targetPrice}
                  coinSymbol={r.clip.coinSymbol}
                  timeframe={r.clip.timeframe}
                  brandColor={r.clip.brandColor}
                  width={300}
                  height={160}
                  instant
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
  scroll: { padding: 20, gap: 14, paddingBottom: 48 },
  resultHeader: { alignItems: 'center', paddingVertical: 16, gap: 6 },
  resultIconCircle: {
    width: 88, height: 88, borderRadius: 44,
    backgroundColor: '#ffffff0A', alignItems: 'center', justifyContent: 'center', marginBottom: 4,
  },
  resultTitle: { fontSize: 34, fontWeight: '900', color: '#fff' },
  prizeText: { fontSize: 26, fontWeight: '900' },
  prizeWon: { color: '#00FF88' },
  prizeLost: { color: '#FF4444' },
  prizeTie: { color: '#FFB800' },
  modeMeta: { fontSize: 12, color: '#ffffff50', marginTop: 2 },

  scoreCard: {
    flexDirection: 'row', backgroundColor: '#ffffff08', borderRadius: 16, padding: 18,
    alignItems: 'center', justifyContent: 'center', gap: 20,
    borderWidth: 1, borderColor: '#ffffff10',
  },
  scoreCol: { alignItems: 'center', flex: 1 },
  scoreNum: { fontSize: 44, fontWeight: '900', color: '#ffffff60' },
  scoreNumWin: { color: '#00FF88' },
  scoreWho: { color: '#ffffff50', fontSize: 12, fontWeight: '700', letterSpacing: 1 },
  scoreDash: { color: '#ffffff30', fontSize: 24 },

  txCard: {
    backgroundColor: '#111', borderRadius: 16, padding: 16, gap: 12,
    borderWidth: 1, borderColor: '#222',
  },
  txCardTitle: {
    color: '#ffffff70', fontSize: 11, fontWeight: '700',
    letterSpacing: 1, textTransform: 'uppercase',
  },
  txRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  txLabel: { color: '#fff', fontSize: 13, fontWeight: '700' },
  txHash: { color: '#8a8a8a', fontSize: 12, fontFamily: 'monospace', marginTop: 2 },
  txEmpty: { color: '#666', fontSize: 12 },
  txDivider: { height: 1, backgroundColor: '#1f1f1f' },
  solscanPill: {
    backgroundColor: '#1f1f24', borderRadius: 999,
    paddingHorizontal: 12, paddingVertical: 6,
    borderWidth: 1, borderColor: '#333',
  },
  solscanPillConfirmed: { backgroundColor: '#00FF88', borderColor: '#00FF88' },
  solscanPillTxt: { color: '#fff', fontSize: 12, fontWeight: '700' },
  settleErr: { color: '#ff8a80', fontSize: 12, lineHeight: 17 },
  settleBtn: {
    backgroundColor: '#fff', borderRadius: 24, height: 46,
    alignItems: 'center', justifyContent: 'center',
  },
  settleBtnTxt: { color: '#000', fontSize: 15, fontWeight: '800' },

  recapTitle: {
    color: '#ffffff60', fontSize: 12, fontWeight: '700',
    letterSpacing: 1, textTransform: 'uppercase', marginTop: 4,
  },
  roundCard: { borderRadius: 14, padding: 14, borderWidth: 1, gap: 8 },
  roundCorrect: { backgroundColor: '#00FF8808', borderColor: '#00FF8830' },
  roundWrong: { backgroundColor: '#FF444408', borderColor: '#FF444430' },
  roundHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  roundNum: { color: '#fff', fontWeight: '700', fontSize: 14 },
  roundSource: { color: '#00FF88', fontSize: 11, fontWeight: '600', marginTop: 1 },
  roundGuesses: { flex: 1.5, gap: 2 },
  roundGuessLabel: { color: '#ffffff80', fontSize: 11 },
  chartReveal: { alignItems: 'center', marginTop: 8 },

  playAgainBtn: {
    backgroundColor: '#00FF88', borderRadius: 16,
    paddingVertical: 16, alignItems: 'center', marginTop: 8,
  },
  playAgainText: { color: '#000', fontWeight: '900', fontSize: 17 },
})
