import 'server-only'

export function googleClientId() {
  const value = process.env.GOOGLE_CLIENT_ID?.trim()
  return value && /^[a-z0-9-]+\.apps\.googleusercontent\.com$/.test(value) ? value : null
}
