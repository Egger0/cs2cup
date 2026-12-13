import type { IdentityDatabase } from './identity/internal/contracts.ts'

const minute = 60_000
const window = 24 * 60 * minute
const tolerance = 90 * minute
const quoteLifetime = 20 * minute

interface OddsEvent {
  kind?: string
  status?: string
  live?: boolean
  start_time?: string
  participants?: { id: string; name: string }[]
  books?: {
    key: string
    markets: {
      key: string
      period: string
      main: boolean
      updated_at: string
      outcomes: { name?: string; participant_id: string; price: string }[]
    }[]
  }[]
}

function teamKey(name: string) {
  const key = name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/^team\s+|\s+(gaming|esports)$/g, '')
    .replace(/[^a-z0-9]/g, '')
  const aliases: Record<string, string> = {
    nip: 'ninjasinpyjamas',
    navi: 'natusvincere',
    bbteam: 'betboomteam',
    theone: '1win',
    '1w': '1win',
  }
  return Object.hasOwn(aliases, key) ? aliases[key]! : key
}

export async function syncPinnacleStardust(
  database: IdentityDatabase,
  apiKey: string,
  now = Date.now(),
  request = fetch,
) {
  const { results: matches } = await database
    .prepare(
      `SELECT id, team_a AS teamA, team_b AS teamB, closes_at AS closesAt
       FROM pro_stardust_match
       WHERE pandascore_id IS NOT NULL AND settled_at IS NULL AND closes_at > ? AND closes_at <= ?
       ORDER BY closes_at`,
    )
    .bind(now, now + window)
    .all<{ id: number; teamA: string; teamB: string; closesAt: number }>()
  if (!matches.length) return

  const url = new URL('https://api.dino.markets/v2/odds')
  url.search = new URLSearchParams({
    league: 'cs2',
    books: 'pinnacle',
    markets: 'moneyline',
    period: 'game',
    status: 'scheduled',
    start_after: new Date(now - tolerance).toISOString(),
    start_before: new Date(matches[matches.length - 1]!.closesAt + tolerance).toISOString(),
    limit: '100',
  }).toString()
  const response = await request(url, {
    headers: { Authorization: `Bearer ${apiKey}` },
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`dino.markets HTTP ${response.status}`)
  const { events, next_cursor } = (await response.json()) as {
    events?: OddsEvent[]
    next_cursor?: string | null
  }
  if (!Array.isArray(events) || next_cursor) throw new Error('Incomplete Pinnacle odds response')

  const diagnostics: { teams: string[]; start?: string; reason: string; outcomes?: string[] }[] = []
  const quotes = events.flatMap(event => {
    const record = (reason: string, outcomes?: string[]) => {
      diagnostics.push({
        teams: Array.isArray(event.participants)
          ? event.participants.slice(0, 2).map(team => team?.name)
          : [],
        start: event.start_time,
        reason,
        outcomes,
      })
      return []
    }
    const start = Date.parse(event.start_time ?? '')
    const participants = event.participants
    if (event.kind !== 'game') return record('not-game')
    if (event.status !== 'scheduled' || event.live !== false) return record('not-prematch')
    if (!(start > now)) return record('start-not-future')
    if (!Array.isArray(participants) || participants.length !== 2)
      return record('invalid-participants')
    const market = event.books
      ?.find(book => book.key === 'pinnacle')
      ?.markets.find(entry => entry.key === 'moneyline' && entry.period === 'game' && entry.main)
    if (!market) return record('missing-main-moneyline')
    if (!Array.isArray(market.outcomes) || market.outcomes.length !== 2)
      return record('invalid-outcome-count')
    if (!(Date.parse(market.updated_at) <= now)) return record('invalid-market-time')
    const names = participants.map(team => teamKey(team.name))
    const named = names.map(name =>
      market.outcomes.find(outcome => outcome.name && teamKey(outcome.name) === name),
    )
    const outcomes = named.every(Boolean)
      ? named
      : participants.map(team =>
          market.outcomes.find(outcome => outcome.participant_id === team.id),
        )
    const labels = market.outcomes.map(outcome => outcome.name ?? '')
    if (outcomes[0] === outcomes[1]) return record('ambiguous-outcomes', labels)
    if (outcomes.some(outcome => !outcome)) return record('unmatched-outcome', labels)
    const prices = outcomes.map(outcome => {
      const raw = outcome?.price ?? ''
      return /^\d{1,4}\.\d{3}$/.test(raw) ? Number(raw.replace('.', '')) : 0
    })
    if (
      !names[0] ||
      !names[1] ||
      names[0] === names[1] ||
      prices.some(price => price <= 1000 || price > 1000000)
    )
      return record('invalid-team-or-price', labels)
    record('eligible', labels)
    return [{ start, names, prices }]
  })
  const matching = matches.map(match => {
    const a = teamKey(match.teamA)
    const b = teamKey(match.teamB)
    return quotes.filter(
      quote =>
        quote.names.includes(a) &&
        quote.names.includes(b) &&
        a !== b &&
        Math.abs(quote.start - match.closesAt) <= tolerance,
    )
  })

  const unmatched = matches.flatMap((match, i) => {
    const entries = matching[i] ?? []
    if (
      entries.length === 1 &&
      !matching.some((other, j) => j !== i && other.includes(entries[0]!))
    )
      return []
    const teams = [teamKey(match.teamA), teamKey(match.teamB)]
    const pair = quotes.some(quote => teams.every(name => quote.names.includes(name)))
    const reason = entries.length
      ? 'ambiguous'
      : !events.length
        ? 'empty-response'
        : !quotes.length
          ? 'all-filtered'
          : pair
            ? 'outside-time-window'
            : 'team-mismatch'
    return [{ id: match.id, teams, closesAt: match.closesAt, reason }]
  })
  if (unmatched.length)
    console.info(
      '[pro-stardust] Pinnacle diagnostics',
      JSON.stringify({
        returned: events.length,
        eligible: quotes.length,
        unmatched: unmatched.slice(0, 10),
        events: diagnostics.slice(0, 15),
      }),
    )
  const currentMatch = `SELECT 1 FROM pro_stardust_match WHERE id = ? AND closes_at = ?
    AND team_a = ? AND team_b = ? AND settled_at IS NULL AND pandascore_started_at IS NULL`
  const writes = matches.map((match, index) => {
    const [quote, competingQuote] = matching[index] ?? []
    const matchVersion = [match.id, match.closesAt, match.teamA, match.teamB]
    if (
      !quote ||
      competingQuote ||
      matching.some((other, i) => i !== index && other.includes(quote))
    )
      return database
        .prepare(
          `UPDATE pro_stardust_odds SET valid_until = ?
           WHERE match_id = ? AND valid_until > ? AND EXISTS (${currentMatch})`,
        )
        .bind(now, match.id, now, ...matchVersion)

    const [oddsA, oddsB] =
      quote.names[0] === teamKey(match.teamA) ? quote.prices : [...quote.prices].reverse()
    const closesAt = Math.min(match.closesAt, quote.start)
    return database
      .prepare(
        `INSERT INTO pro_stardust_odds (match_id, odds_a, odds_b, closes_at, valid_until)
       SELECT ?, ?, ?, ?, ? WHERE EXISTS (${currentMatch})
       ON CONFLICT(match_id) DO UPDATE SET odds_a = excluded.odds_a, odds_b = excluded.odds_b,
         closes_at = excluded.closes_at, valid_until = excluded.valid_until`,
      )
      .bind(
        match.id,
        oddsA,
        oddsB,
        closesAt,
        Math.min(closesAt, now + quoteLifetime),
        ...matchVersion,
      )
  })
  await database.batch(writes)
  return {
    checked: matches.length,
    quoted: matches.length - unmatched.length,
  }
}
