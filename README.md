# Fracs

**Scan any price chart with your phone camera → match historical crypto fractals via CoinGecko OHLC → wager SOL 1v1 on Solana Mobile.**

Built for **Long Tail: Seeker Mobile Apps with CoinGecko Data** (CoinGecko API × Superteam × Solana Mobile).

> **Download Signed Release APK:** [Download `fracs-release.apk` (GitHub Release v1.0.0)](https://github.com/franchiseplayer22/fracs/releases/latest/download/fracs-release.apk)  
> **Demo Video (≤ 3 min):** _[Add YouTube / Loom / X link before submitting]_

---

## Why This Only Makes Sense on a Phone

Fracs uses the Seeker's **camera**, **Seed Vault / Mobile Wallet Adapter**, and **CoinGecko's live market + Solana onchain APIs** to turn any price chart in the real world (a laptop screen, TradingView tab, or screenshot) into an instant, playable 1v1 SOL prediction game:

1. **Camera Chart Scanner (`app/scan.tsx`)** — Point your phone at any price chart (or upload a screenshot). The Fracs backend extracts the 30-point normalized price curve, resolves the token via CoinGecko Search, and slides it across 365-day CoinGecko OHLC histories to find the top historical fractal matches.
2. **Play Long-Tail Solana DEX Pools & Matched Fracs (`app/index.tsx`, `app/queue.tsx`, `app/game/[id].tsx`)** — Tap any live trending Solana DEX pool on the Home screen (Raydium, Meteora, Pump.fun) to play a 3-round SOL wager directly on its real CoinGecko Onchain minute OHLCV candles, launch Quick Match (automatically mixing trending Solana long-tail pools + major markets), or feed your camera-matched fractals straight into a 3-round (`18s`/round) 1v1 duel.
3. **P2P Matchmaking + 5-Second Solo-Judge Fallback (`lib/matchmaking.ts`)** — Pairs live players via Supabase Realtime. If no second human joins within **5 seconds**, a House Bot automatically takes the seat using the exact same live CoinGecko data and real SOL on-chain settlement path so a single judge never stalls on a spinner.
4. **Real On-Chain SOL Entry, Payout & Seeker Genesis Token Verification (`lib/solana.ts`, `backend/api/payout.ts`, `backend/api/sgt-verify.ts`)** — One-tap Seed Vault / MWA stake transfer on entry, verified on-chain by our backend treasury, which pays out **2× SOL on win** (or **1× refund on tie**) straight back to the player's wallet with one-tap **Solscan** verification — plus server-side **Seeker Genesis Token (SGT)** ownership verification via Sign-In-With-Solana (SIWS) on Solana Mainnet.

---

## How CoinGecko API Is Used

All CoinGecko requests are routed through our Vercel serverless proxy ([backend/api/coingecko.ts](backend/api/coingecko.ts)) with CDN caching, exponential backoff on `429`/`5xx`, and zero API keys bundled in the Android APK. CoinGecko attribution is displayed across Home, Scan, Game, and Result screens.

| CoinGecko Endpoint | Purpose in Fracs |
| --- | --- |
| `GET /api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page={limit}&page=1&sparkline=false` | Loads top coins by market cap and coin thumbnails for the Queue coin carousel, 50-coin fractal scan universe, and active game rounds. |
| `GET /api/v3/search?query={query}` | Powers live ticker disambiguation and icon lookup when confirming any scanned chart (including long-tail tokens). |
| `GET /api/v3/coins/{id}/ohlc?vs_currency=usd&days={days}` | Fetches live `1`-day (`30m`), `7`-day (`4h`), and `365`-day (`1D`) OHLC candles that drive both the Pearson + Euclidean fractal matcher and the animated price-to-beat rounds. |
| `GET /api/v3/onchain/networks/solana/trending_pools` | Surfaces live trending long-tail Solana DEX pools (Raydium, Meteora, Pump.fun) directly on the Home screen via CoinGecko Onchain API. |
| `GET /api/v3/onchain/networks/solana/pools/{pool_address}/ohlcv/minute?aggregate=5&limit=40` | Streams live 5-minute onchain DEX pool OHLCV candles so players can wager SOL directly on trending long-tail Solana tokens (both from the Home trending strip and mixed into every Quick Match). |

---

## How Solana Mobile Is Used

- **Native Android App (Expo + React Native, no WebView/PWA wrapper):** Built with `@wallet-ui/react-native-kit`, `@solana/kit`, `@solana-program/system`, `@solana-program/memo`, and `react-native-quick-crypto` (`polyfill.ts` loaded before `expo-router/entry`).
- **MWA / Seed Vault + `.skr` Identity:** Connects natively to Seeker's Seed Vault Wallet (displaying the wallet's `.skr` label and live Devnet SOL balance), handles cancel / insufficient SOL / RPC timeout cleanly, and opens `faucet.solana.com` in one tap if balance is too low.
- **Seeker Genesis Token (SGT) Verification (`POST /api/sgt-nonce` + `POST /api/sgt-verify`):** Verifies Seeker hardware ownership server-side via Sign-In-With-Solana (`signIn` with HMAC-signed single-use challenge pinned to `solana:mainnet`) + `@solana/wallet-standard-util` (`verifySignIn`) + `@solana-mobile/skr-genesis-token` (`getSeekerGenesisTokens`) against Solana Mainnet Token-2022 mints, awarding a gold **`Seeker Verified ✓`** badge in the app.
- **Verified On-Chain Wager & Payout:**
  - **Entry (`submitMatchEntryTx`):** Pre-flight balance + fee check → player signs a real Devnet `SystemProgram.transfer` (`0.01–0.25 SOL`) + `Memo` (`fracs:entry:<gameId>:<lamports>`) to the Devnet House Treasury (`7GTRDp2hHckW4ZMihNRUFsHVNEfTBCLLwF863gQnsEiG`).
  - **Settlement (`backend/api/payout.ts` + `submitMatchSettlementTx`):** Verifies the confirmed entry tx signature on Devnet RPC and sends real Devnet SOL (`2×` on win, `1×` refund on tie) + `Memo` back to the player's wallet, with one-tap **Solscan** links on the Result screen.

---

## Security: Zero Keys in the APK

No CoinGecko, Anthropic, or Solana private keys exist in the repository or inside `fracs-release.apk`:

- **Client proxy:** [lib/coingecko.ts](lib/coingecko.ts), [lib/chartExtract.ts](lib/chartExtract.ts), and [lib/solana.ts](lib/solana.ts) call `https://fracs-api.vercel.app/api/*`.
- **Server secrets:** `COINGECKO_API_KEY`, `ANTHROPIC_API_KEY`, and `TREASURY_SECRET_KEY` live exclusively in encrypted Vercel Production environment variables.
- **Audit command:**
  ```bash
  unzip -p fracs-release.apk assets/index.android.bundle | strings | grep -E "CG-|sk-ant-"
  # Returns 0 matches
  ```

---

## Setup & Local Build

### 1. Mobile App Environment

```bash
cp .env.example .env
# Fill in EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY
```

Apply `sql/schema.sql` in your Supabase SQL Editor to create `games` and `game_moves` with Realtime enabled.

### 2. Backend Proxy (`backend/`)

Deploy `backend/` to Vercel and set server-side secrets:
- `COINGECKO_API_KEY`
- `ANTHROPIC_API_KEY`
- `TREASURY_SECRET_KEY` (Devnet-only payout signer JSON byte array)

### 3. Build Signed Release APK Locally (Android / Seeker)

Place your Android release keystore outside the repository and reference it in `~/.gradle/gradle.properties`:

```properties
dappKeystorePath=/Users/<you>/.keystores/fracs-release.keystore
dappKeyAlias=fracs
dappKeystorePwd=<your-keystore-password>
dappKeyPwd=<your-key-password>
```

Build and verify:

```bash
npm install
npm run android:prebuild
npm run android:release
"$ANDROID_HOME"/build-tools/37.0.0/apksigner verify --print-certs android/app/build/outputs/apk/release/app-release.apk
```
