import { cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { previewIngest } from '@/lib/cs2-news-preview'

export const dynamic = 'force-dynamic'

export function POST(request: Request) {
  const env = cloudflareEnvironment()
  return previewIngest(request, {
    database: env.CS2CUP_DB,
    token: env.CS2_NEWS_INGEST_TOKEN,
    group: env.QQ_BOT_ALLOWED_GROUP_OPEN_ID,
    links: env.QQ_PERFECT_WORLD_LINKS === '1',
  })
}
