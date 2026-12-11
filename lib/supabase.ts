import { createClient, type SupabaseClient } from '@supabase/supabase-js'

let _client: SupabaseClient | null = null

export function getSupabase(): SupabaseClient {
  if (_client) return _client
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? ''
  const anon = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? ''
  if (!url || !anon) throw new Error('Missing EXPO_PUBLIC_SUPABASE_URL or EXPO_PUBLIC_SUPABASE_ANON_KEY')
  _client = createClient(url, anon, { realtime: { params: { eventsPerSecond: 10 } } })
  return _client
}

// Convenience proxy — same API as before
export const supabase = new Proxy({} as SupabaseClient, {
  get(_t, prop) {
    return (getSupabase() as never)[prop]
  },
})

export type GameState = 'waiting' | 'active' | 'finished'

export interface DbGame {
  id: string
  player1: string
  player2: string | null
  state: GameState
  pot_lamports: number
  clips: string
  p1_score: number
  p2_score: number
  winner: string | null
  created_at: string
}

export interface DbMove {
  id: string
  game_id: string
  player: string
  round: number
  guess: 'up' | 'down'
  correct: boolean
  created_at: string
}
