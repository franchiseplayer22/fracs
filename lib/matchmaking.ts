import { supabase } from './supabase'
import { buildGameClips, type ChartClip } from './coingecko'
import type { DbGame } from './supabase'

export type MatchResult = { gameId: string; isPlayer1: boolean }

function randomCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase()
}

/** Join the random queue. If another player is waiting, start a game. Otherwise wait. */
export async function joinQueue(
  walletAddress: string,
  potLamports: number,
  onMatched: (result: MatchResult) => void,
  onError: (err: Error) => void,
): Promise<() => void> {
  // Try to claim an existing waiting game with same pot size
  const { data: waiting } = await supabase
    .from('games')
    .select('*')
    .eq('state', 'waiting')
    .eq('pot_lamports', potLamports)
    .is('player2', null)
    .neq('player1', walletAddress)
    .order('created_at', { ascending: true })
    .limit(1)

  if (waiting && waiting.length > 0) {
    const game = waiting[0] as DbGame
    const { error } = await supabase
      .from('games')
      .update({ player2: walletAddress, state: 'active' })
      .eq('id', game.id)
      .is('player2', null)

    if (!error) {
      onMatched({ gameId: game.id, isPlayer1: false })
      return () => {}
    }
  }

  // Create a new waiting game, pre-load clips
  let clips: ChartClip[] = []
  try {
    clips = await buildGameClips(5)
  } catch {
    // Will be loaded lazily if this fails
  }

  const { data: newGame, error: createErr } = await supabase
    .from('games')
    .insert({
      id: randomCode(),
      player1: walletAddress,
      player2: null,
      state: 'waiting',
      pot_lamports: potLamports,
      clips: JSON.stringify(clips),
      p1_score: 0,
      p2_score: 0,
      winner: null,
    })
    .select()
    .single()

  if (createErr || !newGame) {
    onError(new Error('Failed to create game'))
    return () => {}
  }

  const gameId = (newGame as DbGame).id

  // Subscribe to changes on this game row
  const channel = supabase
    .channel(`game:${gameId}`)
    .on('postgres_changes', {
      event: 'UPDATE',
      schema: 'public',
      table: 'games',
      filter: `id=eq.${gameId}`,
    }, (payload) => {
      const updated = payload.new as DbGame
      if (updated.state === 'active' && updated.player2) {
        onMatched({ gameId, isPlayer1: true })
      }
    })
    .subscribe()

  return () => {
    channel.unsubscribe()
    supabase.from('games').delete().eq('id', gameId).eq('state', 'waiting').then(() => {})
  }
}

/** Create a game with a known code for link/NFC sharing. */
export async function createPrivateGame(
  walletAddress: string,
  potLamports: number,
  code?: string,
): Promise<{ gameId: string; joinUrl: string }> {
  let clips: ChartClip[] = []
  try {
    clips = await buildGameClips(5)
  } catch {}

  const gameId = code ?? randomCode()
  const { error } = await supabase.from('games').insert({
    id: gameId,
    player1: walletAddress,
    player2: null,
    state: 'waiting',
    pot_lamports: potLamports,
    clips: JSON.stringify(clips),
    p1_score: 0,
    p2_score: 0,
    winner: null,
  })

  if (error) throw new Error('Failed to create game')
  const joinUrl = `fracs://join/${gameId}`
  return { gameId, joinUrl }
}

/** Join a private game by code. */
export async function joinPrivateGame(
  walletAddress: string,
  gameId: string,
): Promise<MatchResult> {
  const { error } = await supabase
    .from('games')
    .update({ player2: walletAddress, state: 'active' })
    .eq('id', gameId)
    .eq('state', 'waiting')
    .is('player2', null)

  if (error) throw new Error('Could not join game — already taken or invalid code')
  return { gameId, isPlayer1: false }
}

/** Subscribe to real-time updates for a game. */
export function subscribeToGame(
  gameId: string,
  onUpdate: (game: DbGame) => void,
): () => void {
  const channel = supabase
    .channel(`game-watch:${gameId}`)
    .on('postgres_changes', {
      event: 'UPDATE',
      schema: 'public',
      table: 'games',
      filter: `id=eq.${gameId}`,
    }, (payload) => onUpdate(payload.new as DbGame))
    .subscribe()

  return () => channel.unsubscribe()
}
