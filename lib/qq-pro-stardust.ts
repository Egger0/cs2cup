import type { IdentityDatabase } from './identity/internal/contracts.ts'
import type { QqCommand } from './qq-bot.ts'
import { placeProStardustPick, proPickConfirmation, PRO_PICK_MESSAGES } from './pro-stardust.ts'

export const QQ_BINDING_HINT = '请先发送“/绑定 你的用户名”。'

export type QqProStardustCommand =
  | { kind: 'pro_stardust_list' }
  | { kind: 'pro_stardust_accuracy' }
  | { kind: 'pro_stardust_pick'; matchId: number; winnerSide: 'A' | 'B'; stake: number }
  | { kind: 'pro_stardust_help' }

export function qqProStardustCommand(command: string): QqProStardustCommand | null {
  if (command === '星尘竞猜') return { kind: 'pro_stardust_list' }
  if (command === '赛事竞猜榜' || command === '竞猜榜') return { kind: 'pro_stardust_accuracy' }
  const pick = /^星尘竞猜 #?([1-9]\d{0,8}) ([AB]) ([1-9]\d*)$/i.exec(command)
  if (pick)
    return {
      kind: 'pro_stardust_pick',
      matchId: Number(pick[1]),
      winnerSide: pick[2]?.toUpperCase() === 'A' ? 'A' : 'B',
      stake: Number(pick[3]),
    }
  if (command.startsWith('星尘竞猜 ')) return { kind: 'pro_stardust_help' }
  return null
}

export async function qqProStardustReply(
  database: IdentityDatabase,
  command: QqCommand,
  group: string,
  member: string,
) {
  if (command.kind === 'pro_stardust_pick') {
    const result = await placeProStardustPick(database, { ...command, group, member })
    if (typeof result === 'number') return proPickConfirmation(result, command.stake)
    return result === 'unbound' ? QQ_BINDING_HINT : PRO_PICK_MESSAGES[result]
  }
  if (command.kind === 'pro_stardust_help') {
    return '发送「/星尘竞猜」看场次，发送「/星尘竞猜 场次 A 50」竞猜 A 队获胜，选 B 队就把 A 改为 B。每场至少投入 10 星尘，最多可用当前余额。'
  }
  return null
}
