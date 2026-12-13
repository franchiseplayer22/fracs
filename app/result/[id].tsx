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
        entryTxSignature,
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
    entryTxSignature,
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

  function handleDone() {
    resetGame()
    queryClient.invalidateQueries({ queryKey: ['sol-balance'] })
    router.replace('/')
  }

  function handlePlayAgain() {
    const stake = potLamports
    resetGame()
    queryClient.invalidateQueries({ queryKey: ['sol-balance'] })
    if (account?.address) {
      router.replace({ pathname: '/queue', params: { pot: String(stake), wallet: account.address } })
    } else {
      router.replace('/')
    }
  }

  const playerLabel = account
    ? (account.label || shortenAddress(account.address))
    : 'You'
  const oppLabel = opponentMode === 'bot' ? 'House bot' : 'Opponent'
  const verifiableSig = settlementTxSignature ?? entryTxSignature

  const headline = isTie ? 'Tie' : iWon ? 'You won' : 'You lost'
  const subtitle = isTie
    ? `Your ${formatSol(potLamports)} stake is back in your wallet`
    : iWon
      ? `You won ${formatSol(prizeLamports)} on Solana`
      : `You lost your ${formatSol(potLamports)} stake`

  return (
    <SafeAreaView style={s.safe} edges={['top', 'bottom']}>
      <View style={s.page}>

        {/* Top-left close button */}
        <Pressable style={s.closeBtn} onPress={handleDone} hitSlop={8}>
          <Ico name="x" size={18} color="#bbb" />
        </Pressable>

        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={s.scroll}
          showsVerticalScrollIndicator={false}
        >
          {/* Result Title + Subtitle */}
          <View style={s.headerBlock}>
            <Text style={s.title}>{headline}</Text>
            <Text style={s.subtitle}>{subtitle}</Text>
          </View>

          {/* Flat minimal score row */}
          <View style={s.scoreRow}>
            <View style={s.scoreCol}>
              <Text style={s.scoreNum}>{myScore}</Text>
              <Text style={s.scoreLabel} numberOfLines={1}>{playerLabel}</Text>
            </View>
            <Text style={s.scoreDash}>-</Text>
            <View style={s.scoreCol}>
              <Text style={s.scoreNum}>{opponentScore}</Text>
              <Text style={s.scoreLabel} numberOfLines={1}>{oppLabel}</Text>
            </View>
          </View>

          {/* Round table card */}
          <View style={s.tableCard}>
            <View style={s.tableHead}>
              <Text style={[s.headTxt, { flex: 1 }]}>Round</Text>
              <Text style={[s.headTxt, s.arrowCol]}>You</Text>
              <Text style={[s.headTxt, s.arrowCol]}>
                {opponentMode === 'bot' ? 'Bot' : 'Them'}
              </Text>
            </View>

            {results.map((r, i) => {
              const myCorrect = r.myGuess !== null && r.correct
              const oppCorrect = r.opponentGuess !== null && r.opponentGuess === r.clip.answer
              const myArrow = r.myGuess === 'up' ? '↑' : r.myGuess === 'down' ? '↓' : '–'
              const oppArrow = r.opponentGuess === 'up' ? '↑' : r.opponentGuess === 'down' ? '↓' : '–'
              const outcomeText = r.clip.answer === 'up' ? 'Went up' : 'Went down'

              return (
                <Pressable
                  key={i}
                  style={s.roundRowWrap}
                  onPress={() => setExpanded(expanded === i ? null : i)}
                >
                  <View style={s.roundRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={s.roundCoin}>{r.clip.coinSymbol}</Text>
                      <Text style={s.roundOutcome}>
                        {outcomeText}
                        {r.clip.fractalSimilarity ? ` · ${r.clip.fractalSimilarity}% frac` : ''}
                      </Text>
                    </View>
                    <Text style={[s.arrowTxt, s.arrowCol, myCorrect && s.arrowCorrect]}>
                      {myArrow}
                    </Text>
                    <Text style={[s.arrowTxt, s.arrowCol, oppCorrect && s.arrowCorrect]}>
                      {oppArrow}
                    </Text>
                  </View>

                  {expanded === i && (
                    <View style={s.chartReveal}>
                      <ChartClip
                        candles={r.clip.candles}
                        targetPrice={r.clip.targetPrice}
                        coinSymbol={r.clip.coinSymbol}
                        timeframe={r.clip.timeframe}
                        brandColor={r.clip.brandColor}
                        width={290}
                        height={148}
                        instant
                      />
                    </View>
                  )}
                </Pressable>
              )
            })}
          </View>

          {/* Solana settlement status line */}
          <View style={s.statusRow}>
            <View style={s.statusLeft}>
              {settling ? (
                <ActivityIndicator size="small" color="#4ade80" />
              ) : (
                <Ico
                  name="checkCircle"
                  size={16}
                  color={settlementTxSignature ? '#4ade80' : '#8a8a8a'}
                />
              )}
              <Text style={s.statusTxt}>
                {settling
                  ? 'Settling on Solana…'
                  : settlementTxSignature
                    ? 'Settled on Solana'
                    : entryTxSignature
                      ? 'Entry confirmed on Solana'
                      : 'Ready to settle on Solana'}
              </Text>
            </View>

            {verifiableSig ? (
              <Pressable style={s.solscanBtn} onPress={() => openSolscan(verifiableSig)} hitSlop={8}>
                <Text style={s.solscanTxt}>Solscan</Text>
                <Ico name="externalLink" size={13} color="#fff" />
              </Pressable>
            ) : null}
          </View>

          <Text style={s.cgCredit}>Charts & market data by CoinGecko</Text>

          {settleError && (
            <Text style={s.errHint}>{settleError}</Text>
          )}
        </ScrollView>

        {/* Bottom CTA stack */}
        <View style={s.footer}>
          {!settlementTxSignature ? (
            <>
              <Pressable
                style={[s.primaryBtn, settling && { opacity: 0.7 }]}
                onPress={handleSettleOnChain}
                disabled={settling}
              >
                {settling ? (
                  <>
                    <ActivityIndicator size="small" color="#000" />
                    <Text style={s.primaryBtnTxt}>Confirming in wallet…</Text>
                  </>
                ) : (
                  <Text style={s.primaryBtnTxt}>
                    {iWon
                      ? `Claim ${formatSol(prizeLamports)}`
                      : isTie
                        ? `Claim ${formatSol(potLamports)} refund`
                        : 'Settle on Solana'}
                  </Text>
                )}
              </Pressable>
              <Pressable style={s.secondaryBtn} onPress={handlePlayAgain} disabled={settling}>
                <Text style={s.secondaryBtnTxt}>Play again</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Pressable style={s.primaryBtn} onPress={handlePlayAgain}>
                <Text style={s.primaryBtnTxt}>Play again</Text>
              </Pressable>
              <Pressable style={s.secondaryBtn} onPress={handleDone}>
                <Text style={s.secondaryBtnTxt}>Done</Text>
              </Pressable>
            </>
          )}
        </View>

      </View>
    </SafeAreaView>
  )
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#000' },
  page: { flex: 1, paddingHorizontal: 18, paddingTop: 12, paddingBottom: 18 },

  closeBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: '#1c1c1c',
    alignItems: 'center', justifyContent: 'center',
  },

  scroll: { paddingTop: 10, paddingBottom: 20 },

  headerBlock: { alignItems: 'center', paddingHorizontal: 12 },
  title: { color: '#fff', fontSize: 28, fontWeight: '600', letterSpacing: -0.4 },
  subtitle: { color: '#8a8a8a', fontSize: 14, marginTop: 6, textAlign: 'center' },

  scoreRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 32,
    marginVertical: 22,
  },
  scoreCol: { alignItems: 'center', minWidth: 80 },
  scoreNum: { color: '#fff', fontSize: 40, fontWeight: '500', lineHeight: 46 },
  scoreLabel: { color: '#8a8a8a', fontSize: 13, marginTop: 4 },
  scoreDash: { color: '#555', fontSize: 20, marginBottom: 18 },

  tableCard: {
    backgroundColor: '#141414',
    borderWidth: 0.5,
    borderColor: '#262626',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 4,
  },
  tableHead: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingBottom: 10,
  },
  headTxt: { color: '#8a8a8a', fontSize: 12, fontWeight: '400' },
  arrowCol: { width: 38, textAlign: 'center' },

  roundRowWrap: {
    borderTopWidth: 0.5,
    borderTopColor: '#222',
    paddingVertical: 11,
  },
  roundRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  roundCoin: { color: '#fff', fontSize: 14, fontWeight: '500' },
  roundOutcome: { color: '#8a8a8a', fontSize: 12, marginTop: 2 },
  arrowTxt: { color: '#6b6b6b', fontSize: 15, fontWeight: '500' },
  arrowCorrect: { color: '#4ade80' },
  chartReveal: { alignItems: 'center', marginTop: 12 },

  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 4,
    marginTop: 14,
  },
  statusLeft: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  statusTxt: { color: '#8a8a8a', fontSize: 13 },
  solscanBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  solscanTxt: { color: '#fff', fontSize: 13, fontWeight: '500' },
  cgCredit: { color: '#5c5c5c', fontSize: 11, textAlign: 'center', marginTop: 14 },

  errHint: {
    fontSize: 13,
    color: '#ff8a8a',
    marginTop: 10,
    paddingHorizontal: 4,
    lineHeight: 18,
  },

  footer: { gap: 10, paddingTop: 10 },
  primaryBtn: {
    height: 52,
    borderRadius: 999,
    backgroundColor: '#f2f2f2',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnTxt: { color: '#000', fontSize: 16, fontWeight: '500' },
  secondaryBtn: {
    height: 52,
    borderRadius: 999,
    backgroundColor: '#1c1c1c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtnTxt: { color: '#fff', fontSize: 16, fontWeight: '500' },
})
