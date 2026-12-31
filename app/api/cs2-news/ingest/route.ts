import { cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { handleCs2NewsIngest } from '@/lib/cs2-news-ingest'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const environment = cloudflareEnvironment()
  return handleCs2NewsIngest(request, {
    database: environment.CS2CUP_DB,
    media: environment.CS2CUP_MEDIA,
    token: environment.CS2_NEWS_INGEST_TOKEN,
  })
}
