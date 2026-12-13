import assert from 'node:assert/strict'
import { syncPinnacleStardust } from '../lib/pro-stardust-pinnacle.ts'

export async function assertPinnacleDiagnostics({ db, market, scheduledAt, midnight }) {
  const logs = []
  const originalInfo = console.info
  console.info = (...args) => logs.push(args.join(' '))
  try {
    const junior = market(scheduledAt, '1.900')
    junior.participants = [
      { id: 'a', name: 'Alpha Junior' },
      { id: 'b', name: 'Bravo' },
    ]
    junior.books[0].markets[0].outcomes[0].name = 'Alpha Junior'
    await syncPinnacleStardust(db, 'local-key', midnight + 16 * 60_000, async url => {
      assert.equal(
        url.searchParams.get('start_after'),
        new Date(midnight - 74 * 60_000).toISOString(),
      )
      return Response.json({
        events: [market(new Date(midnight).toISOString(), '1.900'), junior],
      })
    })
  } finally {
    console.info = originalInfo
  }
  const diag = logs.find(line => line.includes('[pro-stardust] Pinnacle diagnostics')) ?? ''
  assert.match(diag, /"reason":"start-not-future"/)
  assert.match(diag, /"reason":"team-mismatch"/)
  assert.doesNotMatch(diag, /local-key/)
}
