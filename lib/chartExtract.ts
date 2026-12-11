const ANTHROPIC_KEY = process.env.EXPO_PUBLIC_ANTHROPIC_KEY ?? ''

export interface ExtractedSeries {
  series: number[]
  coinHint?: string
  startDate?: string   // ISO date at left edge of chart (YYYY-MM-DD)
  endDate?: string     // ISO date at right edge of chart (YYYY-MM-DD)
  yTop?: string        // exact text of highest y-axis label, e.g. "400.00M" or "$0.042"
  yMid?: string        // exact text of middle y-axis label
  yBot?: string        // exact text of lowest y-axis label
}

export async function extractChartSeries(base64Image: string): Promise<ExtractedSeries> {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': ANTHROPIC_KEY,
      'anthropic-version': '2023-06-01',
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 400,
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'image',
              source: { type: 'base64', media_type: 'image/jpeg', data: base64Image },
            },
            {
              type: 'text',
              text: `Analyze this price chart carefully. Respond ONLY with valid JSON, no markdown, no extra text:
{
  "series": [30 numbers from 0.0 to 1.0, left to right at equal time intervals. 0.0=lowest price visible, 1.0=highest price visible. IMPORTANT: if there is a sharp spike, make sure the spike value is 1.0 and surrounding values accurately reflect the rapid rise and fall — do NOT smooth out spikes],
  "coinHint": "TICKER symbol or null",
  "startDate": "YYYY-MM-DD or null (date shown at LEFT edge of x-axis)",
  "endDate": "YYYY-MM-DD or null (date shown at RIGHT edge of x-axis)",
  "yTop": "exact text of the HIGHEST y-axis label shown, e.g. '400.00M' or '$0.042' or null",
  "yMid": "exact text of a MIDDLE y-axis label shown, or null",
  "yBot": "exact text of the LOWEST y-axis label shown, e.g. '0' or '100.00M' or null"
}`,
            },
          ],
        },
      ],
    }),
  })

  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as { error?: { message?: string } }
    throw new Error(`Anthropic ${res.status}: ${body?.error?.message ?? 'unknown error'} (key set: ${!!ANTHROPIC_KEY})`)
  }

  const data = await res.json() as { content: Array<{ type: string; text: string }> }
  const text = data.content.find((c) => c.type === 'text')?.text ?? ''

  try {
    const clean = text.trim().replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '').trim()
    const parsed = JSON.parse(clean) as {
      series: number[]
      coinHint?: string
      startDate?: string
      endDate?: string
      yTop?: string
      yMid?: string
      yBot?: string
    }
    const series = parsed.series.slice(0, 30).map((v) => Math.max(0, Math.min(1, Number(v))))
    return {
      series,
      coinHint: parsed.coinHint ?? undefined,
      startDate: parsed.startDate ?? undefined,
      endDate: parsed.endDate ?? undefined,
      yTop: parsed.yTop ?? undefined,
      yMid: parsed.yMid ?? undefined,
      yBot: parsed.yBot ?? undefined,
    }
  } catch {
    throw new Error(`Parse failed. Got: ${text.slice(0, 120)}`)
  }
}
