import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'Simon Express — Driver Portal',
  description: 'Document submission and fuel pricing for Simon Express drivers.',
  manifest: '/manifest.json',
  // Home-screen icon (Add to Home Screen on iPhone/Android). The manifest
  // pointed at /icon-192.png + /icon-512.png, which did not exist until 12/11/26.
  icons: {
    icon: [{ url: '/icon-192.png', sizes: '192x192', type: 'image/png' }],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
  themeColor: '#FAFAF7',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'SE Portal',
  },
}

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  minimumScale: 1,
  userScalable: false,
  viewportFit: 'cover' as const,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  )
}
