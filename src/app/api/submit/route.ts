import { NextRequest, NextResponse } from 'next/server'
import { Resend } from 'resend'
import { del } from '@vercel/blob'
import { isDocUploadUrl, packIntoEmails } from '@/lib/doc-upload'

// Files reach this route two ways:
//   url    — the browser already uploaded the PDF to Vercel Blob (see
//            /api/docs-upload). This is the normal path and has no practical
//            size limit, because the request body is only a few short URLs.
//   base64 — legacy inline path, kept so a phone still running an old cached
//            copy of the page keeps working. Capped by Vercel's 4.5 MB body
//            limit, which is exactly what used to fail on big submissions.

export const maxDuration = 60
export const dynamic = 'force-dynamic'

const resend = new Resend(process.env.RESEND_API_KEY)

interface DocAttachment {
  name: string
  base64?: string
  url?: string
  label: string
  count: number
}

// A single file bigger than this can't ride as an email attachment, so the
// email carries a download link for it instead (and the file is kept).
const MAX_ATTACH_BYTES = 25 * 1024 * 1024

interface LoadedDoc {
  name: string
  label: string
  count: number
  bytes: number
  content: Buffer | null // null = too big to attach, linked instead
  url?: string
}

export async function POST(req: NextRequest) {
  try {
    // Check Content-Length header first for fast rejection
    const contentLength = req.headers.get('content-length')
    if (contentLength && parseInt(contentLength) > 10 * 1024 * 1024) {
      return NextResponse.json(
        { error: 'Submission too large. Please reduce the number of photos and try again.' },
        { status: 413 }
      )
    }

    const text = await req.text()

    // Check actual body size
    if (text.length > 10 * 1024 * 1024) {
      return NextResponse.json(
        { error: `Submission too large (${(text.length / (1024 * 1024)).toFixed(1)} MB). Please split into two smaller batches.` },
        { status: 413 }
      )
    }

    let body: { driverName: string; loadNumber: string; notes: string; ccEmail?: string; attachments: DocAttachment[]; batchLabel?: string }
    try {
      body = JSON.parse(text)
    } catch {
      return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
    }

    const { driverName, loadNumber, notes, ccEmail, attachments, batchLabel = '' } = body

    if (!attachments || attachments.length === 0) {
      return NextResponse.json({ error: 'No attachments provided' }, { status: 400 })
    }

    const uploadedUrls: string[] = []
    const keepUrls = new Set<string>()
    try {
      // Load every file into memory (downloading the uploaded ones).
      const loaded: LoadedDoc[] = []
      for (const a of attachments) {
        if (a.url) {
          if (!isDocUploadUrl(a.url)) {
            return NextResponse.json({ error: 'Invalid document link' }, { status: 400 })
          }
          uploadedUrls.push(a.url)
          const r = await fetch(a.url, { cache: 'no-store' })
          if (!r.ok) throw new Error(`Could not read uploaded file ${a.name} (${r.status})`)
          const buf = Buffer.from(await r.arrayBuffer())
          if (buf.length > MAX_ATTACH_BYTES) {
            keepUrls.add(a.url)
            loaded.push({ name: a.name, label: a.label, count: a.count, bytes: 0, content: null, url: a.url })
          } else {
            loaded.push({ name: a.name, label: a.label, count: a.count, bytes: buf.length, content: buf })
          }
        } else if (a.base64) {
          const buf = Buffer.from(a.base64, 'base64')
          loaded.push({ name: a.name, label: a.label, count: a.count, bytes: buf.length, content: buf })
        }
      }

      if (loaded.length === 0) {
        return NextResponse.json({ error: 'No attachments provided' }, { status: 400 })
      }

      // One email unless the load is truly huge; then as few as possible.
      const emails = packIntoEmails(loaded)
      const submitted = new Date().toLocaleString('en-US', { timeZone: 'America/Denver', dateStyle: 'full', timeStyle: 'short' })
      const ids: string[] = []

      for (let i = 0; i < emails.length; i++) {
        const group = emails[i]
        const part = emails.length > 1 ? ` (Part ${i + 1} of ${emails.length})` : ''
        const subject = `Simon Express Doc Submission — ${driverName} | Load #${loadNumber}${batchLabel}${part}`

        const docSummary = group
          .map((a) => `• ${a.label}${a.count > 0 ? `: ${a.count} page${a.count !== 1 ? 's' : ''}` : ''}${a.content ? '' : ' — too large to attach, download link below'}`)
          .join('\n')
        const links = group
          .filter((a) => !a.content && a.url)
          .map((a) => `<p style="font-size: 13px; margin: 8px 0 0;"><a href="${a.url}">Download ${a.name}</a></p>`)
          .join('')

        const htmlBody = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <div style="background: #111; padding: 20px; text-align: center; border-bottom: 4px solid #CC0000;">
          <h1 style="color: #fff; font-size: 24px; margin: 0;">SIMON <span style="color:#CC0000;">EXPRESS</span></h1>
          <p style="color: #aaa; font-size: 12px; margin: 4px 0 0;">Document Submission</p>
        </div>
        <div style="background: #f9f9f9; padding: 24px; border: 1px solid #ddd;">
          <table style="width:100%; border-collapse: collapse; font-size: 14px;">
            <tr><td style="padding: 8px 0; color: #666; width: 140px;">Driver</td><td style="padding: 8px 0; font-weight: bold;">${driverName}</td></tr>
            <tr><td style="padding: 8px 0; color: #666;">Load #</td><td style="padding: 8px 0;">${loadNumber}</td></tr>
            ${notes ? `<tr><td style="padding: 8px 0; color: #666;">Notes</td><td style="padding: 8px 0;">${notes}</td></tr>` : ''}
            <tr><td style="padding: 8px 0; color: #666; vertical-align: top;">Submitted</td><td style="padding: 8px 0;">${submitted}</td></tr>
          </table>
          <hr style="border: none; border-top: 1px solid #ddd; margin: 16px 0;"/>
          <p style="font-size: 13px; color: #444; margin-bottom: 8px;"><strong>Documents attached (B&W scans):</strong></p>
          <pre style="font-size: 13px; color: #444; white-space: pre-wrap; margin: 0;">${docSummary}</pre>
          ${links}
        </div>
        <div style="background: #111; padding: 12px; text-align: center;">
          <p style="color: #666; font-size: 11px; margin: 0;">Simon Express · Salt Lake City, Utah</p>
        </div>
      </div>
    `

        const emailAttachments = group
          .filter((a) => a.content)
          .map((a) => ({ filename: a.name, content: a.content as Buffer }))

        console.log('Sending email:', subject, '| attachments:', emailAttachments.length, '| bytes:', group.reduce((n, a) => n + a.bytes, 0))

        const { data, error } = await resend.emails.send({
          from: process.env.FROM_EMAIL || 'onboarding@resend.dev',
          to: [process.env.TO_EMAIL || 'billing@simonexpress.com'],
          ...(ccEmail ? { cc: [ccEmail] } : {}),
          subject,
          html: htmlBody,
          attachments: emailAttachments,
        })

        if (error) {
          console.error('Resend error:', JSON.stringify(error))
          // Earlier parts may already be out with links in them, so only the
          // files from parts that never sent are safe to drop.
          if (i === 0) keepUrls.clear()
          return NextResponse.json({ error: error.message }, { status: 500 })
        }
        console.log('Email sent! id:', data?.id)
        if (data?.id) ids.push(data.id)
      }

      return NextResponse.json({ success: true, id: ids[0], ids, emails: emails.length })
    } finally {
      // Uploaded copies are only a hand-off: remove them once emailed, or on
      // failure (the driver's retry uploads fresh ones).
      const gone = uploadedUrls.filter((u) => !keepUrls.has(u))
      if (gone.length > 0) await del(gone).catch((e) => console.error('Blob cleanup failed:', e))
    }

  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Unknown error'
    console.error('Submission error:', message)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
