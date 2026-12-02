import { NextResponse } from 'next/server'
import { getCloudflareContext } from '@opennextjs/cloudflare'

import { cloudflareBindings, cloudflareEnvironment } from '@/lib/cloudflare-bindings'
import { formatSiteCompactDateTime } from '@/lib/datetime'
import { buildScheduleEntries } from '@/lib/schedule'
import {
  approvedMember,
  checkedInToday,
  MEMBERSHIP_REWARD_HINT,
  stardustBalance,
} from '@/lib/stardust'
import { loadoutDigest } from '@/lib/loadout-reach'
import { sendQqWelcome } from '@/lib/qq-automation'
import { sendQqGroupQuery } from '@/lib/qq-bot-api'
import { QQ_BINDING_HINT, qqProStardustReply } from '@/lib/qq-pro-stardust'
import { claimQqStardustCode } from '@/lib/qq-stardust-binding'
import { sendTodayProMatches } from '@/lib/qq-today-fixtures'
import {
  checkInFromQq,
  qqAccountRegistrations,
  qqCheckInLeaderboard,
  qqLinkedAccountId,
  unlinkQqAccount,
} from '@/lib/qq-daily-check-in'
import {
  qqBotConfig,
  qqCommand,
  deferQqWebhookEvent,
  qqGroupMemberAdd,
  qqGroupMessage,
  qqWebhookVerification,
  replyToQqGroup,
  type QqCommand,
  verifyQqWebhookSignature,
} from '@/lib/qq-bot'
import { getMatches, getPublicTeams } from '@/lib/queries/public/matches'
import { getCurrentTournament } from '@/lib/queries/public/tournaments'
import { accountNextMatchFromDatabase } from '@/lib/queries/participant-next-match'
import { resolveSiteOrigin } from '@/lib/site-config'

export const dynamic = 'force-dynamic'

const PUBLIC_QUERIES = new Set<QqCommand['kind']>([
  'leaderboard',
  'current_tournament',
  'schedule',
  'loadouts',
  'pro_stardust_list',
  'pro_stardust_board',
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

function registrationStatus(status: 'pending' | 'approved' | 'rejected') {
  return status === 'approved' ? '已通过' : status === 'pending' ? '待审核' : '未通过'
}

function teamLabel(team: { name: string; tag: string } | null) {
  return team ? `[${team.tag}] ${team.name}` : '待定'
}

async function commandReply(
  command: NonNullable<ReturnType<typeof qqCommand>>,
  groupOpenId: string,
  memberOpenId: string,
) {
  const database = cloudflareBindings().db
  const proStardust = await qqProStardustReply(database, command, groupOpenId, memberOpenId)
  if (proStardust) return proStardust
  if (command.kind === 'bind' || command.kind === 'pro_stardust_bind') {
    const accountId = await qqLinkedAccountId(database, groupOpenId, memberOpenId)
    if (accountId) return '这个 QQ 已绑定，可以直接签到和竞猜。'
    if (command.kind === 'pro_stardust_bind') {
      const receipt = await claimQqStardustCode(database, command.code, groupOpenId, memberOpenId)
      if (receipt) return `回执 ${receipt}\n请将这条回复的回执填写到官网「我的星尘」确认绑定。`
    }
    return `首次绑定请登录官网，在「我的星尘」生成绑定指令。\n${resolveSiteOrigin()}/me#qq-stardust-binding`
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
  if (command.kind === 'my_schedule') {
    const accountId = await qqLinkedAccountId(database, groupOpenId, memberOpenId)
    if (!accountId) return QQ_BINDING_HINT
    const next = await accountNextMatchFromDatabase(database, accountId)
    if (!next) return `当前没有已安排的下一场比赛。\n${base}/me`
    const time = formatSiteCompactDateTime(next.match.scheduledAt ?? '') ?? '时间待定'
    return [
      '我的下一场',
      `${next.tournament.title} · ${next.match.roundLabel} · BO${next.match.bestOf}`,
      `${teamLabel(next.match.teamA)} vs ${teamLabel(next.match.teamB)}`,
      `时间：${time}`,
      `${base}/tournaments/${next.tournament.slug}/matches/${next.match.id}`,
    ].join('\n')
  }
  if (command.kind === 'my_registrations') {
    const accountId = await qqLinkedAccountId(database, groupOpenId, memberOpenId)
    if (!accountId) return QQ_BINDING_HINT
    const registrations = await qqAccountRegistrations(database, accountId)
    if (!registrations.length) return `当前没有可查看的赛事报名。\n${base}/me`
    return [
      '我的报名',
      ...registrations.map(
        registration =>
          `[${registration.teamTag}] ${registration.teamName} · ${registration.tournamentTitle} · ${registrationStatus(registration.status)}${registration.checkedInAt ? ' · 已签到' : ''}`,
      ),
      `${base}/me`,
    ].join('\n')
  }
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
  if (command.kind === 'schedule') {
    const tournament = await getCurrentTournament()
    if (!tournament) return `当前没有报名中、进行中或延期赛事。\n${base}/tournaments`
    const [matches, teams] = await Promise.all([
      getMatches(tournament.id),
      getPublicTeams(tournament.id),
    ])
    const schedule = buildScheduleEntries(matches, teams)
      .filter(entry => entry.status === 'upcoming')
      .slice(0, 3)
    const href = `${base}/tournaments/${tournament.slug}/schedule`
    if (!schedule.length) return `「${tournament.title}」暂时没有已排期的近期比赛。\n${href}`
    return [
      `近期赛程：${tournament.title}`,
      ...schedule.map(
        (entry, index) =>
          `${index + 1}. ${formatSiteCompactDateTime(entry.match.scheduledAt ?? '') ?? '时间待定'} · ${teamLabel(entry.a)} vs ${teamLabel(entry.b)}`,
      ),
      href,
    ].join('\n')
  }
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
  const receipt = await database
    .prepare(
      `INSERT INTO qq_group_command_receipt (group_openid, message_id)
       VALUES (?, ?) ON CONFLICT DO NOTHING RETURNING message_id`,
    )
    .bind(message.groupOpenId, message.messageId)
    .first()
  if (!receipt) return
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
