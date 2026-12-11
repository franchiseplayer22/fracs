import { create } from 'zustand'
import type { ChartClip } from '../lib/coingecko'
import type { DbGame } from '../lib/supabase'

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
  walletAddress: string | null
  potLamports: number

  game: DbGame | null
  clips: ChartClip[]
  currentRound: number
  results: RoundResult[]
  myScore: number
  opponentScore: number

  roundTimer: number
  roundStartedAt: number | null
  hasGuessed: boolean

  setWallet: (address: string) => void
  setPot: (lamports: number) => void
  startGame: (gameId: string, isPlayer1: boolean, game: DbGame) => void
  loadClips: (clips: ChartClip[]) => void
  submitGuess: (guess: 'up' | 'down') => void
  applyMove: (player: string, round: number, guess: 'up' | 'down', correct: boolean) => void
  updateGame: (game: DbGame) => void
  nextRound: () => void
  resetGame: () => void
}

export const useGameStore = create<GameStore>((set, get) => ({
  gameId: null,
  isPlayer1: false,
  walletAddress: null,
  potLamports: 0,
  game: null,
  clips: [],
  currentRound: 0,
  results: [],
  myScore: 0,
  opponentScore: 0,
  roundTimer: 10,
  roundStartedAt: null,
  hasGuessed: false,

  setWallet: (address) => set({ walletAddress: address }),
  setPot: (lamports) => set({ potLamports: lamports }),

  startGame: (gameId, isPlayer1, game) => set({
    gameId,
    isPlayer1,
    game,
    currentRound: 0,
    results: [],
    myScore: 0,
    opponentScore: 0,
    roundTimer: 10,
    roundStartedAt: Date.now(),
    hasGuessed: false,
  }),

  loadClips: (clips) => set({ clips }),

  submitGuess: (guess) => {
    const { currentRound, clips, hasGuessed } = get()
    if (hasGuessed || currentRound >= clips.length) return
    set({ hasGuessed: true })
    const clip = clips[currentRound]
    const correct = guess === clip.answer
    set((s) => ({
      myScore: s.myScore + (correct ? 1 : 0),
      results: [
        ...s.results,
        { round: currentRound, clip, myGuess: guess, opponentGuess: null, correct },
      ],
    }))
  },

  applyMove: (player, round, guess, correct) => {
    const { isPlayer1, walletAddress } = get()
    const isMe = player === walletAddress
    if (isMe) return // already applied in submitGuess
    set((s) => {
      const updatedResults = s.results.map((r) =>
        r.round === round ? { ...r, opponentGuess: guess } : r,
      )
      return {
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
    game: null,
    clips: [],
    currentRound: 0,
    results: [],
    myScore: 0,
    opponentScore: 0,
    roundTimer: 10,
    roundStartedAt: null,
    hasGuessed: false,
  }),
}))
