import type { NextConfig } from 'next'
import { initOpenNextCloudflareForDev } from '@opennextjs/cloudflare'
import { PRIVATE_NO_STORE } from './lib/http-cache'

const PRIVATE_ROUTE_SOURCES = [
  '/admin/:path*',
  '/account/:path*',
  '/auth/:path*',
  '/api/auth/:path*',
  '/api/newyear-2027/:path*',
  '/api/participant/:path*',
  '/invitations/:path*',
  '/login',
  '/lottery',
  '/me',
  '/newyear-2027',
  '/photos/:path*',
  '/registrations/:path*',
  '/register',
]
const REGISTRATION_MANAGEMENT_SOURCE = '/tournaments/:slug/registration/:token'
const GLOBAL_SECURITY_HEADERS = [
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
]

if (process.env.NODE_ENV === 'development') {
  void initOpenNextCloudflareForDev({
    configPath: './wrangler.local.jsonc',
    envFiles: ['wrangler.local.env'],
    persist: { path: './.local/cloudflare/v3' },
    remoteBindings: false,
  })
}

const config: NextConfig = {
  agentRules: false,
  allowedDevOrigins: ['127.0.0.1'],
  expireTime: 600,
  async headers() {
    return [
      { source: '/:path*', headers: GLOBAL_SECURITY_HEADERS },
      ...PRIVATE_ROUTE_SOURCES.map(source => ({
        source,
        headers: [
          { key: 'Cache-Control', value: PRIVATE_NO_STORE },
          ...(['/login', '/register'].includes(source)
            ? [
                { key: 'Referrer-Policy', value: 'strict-origin' },
                { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
              ]
            : []),
        ],
      })),
      {
        source: '/account/security',
        headers: [{ key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' }],
      },
      {
        source: REGISTRATION_MANAGEMENT_SOURCE,
        headers: [
          { key: 'Cache-Control', value: PRIVATE_NO_STORE },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Robots-Tag', value: 'noindex, nofollow, noarchive' },
        ],
      },
    ]
  },
  async redirects() {
    return [
      { source: '/leaderboard', destination: '/games#leaderboard', permanent: true },
      { source: '/archive/merit', destination: '/archive#merit', permanent: true },
    ]
  },
  experimental: {
    serverActions: {
      bodySizeLimit: '12mb',
    },
  },
  typescript: {
    ignoreBuildErrors: process.env.SKIP_BUILD_TYPECHECK === '1',
  },
  images: {
    formats: ['image/avif', 'image/webp'],
    localPatterns: [{ pathname: '/brand/**' }, { pathname: '/newyear-2027/**' }],
  },
}

export default config
