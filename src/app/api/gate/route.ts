// src/app/api/gate/route.ts
//
// Yard gate. The driver's phone talks ONLY to this route; this route talks to
// kpi (/api/driver-login/gate), which checks the roster and the 1-mile
// geofence, pulses the gate relay and logs every attempt.
//
// Identity comes ONLY from the sx_driver cookie (never the body). The shared
// secret GATE_PROXY_SECRET (same value on the kpi Vercel project) is added
// here, server-side, so kpi's gate endpoint cannot be called from anywhere
// else. With the secret unset the gate cannot be opened - fail closed.
//
//   GET  -> { ok, status: { state: 'open'|'closed'|'unknown', ... } }
//   POST { lat, lng, accuracy, positionAt, geoError? }
//        -> { ok, result, reason, message, distanceMiles, status }

import { NextRequest, NextResponse } from 'next/server'
import { DRIVER_COOKIE, kpiBaseUrl, parseDriverCookieValue } from '@/lib/driver-auth'
import { GATE_ENABLED } from '@/lib/gate-flag'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

const KEYPAD = 'Use the keypad.'

function secret(): string | null {
  const s = (process.env.GATE_PROXY_SECRET || '').trim()
  return s.length >= 16 ? s : null
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export async function GET(req: NextRequest) {
  const driver = parseDriverCookieValue(req.cookies.get(DRIVER_COOKIE)?.value)
  if (!driver) return NextResponse.json({ ok: false, status: null }, { status: 401 })
  const key = secret()
  if (!key) return NextResponse.json({ ok: true, status: null })
  try {
    const r = await fetch(`${kpiBaseUrl()}/api/driver-login/gate`, {
      headers: { 'x-gate-secret': key },
      cache: 'no-store',
      signal: AbortSignal.timeout(12000),
    })
    const j = await r.json().catch(() => null)
    return NextResponse.json({ ok: true, status: r.ok && j?.status ? j.status : null })
  } catch {
    return NextResponse.json({ ok: true, status: null })
  }
}

export async function POST(req: NextRequest) {
  const driver = parseDriverCookieValue(req.cookies.get(DRIVER_COOKIE)?.value)
  if (!driver) return NextResponse.json({ ok: false, message: 'Please log in again.' }, { status: 401 })
  if (!GATE_ENABLED) return NextResponse.json({ ok: false, message: `The gate button is turned off for now. ${KEYPAD}` })
  const key = secret()
  if (!key) return NextResponse.json({ ok: false, message: `The gate button is not set up yet. ${KEYPAD}` })

  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
  try {
    const r = await fetch(`${kpiBaseUrl()}/api/driver-login/gate`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-gate-secret': key,
        // kpi rate-limits and logs by caller IP; pass the driver's.
        'x-forwarded-for': req.headers.get('x-forwarded-for') ?? '',
      },
      body: JSON.stringify({
        code: driver.code,
        lat: num(body.lat),
        lng: num(body.lng),
        accuracy: num(body.accuracy),
        positionAt: num(body.positionAt),
        geoError: typeof body.geoError === 'string' ? body.geoError.slice(0, 120) : null,
        userAgent: (req.headers.get('user-agent') ?? '').slice(0, 300),
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(25000),
    })
    const j = await r.json().catch(() => null)
    if (j && typeof j === 'object' && typeof j.message === 'string') return NextResponse.json(j)
    return NextResponse.json({ ok: false, message: `The gate did not respond. ${KEYPAD}` })
  } catch {
    return NextResponse.json({ ok: false, message: `Could not reach the gate. ${KEYPAD}` })
  }
}
