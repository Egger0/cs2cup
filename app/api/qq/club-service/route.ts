import { cloudflareBindings, cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { claimQqWelcome, qqWelcomeMessage, releaseQqWelcome } from '@/lib/qq-automation'
import { rememberQqAvatar } from '@/lib/qq-avatar'
import { qqCommand } from '@/lib/qq-bot'
import { recordQqChatReward } from '@/lib/qq-chat-stardust'
import { claimQqGroupCommand, qqClubReply } from '@/lib/qq-club-commands'
import { qqStardustAccuracyCard } from '@/lib/qq-stardust-accuracy'
import { proStardustMatchCard, todayProMatchCard } from '@/lib/qq-today-fixtures'

export const dynamic = 'force-dynamic'

function cardResponse(card: string | ArrayBuffer) {
  return typeof card === 'string'
    ? new Response(card)
    : new Response(card, { headers: { 'content-type': 'image/png' } })
}

export async function POST(request: Request) {
  const env = cloudflareEnvironment()
  if (env.QQ_CLUB_SERVICE_CALL !== true) return new Response(null, { status: 404 })

  const data: unknown = await request.json().catch(() => null)
  if (!data || typeof data !== 'object') return new Response(null, { status: 400 })
  const { action, group, id, member, content, avatar, contentHash, sentAt } = data as Record<
    string,
    unknown
  >
  if (typeof group !== 'string' || !group || group !== env.QQ_BOT_ALLOWED_GROUP_OPEN_ID?.trim()) {
    return new Response(null, { status: 403 })
  }

  const { db } = cloudflareBindings()
  if (action === 'chat-reward') {
    if (
      typeof member !== 'string' ||
      !member ||
      member.length > 256 ||
      typeof id !== 'string' ||
      !id ||
      id.length > 256 ||
      typeof contentHash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(contentHash)
    )
      return new Response(null, { status: 400 })
    const now = Date.now()
    const timestamp =
      typeof sentAt === 'number' &&
      Number.isSafeInteger(sentAt) &&
      sentAt > 0 &&
      sentAt <= now + 60_000
        ? sentAt
        : now
    await Promise.all([
      recordQqChatReward(db, group, member, id, contentHash, timestamp),
      rememberQqAvatar(db, group, member, avatar, true),
    ])
    return new Response(null, { status: 204 })
  }
  if (action === 'fill-avatar' && typeof member === 'string' && member) {
    await rememberQqAvatar(db, group, member, avatar, true)
    return new Response(null, { status: 204 })
  }
  if (action === 'claim' && typeof id === 'string' && id) {
    return new Response(null, { status: (await claimQqGroupCommand(db, group, id)) ? 204 : 409 })
  }
  if (action === 'command' && typeof member === 'string' && member && typeof content === 'string') {
    const command = qqCommand(content)
    if (command?.kind === 'pro_stardust_list' || command?.kind === 'pro_stardust_accuracy') {
      await rememberQqAvatar(db, group, member, avatar)
      const browser = request.headers.get('accept') === 'image/png' ? env.BROWSER : undefined
      const card =
        command.kind === 'pro_stardust_list'
          ? await proStardustMatchCard(db, browser, env.ASSETS)
          : await qqStardustAccuracyCard(db, group, browser, env.ASSETS)
      return cardResponse(card)
    }
    if (
      command &&
      command.kind !== 'help' &&
      command.kind !== 'kook_voice' &&
      command.kind !== 'today_pro_matches'
    ) {
      const reply = await qqClubReply(db, command, group, member)
      if (
        command.kind === 'check_in' ||
        command.kind === 'lucky_check_in' ||
        command.kind === 'bind' ||
        command.kind === 'pro_stardust_pick'
      )
        await rememberQqAvatar(db, group, member, avatar)
      return new Response(reply)
    }
  }
  if (action === 'today') {
    return cardResponse(await todayProMatchCard(db, group, env.BROWSER, env.ASSETS))
  }
  if (typeof id === 'string' && id) {
    if (action === 'welcome' && typeof member === 'string' && /^[a-zA-Z0-9_-]+$/.test(member)) {
      return (await claimQqWelcome(db, group, id))
        ? new Response(qqWelcomeMessage(member))
        : new Response(null, { status: 409 })
    }
    if (action === 'release-welcome') {
      await releaseQqWelcome(db, group, id)
      return new Response(null, { status: 204 })
    }
  }
  return new Response(null, { status: 400 })
}
