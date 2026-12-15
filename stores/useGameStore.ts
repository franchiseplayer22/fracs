import { create } from 'zustand'
import type { ChartClip } from '../lib/coingecko'
import type { DbGame } from '../lib/supabase'
import { solToLamports } from '../lib/solana'

export type OpponentMode = 'p2p' | 'bot'

export interface RoundResult {
  round: number
  clip: ChartClip
  myGuess: 'up' | 'down' | null
  opponentGuess: 'up' | 'down' | null
  correct: boolean
}

interface GameStore {
  gameId: string | null
  isPlayer1: boolean
  opponentMode: OpponentMode
  opponentAddress: string | null
  walletAddress: string | null
  sgtVerified: boolean
  sgtMintCount: number
  sgtMemberNumber: number | null
  potLamports: number

  entryTxSignature: string | null
  settlementTxSignature: string | null
  pendingFractalClips: ChartClip[] | null

  game: DbGame | null
  clips: ChartClip[]
  currentRound: number
  results: RoundResult[]
  opponentMovesByRound: Record<number, { guess: 'up' | 'down'; correct: boolean }>
  myScore: number
  opponentScore: number

  roundTimer: number
  roundStartedAt: number | null
  hasGuessed: boolean

  setWallet: (address: string | null) => void
  setSgtStatus: (verified: boolean, mintCount?: number, memberNumber?: number | null) => void
  setPot: (lamports: number) => void
  setEntryTxSignature: (sig: string | null) => void
  setSettlementTxSignature: (sig: string | null) => void
  setPendingFractalClips: (clips: ChartClip[] | null) => void
  startGame: (
    gameId: string,
    isPlayer1: boolean,
    game: DbGame | null,
    options?: {
      opponentMode?: OpponentMode
      opponentAddress?: string | null
      clips?: ChartClip[]
      entryTxSignature?: string | null
    },
  ) => void
  loadClips: (clips: ChartClip[]) => void
  submitGuess: (guess: 'up' | 'down') => void
  recordMissedRound: () => void
  applyMove: (player: string, round: number, guess: 'up' | 'down', correct: boolean) => void
  updateGame: (game: DbGame) => void
  nextRound: () => void
  resetGame: () => void
}

const DEFAULT_STAKE_LAMPORTS = solToLamports(0.01)

export const useGameStore = create<GameStore>((set, get) => ({
  gameId: null,
  isPlayer1: false,
  opponentMode: 'p2p',
  opponentAddress: null,
  walletAddress: null,
  sgtVerified: false,
  sgtMintCount: 0,
  sgtMemberNumber: null,
  potLamports: DEFAULT_STAKE_LAMPORTS,

  entryTxSignature: null,
  settlementTxSignature: null,
  pendingFractalClips: null,

  game: null,
  clips: [],
  currentRound: 0,
  results: [],
  opponentMovesByRound: {},
  myScore: 0,
  opponentScore: 0,
  roundTimer: 60,
  roundStartedAt: null,
  hasGuessed: false,

  setWallet: (address) => set((s) => ({
    walletAddress: address,
    sgtVerified: s.walletAddress === address ? s.sgtVerified : false,
    sgtMintCount: s.walletAddress === address ? s.sgtMintCount : 0,
    sgtMemberNumber: s.walletAddress === address ? s.sgtMemberNumber : null,
  })),
  setSgtStatus: (verified, mintCount = 0, memberNumber = null) =>
    set({ sgtVerified: verified, sgtMintCount: mintCount, sgtMemberNumber: memberNumber }),
  setPot: (lamports) => set({ potLamports: lamports }),
  setEntryTxSignature: (sig) => set({ entryTxSignature: sig }),
  setSettlementTxSignature: (sig) => set({ settlementTxSignature: sig }),
  setPendingFractalClips: (clips) => set({ pendingFractalClips: clips }),

  startGame: (gameId, isPlayer1, game, options) => set((s) => ({
    gameId,
    isPlayer1,
    opponentMode: options?.opponentMode ?? (game?.player2 === 'FRACS_BOT' ? 'bot' : 'p2p'),
    opponentAddress:
      options?.opponentAddress ??
      (isPlayer1 ? game?.player2 ?? null : game?.player1 ?? null),
    entryTxSignature: options?.entryTxSignature ?? s.entryTxSignature,
    settlementTxSignature: null,
    pendingFractalClips: null,
    game,
    clips: options?.clips ?? s.clips,
    currentRound: 0,
    results: [],
    opponentMovesByRound: {},
    myScore: 0,
    opponentScore: 0,
    roundTimer: 60,
    roundStartedAt: Date.now(),
    hasGuessed: false,
  })),

  loadClips: (clips) => set({ clips }),

  submitGuess: (guess) => {
    const { currentRound, clips, hasGuessed, opponentMovesByRound } = get()
    if (hasGuessed || currentRound >= clips.length) return
    const clip = clips[currentRound]
    const correct = guess === clip.answer
    const oppMove = opponentMovesByRound[currentRound]
    set((s) => {
      const nextResults = [...s.results]
      const existingIdx = nextResults.findIndex((r) => r.round === currentRound)
      const entry: RoundResult = {
        round: currentRound,
        clip,
        myGuess: guess,
        opponentGuess: oppMove?.guess ?? null,
        correct,
      }
      if (existingIdx >= 0) {
        nextResults[existingIdx] = entry
      } else {
        nextResults.push(entry)
      }
      return {
        hasGuessed: true,
        myScore: s.myScore + (correct ? 1 : 0),
        results: nextResults,
      }
    })
  },

  recordMissedRound: () => {
    const { currentRound, clips, hasGuessed, opponentMovesByRound } = get()
    if (hasGuessed || currentRound >= clips.length) return
    const clip = clips[currentRound]
    const oppMove = opponentMovesByRound[currentRound]
    set((s) => {
      if (s.results.some((r) => r.round === currentRound)) {
        return { hasGuessed: true }
      }
      return {
        hasGuessed: true,
        results: [
          ...s.results,
          {
            round: currentRound,
            clip,
            myGuess: null,
            opponentGuess: oppMove?.guess ?? null,
            correct: false,
          },
        ],
      }
    })
  },

  applyMove: (player, round, guess, correct) => {
    const { walletAddress, opponentMovesByRound } = get()
    if (walletAddress && player === walletAddress) return
    if (opponentMovesByRound[round]) return // deduplicate realtime / bot repeats
    set((s) => {
      const updatedResults = s.results.map((r) =>
        r.round === round ? { ...r, opponentGuess: guess } : r,
      )
      return {
        opponentMovesByRound: {
          ...s.opponentMovesByRound,
          [round]: { guess, correct },
        },
        opponentScore: s.opponentScore + (correct ? 1 : 0),
        results: updatedResults,
      }
    })
  },

  updateGame: (game) => set({ game }),

  nextRound: () => set((s) => ({
    currentRound: s.currentRound + 1,
    roundStartedAt: Date.now(),
    hasGuessed: false,
  })),

  resetGame: () => set({
    gameId: null,
    isPlayer1: false,
    opponentMode: 'p2p',
    opponentAddress: null,
    entryTxSignature: null,
    settlementTxSignature: null,
    pendingFractalClips: null,
    game: null,
    clips: [],
    currentRound: 0,
    results: [],
    opponentMovesByRound: {},
    myScore: 0,
    opponentScore: 0,
    roundTimer: 60,
    roundStartedAt: null,
    hasGuessed: false,
  }),
}))
