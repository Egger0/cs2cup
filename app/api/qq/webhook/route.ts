import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'

import { cloudflareBindings, cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { sendKookVoice, type KookVoiceBatchBinding } from '@/lib/kook-voice'
import {
  approvedMember,
  checkedInToday,
  MEMBERSHIP_REWARD_HINT,
  stardustBalance,
} from '@/lib/stardust'
import { loadoutDigest } from '@/lib/loadout-reach'
import { sendQqWelcome } from '@/lib/qq-automation'
import { qqBotApiRequest, sendQqGroupQuery } from '@/lib/qq-bot-api'
import { qqHelpPage, sendQqHelpMenu } from '@/lib/qq-help-menu'
import { QQ_BINDING_HINT, qqProStardustReply } from '@/lib/qq-pro-stardust'
import { sendTodayProMatches } from '@/lib/qq-today-fixtures'
import {
  checkInFromQq,
  linkQqAccountByUsername,
  qqCheckInLeaderboard,
  qqLinkedAccountId,
  unlinkQqAccount,
} from '@/lib/qq-daily-check-in'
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
import { getCurrentTournament } from '@/lib/queries/public/tournaments'
import { resolveSiteOrigin } from '@/lib/site-config'

export const dynamic = 'force-dynamic'

const PUBLIC_QUERIES = new Set<QqCommand['kind']>([
  'leaderboard',
  'current_tournament',
  'loadouts',
  'pro_stardust_list',
  'pro_stardust_help',
])

function tournamentTime(value: string | null) {
  if (!value) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

async function commandReply(
  command: NonNullable<ReturnType<typeof qqCommand>>,
  groupOpenId: string,
  memberOpenId: string,
) {
  const database = cloudflareBindings().db
  const proStardust = await qqProStardustReply(database, command, groupOpenId, memberOpenId)
  if (proStardust) return proStardust
  if (command.kind === 'bind') {
    if (!command.username) return QQ_BINDING_HINT
    const linked = await linkQqAccountByUsername(database, {
      groupOpenId,
      memberOpenId,
      username: command.username,
    })
    if (linked.ok) return '绑定成功。现在可以在群里签到和参与星尘竞猜。'
    if (linked.reason === 'already_bound') return '这个 QQ 已绑定，可以直接签到和竞猜。'
    if (linked.reason === 'account_bound')
      return '这个网站账号已经绑定过 QQ，如需换绑请联系平台负责人。'
    if (linked.reason === 'username_not_found') return '该用户名未注册，请前往官网创建账号。'
    return '用户名格式不正确。请使用网站登录时的用户名。'
  }
  if (command.kind === 'unbind') {
    const unlinked = await unlinkQqAccount(database, { groupOpenId, memberOpenId })
    return unlinked.ok ? '已解除当前 QQ 的网站账号绑定。' : QQ_BINDING_HINT
  }
  if (command.kind === 'check_in') {
    const result = await checkInFromQq(database, { groupOpenId, memberOpenId })
    if (result.kind === 'unbound') return QQ_BINDING_HINT
    if (result.kind === 'already_checked_in') return `今天已经签到，当前连续 ${result.streak} 天。`
    const reward = result.reward
      ? `，获得 ${result.reward} 星尘。`
      : `。\n${MEMBERSHIP_REWARD_HINT}`
    return `签到成功：连续 ${result.streak} 天，当前第 ${result.rank} 名${reward}`
  }
  const base = resolveSiteOrigin()
  if (command.kind === 'stardust') {
    const accountId = await qqLinkedAccountId(database, groupOpenId, memberOpenId)
    if (!accountId) return QQ_BINDING_HINT
    const now = Date.now()
    const [balance, checkedIn, member] = await Promise.all([
      stardustBalance(database, accountId),
      checkedInToday(database, accountId, now),
      approvedMember(database, accountId),
    ])
    return [
      `我的星尘：${balance}`,
      `今日签到：${checkedIn ? '已完成' : '未完成'}`,
      ...(member ? [] : [MEMBERSHIP_REWARD_HINT]),
      `${base}/me#stardust-wallet`,
    ].join('\n')
  }
  if (command.kind === 'loadouts') return loadoutDigest(database, command.query, base)
  if (command.kind === 'leaderboard') {
    const ranking = await qqCheckInLeaderboard(database, groupOpenId)
    if (!ranking.length) return '还没有有效的连续签到记录。发送“签到”成为第一位打卡成员。'
    return `连续签到排行\n${ranking
      .map((entry, index) => `${index + 1}. ${entry.displayName} · ${entry.streak} 天`)
      .join('\n')}`
  }
  const tournament = await getCurrentTournament()
  if (!tournament) return `当前没有报名中、进行中或延期赛事。\n${base}/tournaments`
  const status =
    tournament.status === 'registration'
      ? '报名阶段'
      : tournament.status === 'running'
        ? '进行中'
        : '延期中'
  const detail =
    tournament.status === 'registration'
      ? tournamentTime(tournament.regDeadline)
        ? `报名截止：${tournamentTime(tournament.regDeadline)}`
        : null
      : tournamentTime(tournament.startsAt)
        ? `开始时间：${tournamentTime(tournament.startsAt)}`
        : null
  return [
    `最近赛事：${tournament.title}`,
    `状态：${status}`,
    detail,
    `${base}/tournaments/${tournament.slug}`,
  ]
    .filter(Boolean)
    .join('\n')
}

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
  if (!(await claimGroupCommand(database, message.groupOpenId, message.messageId))) return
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
  if (command.kind === 'today_pro_matches') {
    const { BROWSER, ASSETS } = cloudflareEnvironment()
    await sendTodayProMatches(config, message, database, BROWSER, ASSETS)
    return
  }
  const content = await commandReply(command, message.groupOpenId, message.memberOpenId)
  if (PUBLIC_QUERIES.has(command.kind)) {
    await sendQqGroupQuery(config, message, content)
  } else {
    await replyToQqGroup(config, message, content)
  }
}

function claimGroupCommand(
  database: ReturnType<typeof cloudflareBindings>['db'],
  groupOpenId: string,
  requestId: string,
) {
  return database
    .prepare(
      `INSERT INTO qq_group_command_receipt (group_openid, message_id)
       VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING message_id`,
    )
    .bind(groupOpenId, requestId)
    .first()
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
            !(await claimGroupCommand(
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
