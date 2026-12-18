export const SPIN_COST = 10
export const PRIZES = [
  { symbols: '◆★8', reward: 0, percent: 50 },
  { symbols: '◆◆◆', reward: 5, percent: 20 },
  { symbols: '☾☾☾', reward: 15, percent: 15 },
  { symbols: '✦✦✦', reward: 25, percent: 10 },
  { symbols: '★★★', reward: 50, percent: 4 },
  { symbols: '888', reward: 175, percent: 1 },
] as const

export function spinPrize(roll: number) {
  if (Number.isInteger(roll) && roll >= 0) {
    for (const prize of PRIZES) {
      if (roll < prize.percent) return prize
      roll -= prize.percent
    }
  }
  throw new RangeError('Invalid spin roll')
}
