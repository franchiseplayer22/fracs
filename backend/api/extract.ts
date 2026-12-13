import type { VercelRequest, VercelResponse } from '@vercel/node'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'content-type')
  if (req.method === 'OPTIONS') return res.status(204).end()
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const apiKey = process.env.ANTHROPIC_API_KEY?.trim()
  if (!apiKey) {
    return res.status(500).json({ error: 'Anthropic key not configured on server' })
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
  const base64Image = body?.base64Image
  if (!base64Image || typeof base64Image !== 'string') {
    return res.status(400).json({ error: 'Missing base64Image' })
  }

  const upstream = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': apiKey,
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

  if (!upstream.ok) {
    const errBody = await upstream.json().catch(() => ({})) as { error?: { message?: string } }
    return res.status(upstream.status).json({
      error: `Chart vision error (${upstream.status}): ${errBody?.error?.message ?? 'unknown'}`,
    })
  }

  const data = await upstream.json() as { content: Array<{ type: string; text: string }> }
  const text = data.content.find((c) => c.type === 'text')?.text ?? ''

  try {
    const clean = text.trim().replace(/^```[a-z]*\n?/i, '').replace(/\n?```$/i, '').trim()
    const parsed = JSON.parse(clean) as {
      series: number[]
      coinHint?: string | null
      startDate?: string | null
      endDate?: string | null
      yTop?: string | null
      yMid?: string | null
      yBot?: string | null
    }
    const series = parsed.series.slice(0, 30).map((v) => Math.max(0, Math.min(1, Number(v))))
    return res.status(200).json({
      series,
      coinHint: parsed.coinHint ?? undefined,
      startDate: parsed.startDate ?? undefined,
      endDate: parsed.endDate ?? undefined,
      yTop: parsed.yTop ?? undefined,
      yMid: parsed.yMid ?? undefined,
      yBot: parsed.yBot ?? undefined,
    })
  } catch {
    return res.status(502).json({ error: `Failed to parse chart series: ${text.slice(0, 120)}` })
  }
}
