const PACKAGE_NAME = 'online.nbtesportsclub.app'

export const dynamic = 'force-dynamic'

export function GET() {
  const fingerprints = (process.env.ANDROID_CERT_SHA256 ?? '')
    .split(',')
    .map(value => value.trim().toUpperCase())
    .filter(value => /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(value))
  const statements = fingerprints.length
    ? [
        {
          relation: [
            'delegate_permission/common.handle_all_urls',
            'delegate_permission/common.get_login_creds',
          ],
          target: {
            namespace: 'android_app',
            package_name: PACKAGE_NAME,
            sha256_cert_fingerprints: fingerprints,
          },
        },
      ]
    : []
  return Response.json(statements, {
    headers: { 'Cache-Control': 'public, max-age=3600' },
  })
}
