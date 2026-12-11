// src/app/api/docs-upload/route.ts
//
// Token endpoint for the Document Submission page's direct-to-storage uploads.
//
// Why this exists: Vercel rejects any request body over 4.5 MB before it ever
// reaches a function (HTTP 413). Posting the scanned PDFs to /api/submit as
// base64 hit that wall as soon as a driver added more than a handful of
// photos. So the browser now uploads each PDF straight to Vercel Blob — no
// size ceiling that matters — and /api/submit only receives the short URLs.
//
// This route never sees file bytes. It only hands the browser a short-lived
// upload token, and only to a logged-in driver (sx_driver cookie).

import { NextRequest, NextResponse } from 'next/server'
import { handleUpload, type HandleUploadBody } from '@vercel/blob/client'
import { DRIVER_COOKIE, parseDriverCookieValue } from '@/lib/driver-auth'
import { DOC_UPLOAD_PREFIX, MAX_DOC_BYTES } from '@/lib/doc-upload'

export const dynamic = 'force-dynamic'

export async function POST(req: NextRequest) {
  let body: HandleUploadBody
  try {
    body = (await req.json()) as HandleUploadBody
  } catch {
    return NextResponse.json({ error: 'Invalid request body' }, { status: 400 })
  }

  try {
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        const driver = parseDriverCookieValue(req.cookies.get(DRIVER_COOKIE)?.value)
        if (!driver) throw new Error('Please log in again, then retry.')
        if (!pathname.startsWith(DOC_UPLOAD_PREFIX)) throw new Error('Invalid upload path')
        return {
          allowedContentTypes: ['application/pdf'],
          maximumSizeInBytes: MAX_DOC_BYTES,
          addRandomSuffix: true,
        }
      },
      // Nothing to do here: /api/submit emails the files and deletes them.
      onUploadCompleted: async () => {},
    })
    return NextResponse.json(json)
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Upload not allowed'
    return NextResponse.json({ error: message }, { status: 400 })
  }
}
