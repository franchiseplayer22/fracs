import { supabase } from './supabase'
import { buildGameClips, type ChartClip } from './coingecko'
import type { DbGame } from './supabase'

export const SOLO_BOT_ID = 'FRACS_BOT'

export type MatchResult = {
  gameId: string
  isPlayer1: boolean
  opponentMode: 'p2p' | 'bot'
  game: DbGame | null
  clips: ChartClip[]
}

export function randomCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase()
}

export const MATCH_ROUNDS = 3

export async function ensureFiveClips(initial?: ChartClip[] | null): Promise<ChartClip[]> {
  const valid = (initial ?? []).filter((c) => c && Array.isArray(c.candles) && c.candles.length >= 2)
  if (valid.length >= MATCH_ROUNDS) return valid.slice(0, MATCH_ROUNDS)
  const needed = MATCH_ROUNDS - valid.length
  const extra = await buildGameClips(needed)
  return [...valid, ...extra]
}

export function parseGameClips(raw?: string | null): ChartClip[] {
  if (!raw) return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as ChartClip[]) : []
  } catch {
    return []
  }
}

/**
 * Join the random P2P queue via Supabase Realtime.
 * - Claims an existing waiting game with matching stake if available (unless preloadedClips requires custom fractal rounds).
 * - Otherwise inserts a waiting game and listens for player2 via Supabase Realtime.
 * - Returns `{ cancel, gameId, clips }` so the lobby can cleanly run the 5-second solo-judge fallback.
 */
export async function joinQueue(
  walletAddress: string,
  potLamports: number,
  onMatched: (result: MatchResult) => void,
  onError: (err: Error) => void,
  preloadedClips?: ChartClip[] | null,
): Promise<{
  cancel: () => void
  waitingGameId: string | null
  clips: ChartClip[]
  matchedImmediately: boolean
}> {
  const useCustomClips = Boolean(preloadedClips && preloadedClips.length > 0)

  // Try to claim an existing waiting game with same pot size (skip when player explicitly brought fractal-scan clips)
  if (!useCustomClips) {
    try {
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
        const candidate = waiting[0] as DbGame
        const { data: claimed, error } = await supabase
          .from('games')
          .update({ player2: walletAddress, state: 'active' })
          .eq('id', candidate.id)
          .eq('state', 'waiting')
          .is('player2', null)
          .select()
          .single()

        if (!error && claimed) {
          const game = claimed as DbGame
          let clips = parseGameClips(game.clips)
          if (clips.length === 0) {
            clips = await ensureFiveClips()
          }
          onMatched({
            gameId: game.id,
            isPlayer1: false,
            opponentMode: 'p2p',
            game,
            clips,
          })
          return {
            cancel: () => {},
            waitingGameId: game.id,
            clips,
            matchedImmediately: true,
          }
        }
      }
    } catch {
      // Fall through to creating a waiting game
    }
  }

  // Build or normalize 5 live CoinGecko clips
  const clips = await ensureFiveClips(preloadedClips)
  const gameId = randomCode()

  try {
    const { data: newGame, error: createErr } = await supabase
      .from('games')
      .insert({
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
      .select()
      .single()

    if (createErr || !newGame) {
      return {
        cancel: () => {},
        waitingGameId: null,
        clips,
        matchedImmediately: false,
      }
    }

    const created = newGame as DbGame
    let settled = false

    const channel = supabase
      .channel(`game:${created.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'games',
          filter: `id=eq.${created.id}`,
        },
        (payload) => {
          if (settled) return
          const updated = payload.new as DbGame
          if (updated.state === 'active' && updated.player2 && updated.player2 !== SOLO_BOT_ID) {
            settled = true
            channel.unsubscribe()
            const parsed = parseGameClips(updated.clips)
            onMatched({
              gameId: created.id,
              isPlayer1: true,
              opponentMode: 'p2p',
              game: updated,
              clips: parsed.length > 0 ? parsed : clips,
            })
          }
        },
      )
      .subscribe()

    return {
      waitingGameId: created.id,
      clips,
      matchedImmediately: false,
      cancel: () => {
        settled = true
        channel.unsubscribe()
        supabase
          .from('games')
          .delete()
          .eq('id', created.id)
          .eq('state', 'waiting')
          .then(() => {})
      },
    }
  } catch (err) {
    onError(err instanceof Error ? err : new Error('Matchmaking connection error'))
    return {
      cancel: () => {},
      waitingGameId: null,
      clips,
      matchedImmediately: false,
    }
  }
}

/**
 * 5-second solo-judge fallback: claims the waiting lobby with FRACS_BOT if no
 * human joined in time, or spins up an active solo-wager match with live CoinGecko clips.
 */
export async function activateSoloFallback(
  walletAddress: string,
  potLamports: number,
  waitingGameId: string | null,
  clips: ChartClip[],
): Promise<MatchResult> {
  const readyClips = clips.length >= 1 ? clips : await ensureFiveClips()
  const gameId = waitingGameId ?? randomCode()

  if (waitingGameId) {
    try {
      const { data, error } = await supabase
        .from('games')
        .update({ player2: SOLO_BOT_ID, state: 'active' })
        .eq('id', waitingGameId)
        .eq('state', 'waiting')
        .is('player2', null)
        .select()
        .single()

      if (!error && data) {
        const updated = data as DbGame
        return {
          gameId: updated.id,
          isPlayer1: true,
          opponentMode: 'bot',
          game: updated,
          clips: readyClips,
        }
      }

      // Check if a real human claimed it right at the 5s boundary
      const { data: existing } = await supabase
        .from('games')
        .select('*')
        .eq('id', waitingGameId)
        .single()
      if (existing) {
        const row = existing as DbGame
        if (row.state === 'active' && row.player2 && row.player2 !== SOLO_BOT_ID) {
          return {
            gameId: row.id,
            isPlayer1: true,
            opponentMode: 'p2p',
            game: row,
            clips: parseGameClips(row.clips).length > 0 ? parseGameClips(row.clips) : readyClips,
          }
        }
      }
    } catch {
      // Continue with local solo-wager match backed by live CoinGecko + real SOL settlement
    }
  }

  return {
    gameId,
    isPlayer1: true,
    opponentMode: 'bot',
    game: {
      id: gameId,
      player1: walletAddress,
      player2: SOLO_BOT_ID,
      state: 'active',
      pot_lamports: potLamports,
      clips: JSON.stringify(readyClips),
      p1_score: 0,
      p2_score: 0,
      winner: null,
      created_at: new Date().toISOString(),
    },
    clips: readyClips,
  }
}

/** Fetch live open P2P waiting games from Supabase for the Home screen. */
export async function fetchOpenMatches(excludeWallet?: string | null): Promise<DbGame[]> {
  try {
    let q = supabase
      .from('games')
      .select('*')
      .eq('state', 'waiting')
      .is('player2', null)
      .order('created_at', { ascending: false })
      .limit(6)

    if (excludeWallet) {
      q = q.neq('player1', excludeWallet)
    }

    const { data, error } = await q
    if (error || !data) return []
    return data as DbGame[]
  } catch {
    return []
  }
}

/** Create a game with a known code for link/NFC sharing. */
export async function createPrivateGame(
  walletAddress: string,
  potLamports: number,
  code?: string,
  preloadedClips?: ChartClip[] | null,
): Promise<{ gameId: string; joinUrl: string; clips: ChartClip[] }> {
  const clips = await ensureFiveClips(preloadedClips)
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

  if (error) throw new Error('Failed to create lobby')
  const joinUrl = `fracs://lobby/${gameId}`
  return { gameId, joinUrl, clips }
}

/** Join a private/open game by code. */
export async function joinPrivateGame(
  walletAddress: string,
  gameId: string,
): Promise<MatchResult> {
  const { data, error } = await supabase
    .from('games')
    .update({ player2: walletAddress, state: 'active' })
    .eq('id', gameId)
    .eq('state', 'waiting')
    .is('player2', null)
    .select()
    .single()

  if (error || !data) throw new Error('Could not join game — already taken or expired')
  const game = data as DbGame
  const parsed = parseGameClips(game.clips)
  const clips = parsed.length > 0 ? parsed : await ensureFiveClips()
  return {
    gameId: game.id,
    isPlayer1: false,
    opponentMode: 'p2p',
    game,
    clips,
  }
}

/** Record finished game result in Supabase (best-effort; on-chain settlement is authoritative). */
export async function markGameFinished(
  gameId: string,
  p1Score: number,
  p2Score: number,
  winner: string | null,
): Promise<void> {
  try {
    await supabase
      .from('games')
      .update({
        state: 'finished',
        p1_score: p1Score,
        p2_score: p2Score,
        winner,
      })
      .eq('id', gameId)
  } catch {
    // Non-fatal
  }
}

/** Subscribe to real-time updates for a game. */
export function subscribeToGame(
  gameId: string,
  onUpdate: (game: DbGame) => void,
): () => void {
  const channel = supabase
    .channel(`game-watch:${gameId}`)
    .on(
      'postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'games',
        filter: `id=eq.${gameId}`,
      },
      (payload) => onUpdate(payload.new as DbGame),
    )
    .subscribe()

  return () => channel.unsubscribe()
}
