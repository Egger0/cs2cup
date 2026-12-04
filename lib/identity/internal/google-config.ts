import 'server-only'

export function googleClientId(env: Record<string, string | undefined> = process.env) {
  const value = env.GOOGLE_CLIENT_ID?.trim()
  return value && /^[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(value) ? value : null
}
