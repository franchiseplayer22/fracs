import React, { useRef, useEffect } from 'react'
import { View, StyleSheet } from 'react-native'
import { WebView } from 'react-native-webview'
import type { OHLCCandle } from '../lib/coingecko'

const API_BASE = (process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://fracs-api.vercel.app').replace(/\/$/, '')

interface Props {
  coinId?: string
  coinSymbol: string
  matchStart: number
  matchEnd: number
  width: number
  height: number
  interval?: string        // e.g. '1d', '4h', '1h', '5m'
  overlaySeries?: number[] // normalized 0-1 series to draw over matched window
  fallbackCandles?: OHLCCandle[]
}

function buildHtml(
  coinId: string,
  coinSymbol: string,
  matchStart: number,
  matchEnd: number,
  fallbackCandles: OHLCCandle[],
) {
  const safeFallback = JSON.stringify(
    fallbackCandles.map((c) => ({
      time: Math.floor(c.timestamp / 1000),
      open: c.open,
      high: c.high,
      low: c.low,
      close: c.close,
    })),
  )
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
</style>
</head>
<body>
<div id="ohlc"></div>
<div id="chart"></div>
<div id="spin"><div class="dot"></div></div>
<script src="https://unpkg.com/lightweight-charts@4.2.0/dist/lightweight-charts.standalone.production.js"></script>
<script>
const API_BASE    = "${API_BASE}";
const COIN_ID     = "${coinId}";
const COIN        = "${coinSymbol}";
const MATCH_START = ${matchStart};
const MATCH_END   = ${matchEnd};
const FALLBACK    = ${safeFallback};
const UP   = '#e4e4e7';
const DOWN = '#3b82f6';
const AMBER = 'rgba(251,191,36,0.9)';

let chart, candleSeries, overlaySeries = null, currentCandles = [], currentSeriesData = null;

// Map UI intervals to CoinGecko /coins/{id}/ohlc days granularity
const DAYS_BY_IV = { '1m': 1, '5m': 1, '15m': 1, '1h': 7, '4h': 30, '1d': 365 };

function fmt(p){
  if(!isFinite(p)||p<=0) return '—';
  if(p>=10000) return p.toLocaleString('en-US',{maximumFractionDigits:1});
  if(p>=1)     return p.toFixed(2);
  return p.toFixed(4);
}

async function fetchCoinGeckoOHLC(iv){
  const days = DAYS_BY_IV[iv] || 365;
  if (!COIN_ID) return FALLBACK;
  const qs = new URLSearchParams({
    path: '/coins/' + encodeURIComponent(COIN_ID) + '/ohlc',
    vs_currency: 'usd',
    days: String(days),
  });
  try {
    const r = await fetch(API_BASE + '/api/coingecko?' + qs.toString());
    if(!r.ok) throw 0;
    const raw = await r.json();
    if(!Array.isArray(raw)||raw.length<2) throw 0;
    const byTime = new Map();
    for (const row of raw) {
      const time = Math.floor(Number(row[0]) / 1000);
      const open = parseFloat(row[1]);
      const high = parseFloat(row[2]);
      const low  = parseFloat(row[3]);
      const close = parseFloat(row[4]);
      if (isFinite(open) && isFinite(close) && high >= low) {
        byTime.set(time, { time, open, high, low, close });
      }
    }
    const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
    return sorted.length >= 2 ? sorted : FALLBACK;
  } catch {
    return FALLBACK;
  }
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
    priceLineVisible:false, lastValueVisible:false,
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
  if(!chart) initChart();

  const candles = await fetchCoinGeckoOHLC(iv);
  currentCandles = candles;
  document.getElementById('spin').style.display = 'none';
  if(!candles.length) return;

  candleSeries.setData(candles);

  // "Match ends" marker
  const matchEndSec = Math.floor(MATCH_END / 1000);
  const nearest = candles.reduce((b,c) => Math.abs(c.time-matchEndSec)<Math.abs(b.time-matchEndSec)?c:b, candles[0]);
  candleSeries.setMarkers([{
    time: nearest.time, position:'aboveBar',
    color:'rgba(255,255,255,0.3)', shape:'arrowDown',
    text:'Match ends', size:1,
  }]);

  // Position to show matched window
  const matchStartSec = Math.floor(MATCH_START / 1000);
  const inWin = candles.filter(c => c.time >= matchStartSec && c.time <= matchEndSec);
  const pad = Math.max(5, Math.floor(inWin.length * 0.3));
  const fi = candles.findIndex(c => c.time >= matchStartSec);
  const li = candles.findIndex(c => c.time >= matchEndSec);
  if(fi >= 0 && li > fi) {
    chart.timeScale().setVisibleLogicalRange({
      from: Math.max(0, fi - pad),
      to:   Math.min(candles.length - 1, li + pad),
    });
  } else {
    const to = candles.length + 4;
    chart.timeScale().setVisibleLogicalRange({ from: Math.max(0, to-64), to });
  }

  // Redraw overlay if it was active
  const hadData = currentSeriesData;
  if(overlaySeries) {
    try{ chart.removeSeries(overlaySeries); }catch{}
    overlaySeries = null;
  }
  if(hadData) setOverlay(hadData);
}

function setOverlay(seriesData) {
  currentSeriesData = seriesData;
  if(overlaySeries) {
    try{ chart && chart.removeSeries(overlaySeries); }catch{}
    overlaySeries = null;
  }
  if(!seriesData || !seriesData.length || !currentCandles.length || !chart) return;

  const matchStartSec = Math.floor(MATCH_START / 1000);
  const matchEndSec   = Math.floor(MATCH_END   / 1000);
  const duration      = matchEndSec - matchStartSec;
  if(duration <= 0) return;

  // Price range from match window candles (fall back to full chart if window is empty)
  const win = currentCandles.filter(c => c.time >= matchStartSec && c.time <= matchEndSec);
  const ref = win.length >= 2 ? win : currentCandles;
  const lo    = Math.min(...ref.map(c => c.low));
  const hi    = Math.max(...ref.map(c => c.high));
  const range = (hi - lo) || lo * 0.01 || 1;

  const n = seriesData.length;
  // Generate n evenly-spaced time points across the full match duration.
  // This avoids the "2 points = straight line" bug that happens when candle
  // timestamps don't align with the CoinGecko match window boundaries.
  const seen = new Set();
  const pts = [];
  for(let i = 0; i < n; i++) {
    const t    = i / Math.max(1, n - 1);
    const time = Math.round(matchStartSec + t * duration);
    if(seen.has(time)) continue;
    seen.add(time);
    pts.push({ time, value: lo + seriesData[i] * range });
  }
  if(pts.length < 2) return;

  overlaySeries = chart.addLineSeries({
    color: AMBER, lineWidth: 2,
    priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false,
  });
  overlaySeries.setData(pts);
}
</script>
</body>
</html>`
}

export default function LiveCandleChart({
  coinId = '', coinSymbol, matchStart, matchEnd, width, height,
  interval = '1d', overlaySeries, fallbackCandles = [],
}: Props) {
  const webRef = useRef<any>(null)
  const html = buildHtml(coinId, coinSymbol, matchStart, matchEnd, fallbackCandles)
  const isFirst = useRef(true)

  // Initial load on WebView ready
  function onLoadEnd() {
    webRef.current?.injectJavaScript(`loadInterval('${interval}'); true;`)
    isFirst.current = false
  }

  // Interval changes after initial load
  useEffect(() => {
    if (isFirst.current) return
    webRef.current?.injectJavaScript(`loadInterval('${interval}'); true;`)
  }, [interval])

  // Overlay series changes
  useEffect(() => {
    const json = Array.isArray(overlaySeries) ? JSON.stringify(overlaySeries) : 'null'
    webRef.current?.injectJavaScript(`setOverlay(${json}); true;`)
  }, [overlaySeries])

  return (
    <View style={[s.wrap, { width, height }]}>
      <WebView
        ref={webRef}
        source={{ html }}
        style={s.web}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        scrollEnabled={false}
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        onLoadEnd={onLoadEnd}
      />
    </View>
  )
}

const s = StyleSheet.create({
  wrap: { position: 'relative', backgroundColor: '#000', overflow: 'hidden' },
  web: { flex: 1, backgroundColor: '#000' },
})
