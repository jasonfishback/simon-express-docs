'use client'

// /gate - open the yard gate from the driver's phone.
//
// Pressing the button asks the phone for a fresh GPS fix and sends it to
// /api/gate. kpi only opens the gate when it can VERIFY the driver is within
// 1 mile of the yard; no location, an old fix or an imprecise one all keep the
// gate closed (and the attempt is still logged). The page also shows whether
// the gate is open or closed right now. Identity = sx_driver cookie
// (middleware-gated).

import { useCallback, useEffect, useRef, useState } from 'react'
import styles from '../docs/page.module.css'
import DriverBadge from '@/components/DriverBadge'

type GateState = 'open' | 'closed' | 'unknown'
type Status = { state: GateState; online: boolean | null; checkedAt: string; note: string | null }
type Result = { ok: boolean; message: string; reason?: string | null; distanceMiles?: number | null; status?: Status | null }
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

const STATE_UI: Record<GateState, { label: string; color: string; bg: string; sub: string }> = {
  open: { label: 'Open', color: 'var(--green-deep)', bg: 'rgba(22,163,74,0.12)', sub: 'The gate is open.' },
  closed: { label: 'Closed', color: 'var(--red-dark)', bg: 'rgba(215,25,32,0.10)', sub: 'The gate is closed.' },
  unknown: { label: 'Unknown', color: 'var(--mute)', bg: 'var(--paper-warm)', sub: 'Gate status is not available right now.' },
}

export default function GatePage() {
  const [status, setStatus] = useState<Status | null>(null)
  const [statusLoaded, setStatusLoaded] = useState(false)
  const [phase, setPhase] = useState<'idle' | 'locating' | 'sending'>('idle')
  const [result, setResult] = useState<Result | null>(null)
  const fastUntil = useRef(0)

  const loadStatus = useCallback(async () => {
    try {
      const r = await fetch('/api/gate', { cache: 'no-store' })
      const j = await r.json()
      setStatus(j?.status ?? null)
    } catch {
      setStatus(null)
    } finally {
      setStatusLoaded(true)
    }
  }, [])

  // Status refresh: every 10s while the page is in front, every 3s for the
  // minute after an open so the driver sees it move.
  useEffect(() => {
    loadStatus()
    let last = Date.now()
    const t = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      const every = Date.now() < fastUntil.current ? 3000 : 10000
      if (Date.now() - last >= every) { last = Date.now(); loadStatus() }
    }, 1000)
    const onVis = () => { if (document.visibilityState === 'visible') { last = Date.now(); loadStatus() } }
    document.addEventListener('visibilitychange', onVis)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', onVis) }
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
      if (j?.status) setStatus(j.status)
      if (j?.ok === true) fastUntil.current = Date.now() + 60000
    } catch {
      setResult({ ok: false, message: 'No connection. Use the keypad.' })
    } finally {
      setPhase('idle')
    }
  }

  const ui = STATE_UI[status?.state ?? 'unknown']
  const busy = phase !== 'idle'

  return (
    <div className={styles.app}>
      <div style={{ height: 4, background: 'var(--red)', flexShrink: 0 }} />
      <div className={styles.topBar}>
        <a href="/" className={styles.backPill}>← Back</a>
        <div style={{ marginLeft: 'auto' }}><DriverBadge /></div>
      </div>

      <h1 className={styles.screenTitle}>Yard Gate</h1>
      <p className={styles.screenSubtitle}>1121 W 2100 S · Salt Lake City</p>

      <section className={styles.section}>
        <p className={styles.sectionLabel}>Gate right now</p>
        <div className={styles.card} style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
          <span style={{
            fontFamily: 'var(--display)', fontSize: 20, fontWeight: 600, letterSpacing: '0.08em', textTransform: 'uppercase',
            padding: '8px 16px', borderRadius: 'var(--r-pill)', color: ui.color, background: ui.bg, whiteSpace: 'nowrap',
          }}>
            {statusLoaded ? ui.label : '…'}
          </span>
          <span style={{ fontSize: 13, color: 'var(--mute)', lineHeight: 1.4 }}>
            {statusLoaded ? ui.sub : 'Checking the gate…'}
          </span>
        </div>
      </section>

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
