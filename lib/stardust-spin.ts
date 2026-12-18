import 'server-only'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { SPIN_COST, spinPrize, PRIZES } from './slot-rules.ts'
import { permilleRoll, stardustBalance } from './stardust.ts'

export async function spinStardust(
  database: IdentityDatabase,
  accountId: string,
  source: 'web' | 'qq',
  requestId: string,
  now: number,
) {
  const id = JSON.stringify(['spin', source, accountId, requestId])
  const prize = spinPrize(Math.floor(permilleRoll() / 10))
  await database
    .prepare(
      `INSERT INTO stardust_adjustment(id,account_id,amount,reason,created_at)
 SELECT ?,account_id,?,'星尘老虎机',? FROM stardust_balance
 WHERE account_id=? AND balance>=? ON CONFLICT(id) DO NOTHING`,
    )
    .bind(id, prize.reward - SPIN_COST, now, accountId, SPIN_COST)
    .run()
  const [row, balance] = await Promise.all([
    database
      .prepare('SELECT amount FROM stardust_adjustment WHERE id=? AND account_id=?')
      .bind(id, accountId)
      .first<{ amount: number }>(),
    stardustBalance(database, accountId),
  ])
  if (!row) return { ok: false as const, error: '星尘不足，每次需要 10 星尘。' }
  const result = PRIZES.find(p => p.reward === row.amount + SPIN_COST)
  if (!result) throw new Error('Unknown spin reward')
  return { ok: true as const, ...result, balance, delta: row.amount }
}
