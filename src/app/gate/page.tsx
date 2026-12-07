'use client'

// /gate - open the yard gate from the driver's phone.
//
// Pressing the button asks the phone for a fresh GPS fix and sends it to
// /api/gate. kpi only opens the gate when it can VERIFY the driver is within
// 1 mile of the yard; no location, an old fix or an imprecise one all keep the
// gate closed (and the attempt is still logged). The open/closed shown is
// kpi's best guess from the gate's schedule (there is no position sensor).
// Identity = sx_driver cookie (middleware-gated).

import { useCallback, useEffect, useState } from 'react'
import styles from '../docs/page.module.css'
import DriverBadge from '@/components/DriverBadge'
import { GATE_ENABLED } from '@/lib/gate-flag'

type Result = { ok: boolean; message: string; reason?: string | null; distanceMiles?: number | null }
type Status = { state: 'open' | 'closed'; basis?: string; detail?: string }
type Fix = { lat: number; lng: number; accuracy: number; positionAt: number }

const GEO_ERRORS: Record<number, string> = { 1: 'permission_denied', 2: 'position_unavailable', 3: 'timeout' }

/** One fresh, high-accuracy fix. Never a cached position. */
function getFix(): Promise<{ fix: Fix } | { geoError: string }> {
  return new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return resolve({ geoError: 'unsupported' })
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ fix: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, positionAt: p.timestamp } }),
      (e) => resolve({ geoError: GEO_ERRORS[e.code] ?? 'unknown' }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 },
    )
  })
}

export default function GatePage() {
  const [phase, setPhase] = useState<'idle' | 'locating' | 'sending'>('idle')
  const [result, setResult] = useState<Result | null>(null)
  const [status, setStatus] = useState<Status | null>(null)

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/gate', { cache: 'no-store' })
      const j = await r.json()
      const st = j?.status
      setStatus(st && (st.state === 'open' || st.state === 'closed') && typeof st.detail === 'string' ? st : null)
    } catch { /* keep the last one */ }
  }, [])
  // Gate button is switched off: send anyone with an old link back home.
  useEffect(() => {
    if (!GATE_ENABLED) window.location.replace('/')
  }, [])
  useEffect(() => {
    if (!GATE_ENABLED) return
    void loadStatus()
    const t = setInterval(() => void loadStatus(), 30000)
    return () => clearInterval(t)
  }, [loadStatus])

  const open = async () => {
    if (phase !== 'idle') return
    setResult(null)
    setPhase('locating')
    const got = await getFix()
    setPhase('sending')
    try {
      const r = await fetch('/api/gate', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        // No fix still goes to the server so the attempt is logged - it is
        // refused there. The gate never opens without a verified location.
        body: JSON.stringify('fix' in got ? got.fix : { geoError: got.geoError }),
      })
      const j = (await r.json()) as Result
      setResult({ ...j, ok: j?.ok === true, message: j?.message || 'Something went wrong. Use the keypad.' })
    } catch {
      setResult({ ok: false, message: 'No connection. Use the keypad.' })
    } finally {
      setPhase('idle')
      void loadStatus()
    }
  }

  const busy = phase !== 'idle'

  if (!GATE_ENABLED) return null

  return (
    <div className={styles.app}>
      <div style={{ height: 4, background: 'var(--red)', flexShrink: 0 }} />
      <div className={styles.topBar}>
        <a href="/" className={styles.backPill}>← Back</a>
        <div style={{ marginLeft: 'auto' }}><DriverBadge /></div>
      </div>

      <h1 className={styles.screenTitle}>Yard Gate</h1>
      <p className={styles.screenSubtitle}>1121 W 2100 S · Salt Lake City</p>

      {status && (
        <section className={styles.section}>
          <div className={styles.card} style={{ textAlign: 'center', borderLeft: `4px solid ${status.state === 'open' ? 'var(--red)' : 'var(--green)'}` }}>
            <p style={{ fontSize: 12, color: 'var(--mute)', letterSpacing: 0.4, textTransform: 'uppercase' }}>Gate right now{status.basis === 'myq' ? '' : ' (best guess)'}</p>
            <p style={{ fontSize: 30, fontWeight: 700, color: 'var(--ink)', lineHeight: 1.15 }}>{status.state === 'open' ? 'OPEN' : 'CLOSED'}</p>
            <p style={{ fontSize: 13, color: 'var(--mute)' }}>{status.detail}</p>
          </div>
        </section>
      )}

      <section className={styles.section}>
        <button className={styles.submitBtn} onClick={open} disabled={busy} style={{ padding: '26px 20px', fontSize: 20 }}>
          {phase === 'locating' ? 'Checking your location…' : phase === 'sending' ? 'Opening…' : 'Open Gate'}
        </button>
        <p style={{ fontSize: 12, color: 'var(--mute)', marginTop: 10, lineHeight: 1.5, textAlign: 'center' }}>
          You have to be within 1 mile of the yard. Your phone will ask for your location. It is only checked when you press the button.
        </p>
      </section>

      {result && (
        <section className={styles.section}>
          <div className={styles.card} style={{ borderLeft: `4px solid ${result.ok ? 'var(--green)' : 'var(--red)'}` }}>
            <p style={{ fontSize: 15, fontWeight: 600, color: 'var(--ink)' }}>{result.ok ? 'Gate is opening.' : 'Gate not opened.'}</p>
            {!result.ok && <p style={{ fontSize: 14, color: 'var(--ink)', lineHeight: 1.45 }}>{result.message}</p>}
            {!result.ok && result.reason === 'outside_geofence' && typeof result.distanceMiles === 'number' && (
              <p style={{ fontSize: 13, color: 'var(--mute)' }}>Your phone shows you about {result.distanceMiles.toFixed(1)} miles from the yard.</p>
            )}
            {result.ok && <p style={{ fontSize: 13, color: 'var(--mute)' }}>It closes on its own after you pull through.</p>}
          </div>
        </section>
      )}

      <div style={{ height: 24 }} />
    </div>
  )
}
