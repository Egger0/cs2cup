import type { IdentityDatabase } from './identity/internal/contracts.ts'
import type { QqClubCommand } from './qq-club-commands.ts'
import { placeProStardustPick, proPickConfirmation, PRO_PICK_MESSAGES } from './pro-stardust.ts'

export const QQ_BINDING_HINT = '请先发送“/绑定 你的用户名”。'

export async function qqProStardustReply(
  database: IdentityDatabase,
  command: QqClubCommand,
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
