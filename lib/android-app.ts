import 'server-only'
import { headers } from 'next/headers'

export async function isAndroidApp() {
  return /\bNBTEsportsApp\//.test((await headers()).get('user-agent') ?? '')
}
