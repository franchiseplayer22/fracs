import React, { useEffect, useRef, useState } from 'react'
import {
  Modal, View, Text, Pressable, StyleSheet,
  Dimensions, Linking, ActivityIndicator,
} from 'react-native'
import { WebView } from 'react-native-webview'
import type { SolanaTrendingPool } from '../lib/coingecko'
import { Ico } from './Icon'

const { width: SW, height: SH } = Dimensions.get('window')
const API_BASE = (process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://fracs-api.vercel.app').replace(/\/$/, '')

const IV_OPTS = [
  { label: '5m', value: '5m' },
  { label: '15m', value: '15m' },
  { label: '1h', value: '1h' },
  { label: '4h', value: '4h' },
  { label: '1D', value: '1d' },
] as const

type PoolInterval = (typeof IV_OPTS)[number]['value']

function formatPriceUsd(raw: string): string {
  const n = Number(raw)
  if (!Number.isFinite(n) || n <= 0) return '$0.00'
  if (n >= 1000) return `$${n.toLocaleString('en-US', { maximumFractionDigits: 2 })}`
  if (n >= 1) return `$${n.toFixed(3)}`
  if (n >= 0.01) return `$${n.toFixed(4)}`
  if (n >= 0.0001) return `$${n.toFixed(6)}`
  return `$${n.toExponential(2)}`
}

function formatCompactUsd(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '—'
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`
  return `$${n.toFixed(0)}`
}

function buildPoolChartHtml(poolAddress: string) {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>
  *{margin:0;padding:0;box-sizing:border-box}
  body{background:#000;overflow:hidden}
  #chart{position:absolute;top:0;left:0;right:0;bottom:0}
  #spin{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#000;z-index:20}
  .dot{width:20px;height:20px;border:2px solid #222;border-top-color:#e4e4e7;border-radius:50%;animation:sp .7s linear infinite}
  @keyframes sp{to{transform:rotate(360deg)}}
  #ohlc{position:absolute;top:6px;left:8px;display:flex;gap:6px;font-size:10px;font-family:system-ui,sans-serif;z-index:5;pointer-events:none}
  #empty{position:absolute;inset:0;display:none;align-items:center;justify-content:center;color:#636366;font-size:12px;font-family:system-ui,sans-serif}
</style>
</head>
<body>
<div id="ohlc"></div>
<div id="chart"></div>
<div id="spin"><div class="dot"></div></div>
<div id="empty">No candles available for this timeframe</div>
<script src="https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js"></script>
<script>
const API_BASE = "${API_BASE}";
const POOL_ADDR = "${poolAddress}";
const UP   = '#e4e4e7';
const DOWN = '#3b82f6';

let chart, candleSeries;

const IV_MAP = {
  '5m':  { tf: 'minute', agg: 5,  limit: 80 },
  '15m': { tf: 'minute', agg: 15, limit: 80 },
  '1h':  { tf: 'hour',   agg: 1,  limit: 80 },
  '4h':  { tf: 'hour',   agg: 4,  limit: 80 },
  '1d':  { tf: 'day',    agg: 1,  limit: 60 },
};

function fmt(p){
  if(!isFinite(p)||p<=0) return '—';
  if(p>=1000) return p.toLocaleString('en-US',{maximumFractionDigits:2});
  if(p>=1)    return p.toFixed(3);
  if(p>=0.01) return p.toFixed(4);
  return p.toFixed(6);
}

function initChart(){
  const el = document.getElementById('chart');
  chart = LightweightCharts.createChart(el, {
    width:  el.offsetWidth  || window.innerWidth,
    height: el.offsetHeight || window.innerHeight,
    layout: { background:{ type:'solid', color:'#000' }, textColor:'#52525b', fontSize:11 },
    grid: { vertLines:{ color:'rgba(255,255,255,0.03)' }, horzLines:{ color:'rgba(255,255,255,0.03)' } },
    crosshair: { mode: 1 },
    rightPriceScale: { borderColor:'rgba(255,255,255,0.08)', scaleMargins:{ top:0.1, bottom:0.1 } },
    timeScale: {
      borderColor:'rgba(255,255,255,0.08)', timeVisible:true, secondsVisible:false,
      rightOffset:4, barSpacing:7, minBarSpacing:2,
    },
    handleScroll: { mouseWheel:false, pressedMouseMove:true, horzTouchDrag:true, vertTouchDrag:false },
    handleScale: { pinch:true, mouseWheel:false, axisPressedMouseMove:{ time:true, price:true } },
  });

  candleSeries = chart.addCandlestickSeries({
    upColor:UP, downColor:DOWN,
    borderUpColor:UP, borderDownColor:DOWN,
    wickUpColor:UP, wickDownColor:DOWN,
    priceLineVisible:true, lastValueVisible:true,
    priceFormat: { type:'price', precision:6, minMove:0.000001 },
  });

  chart.subscribeCrosshairMove(param => {
    const ohlc = document.getElementById('ohlc');
    if(!param.time || !param.seriesData){ ohlc.innerHTML=''; return; }
    const d = param.seriesData.get(candleSeries);
    if(!d) return;
    const color = d.close >= d.open ? UP : DOWN;
    ohlc.innerHTML = \`
      <span style="color:#71717a">O <span style="color:#e4e4e7">\${fmt(d.open)}</span></span>
      <span style="color:#71717a">H <span style="color:\${UP}">\${fmt(d.high)}</span></span>
      <span style="color:#71717a">L <span style="color:\${DOWN}">\${fmt(d.low)}</span></span>
      <span style="color:#71717a">C <span style="color:\${color}">\${fmt(d.close)}</span></span>
    \`;
  });

  new ResizeObserver(()=>{
    if(el.offsetWidth>0) chart.applyOptions({ width:el.offsetWidth, height:el.offsetHeight });
  }).observe(el);
}

async function loadInterval(iv){
  document.getElementById('spin').style.display = 'flex';
  document.getElementById('empty').style.display = 'none';
  if(!chart) initChart();

  const cfg = IV_MAP[iv] || IV_MAP['5m'];
  const qs = new URLSearchParams({
    path: '/onchain/networks/solana/pools/' + encodeURIComponent(POOL_ADDR) + '/ohlcv/' + cfg.tf,
    aggregate: String(cfg.agg),
    limit: String(cfg.limit),
  });

  try {
    const r = await fetch(API_BASE + '/api/coingecko?' + qs.toString());
    if(!r.ok) throw 0;
    const json = await r.json();
    const list = (json && json.data && json.data.attributes && json.data.attributes.ohlcv_list) || [];
    const byTime = new Map();
    for (const row of list) {
      const time = Math.floor(Number(row[0]));
      const open = parseFloat(row[1]);
      const high = parseFloat(row[2]);
      const low  = parseFloat(row[3]);
      const close = parseFloat(row[4]);
      if (isFinite(open) && isFinite(close) && high >= low && time > 0) {
        byTime.set(time, { time, open, high, low, close });
      }
    }
    const candles = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    document.getElementById('spin').style.display = 'none';
    if (!candles.length) {
      document.getElementById('empty').style.display = 'flex';
      return;
    }
    const lastPrice = candles[candles.length - 1].close;
    const prec = lastPrice >= 100 ? 2 : lastPrice >= 1 ? 3 : lastPrice >= 0.01 ? 4 : 6;
    candleSeries.applyOptions({
      priceFormat: { type:'price', precision:prec, minMove: Math.pow(10, -prec) },
    });
    candleSeries.setData(candles);
    chart.timeScale().fitContent();
  } catch {
    document.getElementById('spin').style.display = 'none';
    document.getElementById('empty').style.display = 'flex';
  }
}
</script>
</body>
</html>`
}

interface Props {
  pool: SolanaTrendingPool | null
  potSol: number
  busy?: boolean
  onClose: () => void
  onWager: (pool: SolanaTrendingPool) => void
}

export default function PoolDrawerModal({
  pool,
  potSol,
  busy = false,
  onClose,
  onWager,
}: Props) {
  const [interval, setInterval] = useState<PoolInterval>('5m')
  const webRef = useRef<any>(null)
  const readyRef = useRef(false)

  useEffect(() => {
    setInterval('5m')
    readyRef.current = false
  }, [pool?.poolAddress])

  useEffect(() => {
    if (!readyRef.current || !pool) return
    webRef.current?.injectJavaScript(`loadInterval('${interval}'); true;`)
  }, [interval, pool])

  if (!pool) return null

  const up = pool.change24h >= 0
  const CHART_H = Math.round(SH * 0.36)
  const tradeUrl = pool.baseTokenAddress
    ? `https://jup.ag/swap/SOL-${pool.baseTokenAddress}`
    : `https://www.geckoterminal.com/solana/pools/${pool.poolAddress}`

  return (
    <Modal animationType="slide" transparent visible statusBarTranslucent onRequestClose={onClose}>
      <View style={mm.overlay}>
        <Pressable style={mm.backdrop} onPress={onClose} />
        <View style={mm.sheet}>
          <View style={mm.handle} />

          {/* Header — matches MatchModal 1:1 */}
          <View style={mm.head}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 }}>
              <View style={mm.iconBadge}>
                <Text style={mm.iconBadgeTxt}>{pool.name.slice(0, 2).toUpperCase()}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={mm.coin} numberOfLines={1}>{pool.name}</Text>
                <Text style={mm.meta} numberOfLines={1}>
                  {pool.pairName} · {pool.dexName}
                </Text>
              </View>
            </View>
            <Pressable style={mm.closeBtn} onPress={onClose} hitSlop={8}>
              <Ico name="x" size={18} color="#fff" />
            </Pressable>
          </View>

          {/* Segmented interval pills — matches MatchModal 1:1 */}
          <View style={mm.intervals}>
            {IV_OPTS.map(({ label, value }) => (
              <Pressable
                key={value}
                style={[mm.ivBtn, interval === value && mm.ivBtnOn]}
                onPress={() => setInterval(value)}
              >
                <Text style={[mm.ivTxt, interval === value && mm.ivTxtOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>

          {/* Live CoinGecko Onchain candlestick chart */}
          <View style={{ width: SW, height: CHART_H, backgroundColor: '#000' }}>
            <WebView
              key={pool.poolAddress}
              ref={webRef}
              source={{ html: buildPoolChartHtml(pool.poolAddress) }}
              style={{ flex: 1, backgroundColor: '#000' }}
              originWhitelist={['*']}
              javaScriptEnabled
              domStorageEnabled
              scrollEnabled={false}
              bounces={false}
              overScrollMode="never"
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              onLoadEnd={() => {
                readyRef.current = true
                webRef.current?.injectJavaScript(`loadInterval('${interval}'); true;`)
              }}
            />
          </View>

          {/* Stats card — matches MatchModal 1:1 */}
          <View style={mm.statsSection}>
            <View style={mm.statRowItem}>
              <Text style={mm.statRowLabel}>Live price</Text>
              <Text style={mm.statRowValue}>{formatPriceUsd(pool.priceUsd)}</Text>
            </View>
            <View style={mm.statSep} />
            <View style={mm.statRowItem}>
              <Text style={mm.statRowLabel}>24h change</Text>
              <Text style={[mm.statRowValue, { color: up ? '#30d158' : '#ff453a' }]}>
                {up ? '▲' : '▼'} {Math.abs(pool.change24h).toFixed(2)}%
              </Text>
            </View>
            <View style={mm.statSep} />
            <View style={mm.statRowItem}>
              <Text style={mm.statRowLabel}>Liquidity · 24h vol</Text>
              <Text style={mm.statRowValue}>
                {formatCompactUsd(pool.liquidityUsd)} · {formatCompactUsd(pool.volume24hUsd)}
              </Text>
            </View>
          </View>

          {/* Action pills: Wager SOL + Trade on Jupiter */}
          <Pressable
            style={[mm.primaryBtn, busy && { opacity: 0.7 }]}
            onPress={() => onWager(pool)}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#000" />
            ) : (
              <Text style={mm.primaryBtnTxt}>Wager {potSol} SOL on this chart</Text>
            )}
          </Pressable>

          <Pressable
            style={mm.secondaryBtn}
            onPress={() => Linking.openURL(tradeUrl)}
          >
            <Text style={mm.secondaryBtnTxt}>
              {pool.baseTokenAddress ? `Trade ${pool.name} on Jupiter` : 'View pool on GeckoTerminal'}
            </Text>
            <Ico name="externalLink" size={14} color="#fff" />
          </Pressable>

          <Text style={mm.attrib}>Live Solana DEX OHLCV · Data by CoinGecko</Text>
        </View>
      </View>
    </Modal>
  )
}

const mm = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  backdrop: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  sheet: {
    backgroundColor: '#1c1c1e',
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    paddingBottom: 28,
  },
  handle: {
    width: 32, height: 4, borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.12)',
    alignSelf: 'center', marginTop: 10, marginBottom: 2,
  },
  head: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 18, paddingVertical: 10, gap: 10,
  },
  iconBadge: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: '#2c2c2e',
    alignItems: 'center', justifyContent: 'center',
  },
  iconBadgeTxt: { color: '#fff', fontSize: 12, fontWeight: '700' },
  coin: { color: '#fff', fontSize: 19, fontWeight: '700', letterSpacing: -0.3 },
  meta: { color: 'rgba(255,255,255,0.4)', fontSize: 11, marginTop: 2 },
  closeBtn: {
    width: 34, height: 34, borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center', justifyContent: 'center',
  },

  intervals: {
    flexDirection: 'row', marginHorizontal: 14, marginBottom: 8,
    backgroundColor: '#2c2c2e', borderRadius: 9, padding: 2,
  },
  ivBtn: {
    flex: 1, height: 28, borderRadius: 7,
    alignItems: 'center', justifyContent: 'center',
  },
  ivBtnOn: { backgroundColor: '#636366' },
  ivTxt: { color: 'rgba(255,255,255,0.4)', fontSize: 13, fontWeight: '500' },
  ivTxtOn: { color: '#fff', fontWeight: '600' },

  statsSection: {
    marginHorizontal: 16, marginTop: 12,
    backgroundColor: '#2c2c2e', borderRadius: 14,
    overflow: 'hidden',
  },
  statRowItem: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 12,
  },
  statSep: { height: 1, backgroundColor: '#38383a', marginLeft: 16 },
  statRowLabel: { color: 'rgba(255,255,255,0.55)', fontSize: 14 },
  statRowValue: { color: '#fff', fontSize: 15, fontWeight: '600' },

  primaryBtn: {
    marginHorizontal: 16, marginTop: 12,
    height: 50, borderRadius: 25,
    backgroundColor: '#fff',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  primaryBtnTxt: { color: '#000', fontSize: 15, fontWeight: '600' },

  secondaryBtn: {
    marginHorizontal: 16, marginTop: 8,
    height: 46, borderRadius: 23,
    backgroundColor: '#2c2c2e',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
  },
  secondaryBtnTxt: { color: '#fff', fontSize: 14, fontWeight: '500' },

  attrib: {
    color: 'rgba(255,255,255,0.32)',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 10,
  },
})
