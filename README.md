# Fracs

Mobile-first Solana chart-fractal matching and 1v1 SOL prediction game built for Solana Mobile / Seeker and powered by live CoinGecko OHLC data.

## Core Flow

1. **Scan & Fractal Match (`app/scan.tsx`)** — Capture or upload any price chart, extract its normalized trajectory, confirm the token via CoinGecko Search, and match against 365-day historical CoinGecko OHLC windows across top coins. Tap **Play These Fracs** to feed the matched historical fractals directly into a live 5-round wager match.
2. **P2P Matchmaking + 5-Second Solo-Judge Fallback (`app/queue.tsx`, `app/lobby/[code].tsx`)** — Real-time matchmaking via Supabase Realtime (`games` & `game_moves`). If no second human joins within **5 seconds**, the lobby automatically matches against a solo-wager bot running the exact same live CoinGecko data and real SOL on-chain entry/settlement path.
3. **Solana MWA / Seed Vault End-to-End (`lib/solana.ts`)** — Connects via Mobile Wallet Adapter (`@wallet-ui/react-native-kit` + `@solana/kit`), displays live Devnet SOL balance, signs a real SOL stake transfer + Memo transaction to enter a match, and signs an on-chain settlement transaction post-match with one-tap **Solscan** verification links.
4. **Clean Lifecycle Reset** — Match state resets cleanly on cold launch, exit, and Play Again so consecutive matches never carry stale rounds or scores.

## CoinGecko API Endpoints Used

All market discovery, token search, and historical OHLC data in `lib/coingecko.ts` and `lib/fractalMatch.ts` are powered by live CoinGecko API v3 calls (with automatic 429/5xx exponential backoff, in-memory OHLC caching, and Pro -> Demo/Public fallback):

| Endpoint | Used For |
| --- | --- |
| `GET /api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page={limit}&page=1&sparkline=false` | Loads top coins by market cap and coin icons for fractal scanning (`limit=50`) and active game rounds (`limit=100`). |
| `GET /api/v3/search?query={query}` | Powers live ticker disambiguation and icon lookup on the chart scan confirmation screen. |
| `GET /api/v3/coins/{id}/ohlc?vs_currency=usd&days={days}` | Fetches live `1`-day (`30m`), `7`-day (`4h`), and `365`-day (`1D`) OHLC candles that directly drive both the 50-coin fractal matching engine and the animated price-to-beat rounds in the main game loop. |

## Environment Setup

Copy `.env.example` to `.env` and fill in your credentials:

```bash
cp .env.example .env
```

Apply `sql/schema.sql` in your Supabase SQL Editor to create the `games` and `game_moves` tables with Realtime enabled.

## Building a Signed Release APK Locally (Android / Seeker)

MWA requires a native Android build (Expo Go does not bundle MWA native modules). Local Gradle builds are unlimited and require zero EAS build quota.

### 1. Local Signing Config

Signing credentials live **outside** the repository in `~/.gradle/gradle.properties` (automatically picked up by `plugins/withReleaseSigning.js` on every `expo prebuild`):

```properties
dappKeystorePath=/Users/<you>/.keystores/fracs-release.keystore
dappKeyAlias=fracs
dappKeystorePwd=<your-keystore-password>
dappKeyPwd=<your-key-password>
```

### 2. Prebuild & Compile Signed Release APK

```bash
npm run android:prebuild
npm run android:release
```

Output APK: `android/app/build/outputs/apk/release/app-release.apk`

### 3. Verify APK Signature

```bash
"$ANDROID_HOME"/build-tools/<version>/apksigner verify --print-certs \
  android/app/build/outputs/apk/release/app-release.apk
```

Confirm the printed certificate DN is your release identity (not `CN=Android Debug`).

### Verification Commands

```bash
npx tsc --noEmit
npx expo lint
npx expo-doctor
```
