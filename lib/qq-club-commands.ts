import { PRIZES, SPIN_COST } from './slot-rules.ts'
import { spinStardust } from './stardust-spin.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { loadoutDigest } from './loadout-reach.ts'
import { qqChatRewardCount, QQ_CHAT_DAILY_LIMIT, QQ_CHAT_REWARD } from './qq-chat-stardust.ts'
import {
  checkInFromQq,
  linkQqAccountByUsername,
  qqCheckInLeaderboard,
  qqLinkedAccountId,
  unlinkQqAccount,
} from './qq-daily-check-in.ts'
import { QQ_BINDING_HINT, qqProStardustReply } from './qq-pro-stardust.ts'
import { getCurrentTournament } from './queries/public/tournaments.ts'
import { resolveSiteOrigin } from './site-config.ts'
import {
  approvedMember,
  checkedInToday,
  LUCKY_CHECK_IN_MAX,
  MEMBERSHIP_REWARD_HINT,
  stardustBalance,
} from './stardust.ts'

export type QqClubCommand =
  | {
      kind:
        | 'check_in'
        | 'lucky_check_in'
        | 'leaderboard'
        | 'current_tournament'
        | 'stardust'
        | 'stardust_spin_odds'
        | 'unbind'
        | 'pro_stardust_help'
    }
  | { kind: 'stardust_spin'; messageId: string }
  | { kind: 'loadouts'; query: string }
  | { kind: 'bind'; username: string }
  | { kind: 'pro_stardust_pick'; matchId: number; winnerSide: 'A' | 'B'; stake: number }

export function readQqClubCommand(
  value: unknown,
): QqClubCommand | { kind: 'pro_stardust_list' } | { kind: 'pro_stardust_accuracy' } | null {
  if (!value || typeof value !== 'object') return null
  const { kind, messageId, matchId, winnerSide, stake, username, query } = value as Record<
    string,
    unknown
  >
  switch (kind) {
    case 'check_in':
    case 'lucky_check_in':
    case 'leaderboard':
    case 'current_tournament':
    case 'stardust':
    case 'stardust_spin_odds':
    case 'unbind':
    case 'pro_stardust_help':
      return { kind }
    case 'pro_stardust_list':
      return { kind }
    case 'pro_stardust_accuracy':
      return { kind }
    case 'stardust_spin':
      return typeof messageId === 'string' && messageId.trim() && messageId.length <= 256
        ? { kind, messageId }
        : null
    case 'bind':
      return typeof username === 'string' ? { kind, username } : null
    case 'loadouts':
      return typeof query === 'string' && query.length <= 20 ? { kind, query } : null
    case 'pro_stardust_pick':
      return typeof matchId === 'number' &&
        Number.isSafeInteger(matchId) &&
        matchId > 0 &&
        (winnerSide === 'A' || winnerSide === 'B') &&
        typeof stake === 'number' &&
        Number.isSafeInteger(stake) &&
        stake > 0
        ? { kind, matchId, winnerSide, stake }
        : null
    default:
      return null
  }
}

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

export async function qqClubReply(
  database: IdentityDatabase,
  command: QqClubCommand,
  groupOpenId: string,
  memberOpenId: string,
  base = resolveSiteOrigin(),
) {
  if (command.kind === 'stardust_spin_odds') {
    return [
      '🎰 星尘老虎机 · 概率公示',
      '每次消耗 ' + SPIN_COST + ' 星尘，以下为返还总额。',
      ...PRIZES.map(
        p => (p.reward ? p.symbols : '未连线') + ' ｜ ' + p.percent + '% ｜ ' + p.reward + ' 星尘',
      ),
      '发送 /老虎机 转一次。',
    ].join('\n')
  }
  if (command.kind === 'stardust_spin') {
    const accountId = await qqLinkedAccountId(database, groupOpenId, memberOpenId)
    if (!accountId) return QQ_BINDING_HINT
    const spin = await spinStardust(
      database,
      accountId,
      'qq',
      JSON.stringify([groupOpenId, command.messageId]),
      Date.now(),
    )
    if (!spin.ok) return spin.error
    return [
      '🎰 星尘老虎机',
      Array.from(spin.symbols).join(' ｜ '),
      '消耗 ' + SPIN_COST + '，获得 ' + spin.reward + ' 星尘',
      '净变化 ' + (spin.delta > 0 ? '+' : '') + spin.delta + '，余额 ' + spin.balance + ' 星尘',
    ].join('\n')
  }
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
  if (command.kind === 'check_in' || command.kind === 'lucky_check_in') {
    const lucky = command.kind === 'lucky_check_in'
    const result = await checkInFromQq(
      database,
      { groupOpenId, memberOpenId },
      Date.now(),
      lucky ? 'lucky' : 'steady',
    )
    if (result.kind === 'unbound') return QQ_BINDING_HINT
    if (result.kind === 'already_checked_in') return `今天已经签到，当前连续 ${result.streak} 天。`
    const reward = !result.reward
      ? `。\n${MEMBERSHIP_REWARD_HINT}`
      : lucky
        ? `，抽到 ${result.reward} 星尘${result.reward === LUCKY_CHECK_IN_MAX ? '，满额大奖！' : '。'}`
        : `，获得 ${result.reward} 星尘。`
    return `${lucky ? '随机签到' : '签到'}成功：连续 ${result.streak} 天，当前第 ${result.rank} 名${reward}`
  }
  if (command.kind === 'stardust') {
    const accountId = await qqLinkedAccountId(database, groupOpenId, memberOpenId)
    if (!accountId) return QQ_BINDING_HINT
    const now = Date.now()
    const [balance, checkedIn, member, chatCount] = await Promise.all([
      stardustBalance(database, accountId),
      checkedInToday(database, accountId, now),
      approvedMember(database, accountId),
      qqChatRewardCount(database, accountId, now),
    ])
    return [
      `我的星尘：${balance}`,
      `今日签到：${checkedIn ? '已完成' : '未完成'}`,
      `今日发言奖励：${chatCount * QQ_CHAT_REWARD} / ${QQ_CHAT_DAILY_LIMIT * QQ_CHAT_REWARD} 星尘（${chatCount} / ${QQ_CHAT_DAILY_LIMIT} 条）`,
      ...(member ? [] : [MEMBERSHIP_REWARD_HINT]),
      `${base}/me/stardust#stardust-wallet`,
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

export function claimQqGroupCommand(
  database: IdentityDatabase,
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
