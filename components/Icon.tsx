import React from 'react'
import Svg, { Path, Circle, Rect, Line, Polyline, Polygon } from 'react-native-svg'

interface Props {
  name: keyof typeof icons
  size?: number
  color?: string
}

const icons = {
  wallet: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="6" width="20" height="14" rx="3" stroke={c} strokeWidth="1.5" />
      <Path d="M2 10h20" stroke={c} strokeWidth="1.5" />
      <Path d="M16 10v-2a4 4 0 0 0-8 0v2" stroke={c} strokeWidth="1.5" />
      <Circle cx="17" cy="15" r="1" fill={c} />
    </Svg>
  ),
  clipboard: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Rect x="8" y="2" width="8" height="4" rx="1" stroke={c} strokeWidth="1.5" />
      <Path d="M16 3h2a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h2" stroke={c} strokeWidth="1.5" />
    </Svg>
  ),
  link: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  ),
  nfc: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Rect x="5" y="2" width="14" height="20" rx="3" stroke={c} strokeWidth="1.5" />
      <Path d="M10 8c1.5 1 2 2.5 2 4s-.5 3-2 4" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Path d="M13 6c2.5 1.5 3.5 3.5 3.5 6s-1 4.5-3.5 6" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  ),
  chartCandle: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="8" width="4" height="8" rx="1" stroke={c} strokeWidth="1.5" />
      <Line x1="5" y1="4" x2="5" y2="8" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Line x1="5" y1="16" x2="5" y2="20" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Rect x="10" y="5" width="4" height="10" rx="1" stroke={c} strokeWidth="1.5" />
      <Line x1="12" y1="2" x2="12" y2="5" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Line x1="12" y1="15" x2="12" y2="19" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Rect x="17" y="9" width="4" height="7" rx="1" stroke={c} strokeWidth="1.5" />
      <Line x1="19" y1="5" x2="19" y2="9" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Line x1="19" y1="16" x2="19" y2="21" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  ),
  chevronRight: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M9 18l6-6-6-6" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  chevronLeft: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M15 18l-6-6 6-6" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  x: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M18 6L6 18M6 6l12 12" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  ),
  swords: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M14.5 17.5L3 6V3h3l11.5 11.5" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M13 19l6-6" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Path d="M16 16l4 4" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Path d="M9.5 6.5l-5 5 1.5 1.5 5-5" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M14.5 11.5l5-5-1.5-1.5-5 5" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  hourglass: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M5 2h14M5 22h14M17 2v4l-5 6 5 6v4M7 2v4l5 6-5 6v4" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  user: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="8" r="4" stroke={c} strokeWidth="1.5" />
      <Path d="M4 20c0-4 3.6-7 8-7s8 3 8 7" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  ),
  trophy: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M8 21h8M12 17v4" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Path d="M7 3H5a2 2 0 0 0-2 2v2c0 2.5 2 4.5 4 5" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Path d="M17 3h2a2 2 0 0 1 2 2v2c0 2.5-2 4.5-4 5" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Path d="M7 3h10v8a5 5 0 0 1-10 0V3z" stroke={c} strokeWidth="1.5" />
    </Svg>
  ),
  skull: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M12 2a9 9 0 0 1 9 9c0 3.5-2 6.5-5 8v3H8v-3c-3-1.5-5-4.5-5-8a9 9 0 0 1 9-9z" stroke={c} strokeWidth="1.5" />
      <Circle cx="9" cy="10" r="1.5" fill={c} />
      <Circle cx="15" cy="10" r="1.5" fill={c} />
      <Path d="M9 18v-2M12 18v-2M15 18v-2" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  ),
  handshake: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M20.42 4.58a5.4 5.4 0 0 0-7.65 0l-.77.78-.77-.78a5.4 5.4 0 0 0-7.65 7.65l1.06 1.06L12 21.23l7.36-7.95 1.06-1.05a5.4 5.4 0 0 0 0-7.65z" stroke={c} strokeWidth="1.5" strokeLinejoin="round" />
    </Svg>
  ),
  check: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M20 6L9 17l-5-5" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  xMark: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M18 6L6 18M6 6l12 12" stroke={c} strokeWidth="2" strokeLinecap="round" />
    </Svg>
  ),
  camera: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" stroke={c} strokeWidth="1.5" strokeLinejoin="round" />
      <Circle cx="12" cy="13" r="4" stroke={c} strokeWidth="1.5" />
    </Svg>
  ),
  upload: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Polyline points="17,8 12,3 7,8" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <Line x1="12" y1="3" x2="12" y2="15" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  ),
  arrowUp: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M12 19V5M5 12l7-7 7 7" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  arrowDown: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M12 5v14M19 12l-7 7-7-7" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  swap: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M7 16V4m0 0L3 8m4-4l4 4" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M17 8v12m0 0l4-4m-4 4l-4-4" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  settings: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="3" stroke={c} strokeWidth="1.5" />
      <Path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" stroke={c} strokeWidth="1.5" />
    </Svg>
  ),
  shield: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M12 2l8 3v6c0 5-4 9-8 11C8 20 4 16 4 11V5l8-3z" stroke={c} strokeWidth="1.5" strokeLinejoin="round" />
    </Svg>
  ),
  chevronUp: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M18 15l-6-6-6 6" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  chevronDown: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M6 9l6 6 6-6" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  bell: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M13.73 21a2 2 0 0 1-3.46 0" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  ),
  gamepad: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Rect x="2" y="6" width="20" height="12" rx="4" stroke={c} strokeWidth="1.5" />
      <Path d="M6 12h4M8 10v4" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Circle cx="15" cy="11" r="1" fill={c} />
      <Circle cx="17" cy="13" r="1" fill={c} />
    </Svg>
  ),
  clock: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={c} strokeWidth="1.5" />
      <Path d="M12 7v5l3 3" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  refresh: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M23 4v6h-6" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M1 20v-6h6" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <Path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  scan: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
      <Line x1="3" y1="12" x2="21" y2="12" stroke={c} strokeWidth="1.5" strokeLinecap="round" />
    </Svg>
  ),
  robot: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Rect x="4" y="7" width="16" height="12" rx="3" stroke={c} strokeWidth="1.6" />
      <Path d="M12 3v4M9 12h.01M15 12h.01M9.5 15.5h5" stroke={c} strokeWidth="1.6" strokeLinecap="round" />
      <Path d="M2 12h2M20 12h2" stroke={c} strokeWidth="1.6" strokeLinecap="round" />
    </Svg>
  ),
  externalLink: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Path d="M14 5h5v5M10 14L19 5M19 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5" stroke={c} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  checkCircle: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Circle cx="12" cy="12" r="9" stroke={c} strokeWidth="1.6" />
      <Path d="M8.5 12.5l2.3 2.3 4.7-5.1" stroke={c} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
  photo: (c: string) => (
    <Svg viewBox="0 0 24 24" fill="none">
      <Rect x="3" y="4" width="18" height="16" rx="3" stroke={c} strokeWidth="1.5" />
      <Circle cx="8.5" cy="9.5" r="1.5" fill={c} />
      <Path d="M21 15l-4.5-4.5a2 2 0 0 0-2.8 0L6 18" stroke={c} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  ),
}

export type IconName = keyof typeof icons

export default function Icon({ name, size = 24, color = '#fff' }: Props) {
  const render = icons[name]
  if (!render) return null
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      {/* delegate to inner svg by cloning with correct size */}
    </Svg>
  )
}

// Simpler direct export — avoids nested SVG issues
export function Ico({ name, size = 24, color = '#fff' }: Props) {
  const content = icons[name]?.(color)
  if (!content) return null
  return React.cloneElement(content, { width: size, height: size } as never)
}
