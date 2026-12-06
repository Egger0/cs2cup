import { cs2BriefMessage, cs2DailyBrief, listCs2News, syncCs2News } from './cs2-news.ts'
import type { IdentityDatabase } from './identity/internal/contracts.ts'
import { listProFixtures } from './pro-fixtures.ts'
import { resolveSiteOrigin } from './site-config.ts'

const reason = (error: unknown) => (error instanceof Error ? error.message : 'unknown')

export async function refreshCs2News(database: IdentityDatabase, now: number) {
  try {
    console.log(
      '[cs2-news] sync',
      await syncCs2News(database, (input, init) => fetch(input, init), now),
    )
  } catch (error) {
    console.error('[cs2-news] sync failed', reason(error))
  }
}

export async function cs2MorningBrief(
  database: IdentityDatabase,
  siteUrl: string | undefined,
  now: number,
) {
  await refreshCs2News(database, now)
  try {
    const [{ fixtures }, news] = await Promise.all([
      listProFixtures(database, now),
      listCs2News(database, { now }),
    ])
    return cs2BriefMessage(cs2DailyBrief(fixtures, news, now), resolveSiteOrigin(siteUrl))
  } catch (error) {
    console.error('[cs2-news] brief failed', reason(error))
    return null
  }
}
