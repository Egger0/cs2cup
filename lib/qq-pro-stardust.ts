import type { IdentityDatabase } from './identity/internal/contracts.ts'
import type { QqCommand } from './qq-bot.ts'
import {
  placeProStardustPick,
  PRO_PICK_MESSAGES,
  qqProStardustBoard,
  qqProStardustList,
} from './pro-stardust.ts'
import { claimQqStardustCode } from './qq-stardust-binding.ts'

export type QqProStardustCommand =
  | { kind: 'pro_stardust_list' }
  | { kind: 'pro_stardust_board'; matchId: number }
  | { kind: 'pro_stardust_pick'; matchId: number; winnerSide: 'A' | 'B'; stake: number }
  | { kind: 'pro_stardust_bind'; code: string }
  | { kind: 'pro_stardust_help' }

export function qqProStardustCommand(command: string): QqProStardustCommand | null {
  if (command === '星尘竞猜') return { kind: 'pro_stardust_list' }
  const pick = /^星尘竞猜 #?([1-9]\d{0,8}) ([AB]) ([1-9]\d{0,2})$/i.exec(command)
  if (pick)
    return {
      kind: 'pro_stardust_pick',
      matchId: Number(pick[1]),
      winnerSide: pick[2]?.toUpperCase() === 'A' ? 'A' : 'B',
      stake: Number(pick[3]),
    }
  const board = /^星尘榜 #?([1-9]\d{0,8})$/.exec(command)
  if (board) return { kind: 'pro_stardust_board', matchId: Number(board[1]) }
  const code = /^星尘绑定 ([a-f0-9]{24})$/i.exec(command)?.[1]
  if (code) return { kind: 'pro_stardust_bind', code }
  if (/^星尘(?:竞猜 |榜(?: |$)|绑定(?: |$))/.test(command)) return { kind: 'pro_stardust_help' }
  return null
}

export async function qqProStardustReply(
  database: IdentityDatabase,
  command: QqCommand,
  group: string,
  member: string,
) {
  if (command.kind === 'pro_stardust_list') return qqProStardustList(database)
  if (command.kind === 'pro_stardust_board') return qqProStardustBoard(database, command.matchId)
  if (command.kind === 'pro_stardust_pick') {
    return PRO_PICK_MESSAGES[await placeProStardustPick(database, { ...command, group, member })]
  }
  if (command.kind === 'pro_stardust_bind') {
    const receipt = await claimQqStardustCode(database, command.code, group, member)
    return receipt
      ? `回执 ${receipt}\n请将这条回复的回执填写到官网「我的星尘」确认绑定。`
      : '绑定请求无效或已过期，请在官网生成新指令。'
  }
  if (command.kind === 'pro_stardust_help') {
    return '发送「/星尘竞猜」看场次，发送「/星尘竞猜 场次 A 50」竞猜 A 队获胜，选 B 队就把 A 改为 B。发送「/星尘榜 场次」看赛后榜。绑定请到官网「我的星尘」。'
  }
  return null
}
