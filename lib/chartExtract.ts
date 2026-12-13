const API_BASE = (process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://fracs-api.vercel.app').replace(/\/$/, '')

export interface ExtractedSeries {
  series: number[]
  coinHint?: string
  startDate?: string   // ISO date at left edge of chart (YYYY-MM-DD)
  endDate?: string     // ISO date at right edge of chart (YYYY-MM-DD)
  yTop?: string        // exact text of highest y-axis label, e.g. "400.00M" or "$0.042"
  yMid?: string        // exact text of middle y-axis label
  yBot?: string        // exact text of lowest y-axis label
}

/**
 * Extracts normalized price series & chart metadata via the Fracs backend proxy
 * so no Anthropic API key is bundled in the Android APK.
 */
export async function extractChartSeries(base64Image: string): Promise<ExtractedSeries> {
  const res = await fetch(`${API_BASE}/api/extract`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ base64Image }),
  })

  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { error?: string }
    throw new Error(body?.error ?? `Chart extraction failed (${res.status})`)
  }

  return (await res.json()) as ExtractedSeries
}
