// src/lib/doc-upload.ts
//
// Shared rules for Document Submission uploads (browser + server safe).

/** Every driver document lands under this folder in the Blob store. */
export const DOC_UPLOAD_PREFIX = 'driver-docs/'

/** Largest single PDF a driver may upload. */
export const MAX_DOC_BYTES = 100 * 1024 * 1024

/** Attachments per email stay under this, so billing's mailbox accepts it.
 * (Attachments grow ~37% when encoded for email; 18 MB lands near 25 MB.) */
export const MAX_EMAIL_BYTES = 18 * 1024 * 1024

/** True only for files this app uploaded to its own Blob store. */
export function isDocUploadUrl(raw: string): boolean {
  try {
    const u = new URL(raw)
    return (
      u.protocol === 'https:' &&
      u.hostname.endsWith('.public.blob.vercel-storage.com') &&
      u.pathname.startsWith('/' + DOC_UPLOAD_PREFIX)
    )
  } catch {
    return false
  }
}

export interface SizedItem {
  bytes: number
}

/** Group items into emails that each stay under `limit`. An item bigger than
 * the limit goes alone. Order is preserved. */
export function packIntoEmails<T extends SizedItem>(items: T[], limit = MAX_EMAIL_BYTES): T[][] {
  const out: T[][] = []
  let cur: T[] = []
  let size = 0
  for (const it of items) {
    if (cur.length > 0 && size + it.bytes > limit) {
      out.push(cur)
      cur = []
      size = 0
    }
    cur.push(it)
    size += it.bytes
  }
  if (cur.length > 0) out.push(cur)
  return out
}
