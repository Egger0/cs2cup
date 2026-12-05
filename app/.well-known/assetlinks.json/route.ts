import signing from '../../../android/signing.json' with { type: 'json' }

export const dynamic = 'force-static'

export function GET() {
  return Response.json(
    [
      {
        relation: [
          'delegate_permission/common.handle_all_urls',
          'delegate_permission/common.get_login_creds',
        ],
        target: {
          namespace: 'android_app',
          package_name: signing.packageName,
          sha256_cert_fingerprints: signing.certificateSha256,
        },
      },
    ],
    { headers: { 'Cache-Control': 'public, max-age=3600' } },
  )
}
