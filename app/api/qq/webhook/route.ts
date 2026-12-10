import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'

import { cloudflareBindings, cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { sendKookVoice, type KookVoiceBatchBinding } from '@/lib/kook-voice'
import { claimQqGroupCommand, qqClubReply } from '@/lib/qq-club-commands'
import { sendQqWelcome } from '@/lib/qq-automation'
import { qqBotApiRequest, sendQqGroupPng, sendQqGroupQuery } from '@/lib/qq-bot-api'
import { qqHelpPage, sendQqHelpMenu } from '@/lib/qq-help-menu'
import { rememberQqAvatar } from '@/lib/qq-avatar'
import { qqStardustAccuracyCard } from '@/lib/qq-stardust-accuracy'
import { sendQqProMatchCard } from '@/lib/qq-today-fixtures'
import {
  qqBotConfig,
  qqCommand,
  deferQqWebhookEvent,
  qqGroupButton,
  qqGroupMemberAdd,
  qqGroupMessage,
  qqWebhookVerification,
  replyToQqGroup,
  type QqCommand,
  verifyQqWebhookSignature,
} from '@/lib/qq-bot'

export const dynamic = 'force-dynamic'

const PUBLIC_QUERIES = new Set<QqCommand['kind']>([
  'leaderboard',
  'current_tournament',
  'loadouts',
  'pro_stardust_help',
])

async function processQqGroupMessage(
  config: NonNullable<ReturnType<typeof qqBotConfig>>,
  message: NonNullable<ReturnType<typeof qqGroupMessage>>,
  command: NonNullable<ReturnType<typeof qqCommand>>,
) {
  if (!config.allowedGroupOpenId) {
    console.info('[qq-bot] allowed group OpenID needed', { groupOpenId: message.groupOpenId })
    if (command.kind === 'check_in') {
      await replyToQqGroup(
        config,
        message,
        `机器人正在完成官方群绑定。请将这串群标识发给平台负责人：${message.groupOpenId}`,
      )
    }
    return
  }
  if (message.groupOpenId !== config.allowedGroupOpenId) return
  console.info('[qq-bot] handling group command', { kind: command.kind })
  const database = cloudflareBindings().db
  if (!(await claimQqGroupCommand(database, message.groupOpenId, message.messageId))) return
  if (command.kind === 'help') {
    await sendQqHelpMenu(config, message.groupOpenId, 'main', {
      msg_id: message.messageId,
      msg_seq: 1,
    })
    return
  }
  if (command.kind === 'kook_voice') {
    const { env, ctx } = getCloudflareContext()
    const batch = (ctx as { exports?: { KookVoiceBatch?: KookVoiceBatchBinding } }).exports
      ?.KookVoiceBatch
    await sendKookVoice(config, message, env.KOOK_BOT_TOKEN, env.BROWSER, Date.now(), batch)
    return
  }
  if (command.kind === 'pro_stardust_accuracy') {
    const { BROWSER, ASSETS } = cloudflareEnvironment()
    await rememberQqAvatar(database, message.groupOpenId, message.memberOpenId, message.avatar)
    const card = await qqStardustAccuracyCard(database, message.groupOpenId, BROWSER, ASSETS)
    if (typeof card === 'string') await sendQqGroupQuery(config, message, card)
    else await sendQqGroupPng(config, message, card, 'cs2-stardust-accuracy.png')
    return
  }
  if (command.kind === 'today_pro_matches' || command.kind === 'pro_stardust_list') {
    const { BROWSER, ASSETS } = cloudflareEnvironment()
    const kind = command.kind === 'today_pro_matches' ? 'today' : 'stardust'
    if (kind === 'stardust')
      await rememberQqAvatar(database, message.groupOpenId, message.memberOpenId, message.avatar)
    await sendQqProMatchCard(config, message, database, BROWSER, ASSETS, kind)
    return
  }
  const content = await qqClubReply(database, command, message.groupOpenId, message.memberOpenId)
  if (
    command.kind === 'check_in' ||
    command.kind === 'lucky_check_in' ||
    command.kind === 'bind' ||
    command.kind === 'pro_stardust_pick'
  )
    await rememberQqAvatar(database, message.groupOpenId, message.memberOpenId, message.avatar)
  if (PUBLIC_QUERIES.has(command.kind)) {
    await sendQqGroupQuery(config, message, content)
  } else {
    await replyToQqGroup(config, message, content)
  }
}

export async function POST(request: Request) {
  const config = qqBotConfig(cloudflareEnvironment())
  if (!config) return new NextResponse('QQ bot is not configured', { status: 503 })
  const body = await request.text()
  let payload: unknown
  try {
    payload = JSON.parse(body)
  } catch {
    return new NextResponse('Invalid JSON', { status: 400 })
  }
  const verification = qqWebhookVerification(payload, config.appSecret)
  if (verification) return NextResponse.json(verification)
  if (request.headers.get('x-bot-appid') !== config.appId)
    return new NextResponse('Forbidden', { status: 403 })
  if (!verifyQqWebhookSignature(request.headers, body, config.appSecret)) {
    return new NextResponse('Forbidden', { status: 403 })
  }
  const button = qqGroupButton(payload)
  if (button) {
    const page = qqHelpPage(button.buttonData)
    if (page && button.groupOpenId === config.allowedGroupOpenId) {
      deferQqWebhookEvent(
        getCloudflareContext().ctx,
        (async () => {
          if (
            !(await claimQqGroupCommand(
              cloudflareBindings().db,
              button.groupOpenId,
              `interaction:${button.interactionId}`,
            ))
          )
            return
          await qqBotApiRequest(
            config,
            `/interactions/${encodeURIComponent(button.interactionId)}`,
            'PUT',
            { code: 0 },
          )
          await sendQqHelpMenu(config, button.groupOpenId, page, { event_id: button.eventId })
        })(),
      )
    }
    return new NextResponse(null, { status: 204 })
  }
  const memberAdd = qqGroupMemberAdd(payload)
  if (memberAdd) {
    if (!config.allowedGroupOpenId || memberAdd.groupOpenId !== config.allowedGroupOpenId) {
      return new NextResponse(null, { status: 204 })
    }
    deferQqWebhookEvent(
      getCloudflareContext().ctx,
      sendQqWelcome(
        config,
        cloudflareBindings().db,
        memberAdd.groupOpenId,
        memberAdd.eventId,
        memberAdd.memberOpenId,
      ).then(() => undefined),
    )
    return new NextResponse(null, { status: 204 })
  }
  const message = qqGroupMessage(payload)
  if (!message) return new NextResponse(null, { status: 204 })
  const command = qqCommand(message.content)
  if (!command) return new NextResponse(null, { status: 204 })
  deferQqWebhookEvent(getCloudflareContext().ctx, processQqGroupMessage(config, message, command))
  return new NextResponse(null, { status: 204 })
}
