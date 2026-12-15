import {
  address,
  appendTransactionMessageInstruction,
  assertIsAddress,
  assertIsSignature,
  assertIsTransactionMessageWithSingleSendingSigner,
  compileTransactionMessage,
  createTransactionMessage,
  getBase58Decoder,
  getBase64Decoder,
  getCompiledTransactionMessageEncoder,
  pipe,
  setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash,
  signAndSendTransactionMessageWithSigners,
  type Address,
  type GetBlockHeightApi,
  type GetSignatureStatusesApi,
  type Rpc,
  type TransactionMessageBytesBase64,
  type TransactionSendingSigner,
} from '@solana/kit'
import { getAddMemoInstruction } from '@solana-program/memo'
import { getTransferSolInstruction } from '@solana-program/system'
import { useQuery } from '@tanstack/react-query'
import {
  createSolanaDevnet,
  createSolanaMainnet,
  useMobileWallet,
  type AppIdentity,
  type Client,
  type SignInPayload,
  type SignInOutput,
  type SolanaCluster,
} from '@wallet-ui/react-native-kit'

// ── Cluster & Identity Config ───────────────────────────────────────────────

const RAW_CLUSTER = (process.env.EXPO_PUBLIC_SOLANA_CLUSTER ?? 'devnet').toLowerCase()
export const IS_MAINNET = RAW_CLUSTER === 'mainnet' || RAW_CLUSTER === 'mainnet-beta'
export const SOLANA_RPC_URL =
  process.env.EXPO_PUBLIC_SOLANA_RPC_URL ||
  (IS_MAINNET ? 'https://api.mainnet-beta.solana.com' : 'https://api.devnet.solana.com')

export const SOLANA_CLUSTER: SolanaCluster = IS_MAINNET
  ? createSolanaMainnet({ url: SOLANA_RPC_URL })
  : createSolanaDevnet({ url: SOLANA_RPC_URL })

export const APP_IDENTITY: AppIdentity = {
  name: 'Fracs',
  uri: 'https://fracs.app',
}

const API_BASE = (process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://fracs-api.vercel.app').replace(/\/$/, '')

// Dedicated Fracs Devnet House Treasury (private key lives ONLY in Vercel secrets)
const DEFAULT_DEVNET_TREASURY = '7GTRDp2hHckW4ZMihNRUFsHVNEfTBCLLwF863gQnsEiG'
export const TREASURY_ADDRESS: Address = (() => {
  const configured = process.env.EXPO_PUBLIC_SOLANA_TREASURY?.trim()
  if (configured) {
    assertIsAddress(configured)
    return configured
  }
  return address(DEFAULT_DEVNET_TREASURY)
})()

export const PAYOUT_WEBHOOK_URL =
  process.env.EXPO_PUBLIC_PAYOUT_URL?.trim() || `${API_BASE}/api/payout`

// ── SOL Units & Formatting ──────────────────────────────────────────────────

export const LAMPORTS_PER_SOL = 1_000_000_000
export const STAKE_PRESETS_SOL = [0.01, 0.05, 0.1, 0.25] as const

export function solToLamports(sol: number): number {
  return Math.round(sol * LAMPORTS_PER_SOL)
}

export function lamportsToSol(lamports: bigint | number): number {
  return Number(lamports) / LAMPORTS_PER_SOL
}

export function formatSol(lamports: bigint | number, maxDecimals = 4): string {
  const sol = lamportsToSol(lamports)
  if (sol === 0) return '0 SOL'
  if (sol >= 1) return `${sol.toFixed(2)} SOL`
  const trimmed = Number(sol.toFixed(maxDecimals)).toString()
  return `${trimmed} SOL`
}

export function shortenAddress(addr: string, chars = 4): string {
  if (addr.length <= chars * 2 + 3) return addr
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`
}

export function getSolscanTxUrl(signature: string): string {
  return IS_MAINNET
    ? `https://solscan.io/tx/${signature}`
    : `https://solscan.io/tx/${signature}?cluster=devnet`
}

// ── Error Classification ────────────────────────────────────────────────────

export type SolanaErrorKind =
  | 'CANCELED'
  | 'NO_WALLET'
  | 'INSUFFICIENT_SOL'
  | 'RPC_TIMEOUT'
  | 'TX_FAILED'
  | 'UNKNOWN'

export class SolanaTxError extends Error {
  readonly kind: SolanaErrorKind
  constructor(kind: SolanaErrorKind, message: string) {
    super(message)
    this.name = 'SolanaTxError'
    this.kind = kind
  }
}

export function formatError(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object' && 'message' in error) return String((error as { message: unknown }).message)
  if (typeof error === 'string' && error.trim().length > 0) return error
  return 'Unexpected wallet error'
}

export function isWalletCanceledError(error: unknown): boolean {
  if (error instanceof SolanaTxError && error.kind === 'CANCELED') return true
  const code = error !== null && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : ''
  const msg = formatError(error).toLowerCase()
  return (
    code === 'ERROR_ASSOCIATION_CANCELLED' ||
    code === 'ERROR_AUTHORIZATION_FAILED' ||
    msg.includes('cancellationexception') ||
    msg.includes('cancelled by user') ||
    msg.includes('canceled by user') ||
    msg.includes('user rejected') ||
    msg.includes('user declined') ||
    msg.includes('declined the request')
  )
}

export function classifySolanaError(error: unknown): { kind: SolanaErrorKind; message: string } {
  if (error instanceof SolanaTxError) {
    return { kind: error.kind, message: error.message }
  }
  if (isWalletCanceledError(error)) {
    return { kind: 'CANCELED', message: 'Signature canceled in wallet.' }
  }
  const code = error !== null && typeof error === 'object' && 'code' in error ? String((error as { code: unknown }).code) : ''
  const raw = formatError(error)
  const lower = raw.toLowerCase()

  if (
    code === 'ERROR_WALLET_NOT_FOUND' ||
    lower.includes('no installed wallet') ||
    lower.includes('found no installed wallet') ||
    lower.includes('activitynotfoundexception')
  ) {
    return {
      kind: 'NO_WALLET',
      message: 'No MWA wallet found on this device. Install Phantom, Solflare, or use Seed Vault on Seeker.',
    }
  }
  if (
    lower.includes('insufficient funds') ||
    lower.includes('insufficient lamports') ||
    lower.includes('insufficient sol') ||
    lower.includes('debit an account')
  ) {
    return {
      kind: 'INSUFFICIENT_SOL',
      message: IS_MAINNET
        ? 'Insufficient SOL balance for this stake and network fee.'
        : 'Insufficient Devnet SOL for this stake and network fee. Top up from faucet.solana.com.',
    }
  }
  if (
    lower.includes('timed out') ||
    lower.includes('timeout') ||
    lower.includes('aborted') ||
    lower.includes('network request failed') ||
    lower.includes('blockhash expired')
  ) {
    return {
      kind: 'RPC_TIMEOUT',
      message: 'Solana RPC timed out. Check your connection and try again.',
    }
  }
  return { kind: 'UNKNOWN', message: raw }
}

// ── Timeout & Confirmation Helpers ──────────────────────────────────────────

async function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new SolanaTxError('RPC_TIMEOUT', `${label} timed out after ${Math.round(ms / 1000)}s.`))
    }, ms)
  })
  try {
    return await Promise.race([promise, timeoutPromise])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export async function confirmSignature({
  lastValidBlockHeight,
  rpc,
  signature,
  timeoutMs = 60_000,
}: {
  lastValidBlockHeight: bigint
  rpc: Rpc<GetBlockHeightApi & GetSignatureStatusesApi>
  signature: string
  timeoutMs?: number
}): Promise<string> {
  assertIsSignature(signature)
  const deadline = Date.now() + timeoutMs
  let expired = false

  for (;;) {
    if (Date.now() > deadline) {
      throw new SolanaTxError('RPC_TIMEOUT', 'Confirmation timed out. Check Solscan for status.')
    }

    const {
      value: [status],
    } = await withTimeout(rpc.getSignatureStatuses([signature]).send(), 12_000, 'RPC status check')

    if (status?.err) {
      throw new SolanaTxError('TX_FAILED', `Transaction failed on-chain: ${JSON.stringify(status.err)}`)
    }
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') {
      return signature
    }
    if (expired) {
      throw new SolanaTxError('RPC_TIMEOUT', 'Transaction was not confirmed before its blockhash expired.')
    }

    const currentHeight = await withTimeout(
      rpc.getBlockHeight({ commitment: 'confirmed' }).send(),
      12_000,
      'RPC block height check',
    )
    expired = currentHeight > lastValidBlockHeight

    await new Promise((resolve) => setTimeout(resolve, 1000))
  }
}

// ── Live Balance Hook ───────────────────────────────────────────────────────

export function useSolBalance(walletAddress?: Address) {
  const { chain, client } = useMobileWallet()

  return useQuery({
    queryKey: ['sol-balance', chain, walletAddress ?? 'disconnected'],
    enabled: Boolean(walletAddress),
    refetchInterval: 15_000,
    retry: 2,
    queryFn: async () => {
      if (!walletAddress) return 0n
      const { value } = await withTimeout(
        client.rpc.getBalance(walletAddress, { commitment: 'confirmed' }).send(),
        12_000,
        'Balance fetch',
      )
      return value
    },
  })
}

// ── Match Entry Transaction (Real SOL Stake Transfer + Memo) ────────────────

export interface MatchTxResult {
  signature: string
  explorerUrl: string
  payoutLamports?: number
}

export async function submitMatchEntryTx({
  playerAddress,
  client,
  getTransactionSigner,
  gameId,
  stakeLamports,
}: {
  playerAddress: Address
  client: Client
  getTransactionSigner: (addr: Address, minContextSlot: bigint) => TransactionSendingSigner
  gameId: string
  stakeLamports: number
}): Promise<MatchTxResult> {
  if (stakeLamports <= 0) {
    throw new SolanaTxError('UNKNOWN', 'Stake amount must be greater than 0 SOL.')
  }

  const {
    context: { slot: minContextSlot },
    value: latestBlockhash,
  } = await withTimeout(
    client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(),
    25_000,
    'RPC blockhash fetch',
  )

  const signer = getTransactionSigner(playerAddress, minContextSlot)
  const stakeBigInt = BigInt(stakeLamports)

  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) =>
      appendTransactionMessageInstruction(
        getTransferSolInstruction({
          source: signer,
          destination: TREASURY_ADDRESS,
          amount: stakeBigInt,
        }),
        m,
      ),
    (m) =>
      appendTransactionMessageInstruction(
        getAddMemoInstruction({
          memo: `fracs:entry:${gameId}:${stakeLamports}`,
        }),
        m,
      ),
  )

  // Pre-flight balance + fee check before prompting the wallet
  const encoded = getCompiledTransactionMessageEncoder().encode(compileTransactionMessage(message))
  const [{ value: balance }, { value: fee }] = await withTimeout(
    Promise.all([
      client.rpc.getBalance(signer.address, { commitment: 'confirmed' }).send(),
      client.rpc
        .getFeeForMessage(getBase64Decoder().decode(encoded) as TransactionMessageBytesBase64, {
          commitment: 'confirmed',
        })
        .send(),
    ]),
    25_000,
    'Balance & fee check',
  )

  const estimatedFee = fee ?? 5_000n
  const totalRequired = stakeBigInt + estimatedFee
  if (balance < totalRequired) {
    throw new SolanaTxError(
      'INSUFFICIENT_SOL',
      `Insufficient SOL. Need ${formatSol(totalRequired)} (stake + fee), wallet has ${formatSol(balance)}.${
        IS_MAINNET ? '' : ' Get free Devnet SOL at faucet.solana.com.'
      }`,
    )
  }

  assertIsTransactionMessageWithSingleSendingSigner(message)
  const signatureBytes = await signAndSendTransactionMessageWithSigners(message)
  const signature = getBase58Decoder().decode(signatureBytes)

  await confirmSignature({
    lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
    rpc: client.rpc,
    signature,
  })

  return {
    signature,
    explorerUrl: getSolscanTxUrl(signature),
  }
}

// ── Post-Match Settlement Transaction ───────────────────────────────────────

export async function submitMatchSettlementTx({
  playerAddress,
  client,
  getTransactionSigner,
  gameId,
  myScore,
  opponentScore,
  stakeLamports,
  opponentMode,
  entryTxSignature,
}: {
  playerAddress: Address
  client: Client
  getTransactionSigner: (addr: Address, minContextSlot: bigint) => TransactionSendingSigner
  gameId: string
  myScore: number
  opponentScore: number
  stakeLamports: number
  opponentMode: 'p2p' | 'bot'
  entryTxSignature?: string | null
}): Promise<MatchTxResult> {
  const outcome = myScore > opponentScore ? 'win' : myScore === opponentScore ? 'tie' : 'loss'

  // Backend Devnet treasury payout (verifies entryTxSignature on-chain & sends real SOL)
  if (PAYOUT_WEBHOOK_URL && (outcome === 'win' || outcome === 'tie')) {
    try {
      const res = await withTimeout(
        fetch(PAYOUT_WEBHOOK_URL, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            gameId,
            playerAddress,
            outcome,
            myScore,
            opponentScore,
            stakeLamports,
            opponentMode,
            entryTxSignature,
          }),
        }),
        25_000,
        'Payout settlement',
      )
      if (res.ok) {
        const body = (await res.json()) as {
          ok?: boolean
          signature?: string
          payoutLamports?: number
        }
        if (body?.ok && body?.signature) {
          assertIsSignature(body.signature)
          return {
            signature: body.signature,
            explorerUrl: getSolscanTxUrl(body.signature),
            payoutLamports: body.payoutLamports,
          }
        }
      }
    } catch {
      // Fall through to player-signed on-chain settlement record
    }
  }

  const {
    context: { slot: minContextSlot },
    value: latestBlockhash,
  } = await withTimeout(
    client.rpc.getLatestBlockhash({ commitment: 'confirmed' }).send(),
    25_000,
    'RPC blockhash fetch',
  )

  const signer = getTransactionSigner(playerAddress, minContextSlot)
  const memoText = `fracs:settle:${gameId}:${outcome}:${myScore}-${opponentScore}:${stakeLamports}:${opponentMode}`

  const message = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(latestBlockhash, m),
    (m) =>
      appendTransactionMessageInstruction(
        getAddMemoInstruction({ memo: memoText }),
        m,
      ),
  )

  const encoded = getCompiledTransactionMessageEncoder().encode(compileTransactionMessage(message))
  const [{ value: balance }, { value: fee }] = await withTimeout(
    Promise.all([
      client.rpc.getBalance(signer.address, { commitment: 'confirmed' }).send(),
      client.rpc
        .getFeeForMessage(getBase64Decoder().decode(encoded) as TransactionMessageBytesBase64, {
          commitment: 'confirmed',
        })
        .send(),
    ]),
    15_000,
    'Settlement fee check',
  )

  const estimatedFee = fee ?? 5_000n
  if (balance < estimatedFee) {
    throw new SolanaTxError(
      'INSUFFICIENT_SOL',
      `Insufficient SOL for settlement network fee (${formatSol(estimatedFee)}).`,
    )
  }

  assertIsTransactionMessageWithSingleSendingSigner(message)
  const signatureBytes = await signAndSendTransactionMessageWithSigners(message)
  const signature = getBase58Decoder().decode(signatureBytes)

  await confirmSignature({
    lastValidBlockHeight: latestBlockhash.lastValidBlockHeight,
    rpc: client.rpc,
    signature,
  })

  return {
    signature,
    explorerUrl: getSolscanTxUrl(signature),
  }
}

// ── Seeker Genesis Token (SGT) Server-Side SIWS Verification ────────────────

export interface SgtVerifyResult {
  verified: boolean
  mintCount: number
  mintAddresses: string[]
  memberNumber?: number | null
}

export async function verifySeekerGenesisToken({
  playerAddress,
  signIn,
}: {
  playerAddress: Address
  signIn: (payload: SignInPayload) => Promise<SignInOutput>
}): Promise<SgtVerifyResult> {
  // 1. Fetch server-issued single-use SIWS challenge pinned to solana:mainnet
  const nonceRes = await withTimeout(
    fetch(`${API_BASE}/api/sgt-nonce`, { method: 'POST' }),
    15_000,
    'SGT challenge request',
  )
  if (!nonceRes.ok) {
    throw new Error('Could not start Seeker verification challenge.')
  }
  const { payload, token } = (await nonceRes.json()) as {
    payload: SignInPayload
    token: string
  }

  // 2. Sign in with Solana via MWA / Seed Vault
  const addrStr = playerAddress.toString()
  const output = await signIn({ ...payload, address: addrStr })

  // 3. Server verifies SIWS ed25519 signature + Mainnet Token-2022 SGT mints
  const verifyRes = await withTimeout(
    fetch(`${API_BASE}/api/sgt-verify`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        address: addrStr,
        token,
        signature: Array.from(output.signature),
        signedMessage: Array.from(output.signedMessage),
      }),
    }),
    25_000,
    'Seeker Genesis Token verification',
  )

  const data = (await verifyRes.json().catch(() => ({}))) as {
    verified?: boolean
    mintCount?: number
    mintAddresses?: string[]
    memberNumber?: number | null
    error?: string
  }
  if (!verifyRes.ok) {
    throw new Error(data.error ?? `Seeker verification failed (${verifyRes.status})`)
  }

  return {
    verified: Boolean(data.verified),
    mintCount: data.mintCount ?? 0,
    mintAddresses: data.mintAddresses ?? [],
    memberNumber: data.memberNumber ?? null,
  }
}
