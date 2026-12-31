import { cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { submitFlash } from '@/lib/cs2-news-flash'

export const dynamic = 'force-dynamic'

export function POST(request: Request) {
  const env = cloudflareEnvironment()
  return submitFlash(request, {
    database: env.CS2CUP_DB,
    media: env.CS2CUP_MEDIA,
    token: env.CS2_NEWS_INGEST_TOKEN,
    group: env.QQ_BOT_ALLOWED_GROUP_OPEN_ID,
    delivery: env.QQ_DELIVERY,
  })
}
