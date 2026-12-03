import type { IdentityDatabase } from './identity/internal/contracts.ts'

function avatarAddress(value: unknown) {
  if (typeof value !== 'string' || value.length > 2048) return null
  const url = URL.parse(value)
  if (
    !url ||
    !['http:', 'https:'].includes(url.protocol) ||
    !url.hostname.endsWith('.qlogo.cn') ||
    url.username ||
    url.password ||
    url.port
  )
    return null
  url.protocol = 'https:'
  url.hash = ''
  return url.href
}

export async function rememberQqAvatar(
  db: IdentityDatabase,
  group: string,
  member: string,
  value: unknown,
  missingOnly = false,
) {
  const url = avatarAddress(value)
  if (!url) return
  try {
    await db
      .prepare(
        `UPDATE qq_account_link SET avatar_url = ? WHERE group_openid = ? AND member_openid = ?
       AND avatar_url IS NOT ? AND (? = 0 OR avatar_url IS NULL)`,
      )
      .bind(url, group, member, url, Number(missingOnly))
      .run()
  } catch {
    console.warn('[qq-bot] could not save member avatar')
  }
}

export async function qqAvatarImage(value: string | null) {
  const url = avatarAddress(value)
  if (!url) return ''
  try {
    const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(1800) })
    const type = response.headers.get('content-type') ?? ''
    const limit = 256 * 1024
    if (
      !response.ok ||
      !/^image\/(png|jpeg|webp|gif)$/.test(type) ||
      Number(response.headers.get('content-length')) > limit
    ) {
      await response.body?.cancel()
      return ''
    }
    const bytes = await response.arrayBuffer()
    return bytes.byteLength > 0 && bytes.byteLength <= limit
      ? `<img src="data:${type};base64,${Buffer.from(bytes).toString('base64')}" alt="" onerror="this.remove()">`
      : ''
  } catch {
    return ''
  }
}
