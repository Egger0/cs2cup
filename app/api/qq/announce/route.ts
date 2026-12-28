import { cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { handleQqAnnounce } from '@/lib/qq-announce'

export const dynamic = 'force-dynamic'

export async function POST(request: Request) {
  const environment = cloudflareEnvironment()
  return handleQqAnnounce(request, {
    database: environment.CS2CUP_DB,
    delivery: environment.QQ_DELIVERY,
    groupOpenId: environment.QQ_BOT_ALLOWED_GROUP_OPEN_ID,
    token: environment.MUSE_QQ_ANNOUNCE_TOKEN,
  })
}
