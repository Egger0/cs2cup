import assert from 'node:assert/strict'
import { handleQqAnnounce } from '../lib/qq-announce.ts'
import { assertQqAnnounceImage } from './qq-announce-image-fixture.mjs'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'

const sqlite = await createMigratedDatabase()
const database = d1Adapter(sqlite)
const now = Date.parse('2026-12-28T10:00:00+08:00')
const token = 'secret-muse-announce-token-2026'
const groupOpenId = 'GROUP_OPEN_ID_001'
const authHeaders = { authorization: `Bearer ${token}` }

const post = (body, headers = {}) =>
  new Request('https://cn.nbtesportsclub.online/api/qq/announce', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })

const sentMessages = []
let sendBehavior = async (group, content) => {
  sentMessages.push({ group, content })
  return {
    messageId: `msg-${sentMessages.length}`,
    timestamp: String(1798423200 + sentMessages.length),
  }
}

const delivery = {
  sendGroupMessage(group, content) {
    return sendBehavior(group, content)
  },
  async sendGroupImage() {
    throw new Error('Unexpected group image delivery')
  },
  async sendGroupMessageWithImage() {
    throw new Error('Unexpected group markdown image delivery')
  },
  async sendGroupMessageWithImageBytes() {
    throw new Error('Unexpected group markdown image bytes delivery')
  },
}

const baseOptions = (overrides = {}) => ({
  database,
  delivery,
  groupOpenId,
  token,
  now,
  ...overrides,
})

for (const missing of [
  { token: undefined },
  { token: '   ' },
  { database: undefined },
  { delivery: undefined },
  { groupOpenId: undefined },
  { groupOpenId: '  ' },
]) {
  const response = await handleQqAnnounce(
    post({ key: 'muse-announce:2026-12-28:unconfigured', content: 'hello' }, authHeaders),
    baseOptions(missing),
  )
  assert.equal(response.status, 503)
  assert.equal(response.headers.get('cache-control'), 'no-store')
  assert.equal(await response.text(), '')
}

for (const headers of [
  {},
  { authorization: 'Bearer wrong-token' },
  { authorization: `Basic ${token}` },
  { authorization: 'Bearer ' },
]) {
  const denied = await handleQqAnnounce(
    post({ key: 'muse-announce:2026-12-28:denied', content: 'hello' }, headers),
    baseOptions(),
  )
  assert.equal(denied.status, 401)
  assert.equal(denied.headers.get('cache-control'), 'no-store')
  assert.equal(await denied.text(), '')
}

const badJson = await handleQqAnnounce(post('{broken', authHeaders), baseOptions())
assert.equal(badJson.status, 400)

const emptyBody = await handleQqAnnounce(post('', authHeaders), baseOptions())
assert.equal(emptyBody.status, 400)

const oversizedHeader = await handleQqAnnounce(
  new Request('https://cn.nbtesportsclub.online/api/qq/announce', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': '9000000', ...authHeaders },
    body: JSON.stringify({ key: 'muse-announce:2026-12-28:big', content: 'ok' }),
  }),
  baseOptions(),
)
assert.equal(oversizedHeader.status, 413)

const oversizedBody = await handleQqAnnounce(
  post(
    { key: 'muse-announce:2026-12-28:big-stream', content: 'a'.repeat(8 * 1024 * 1024 + 64) },
    authHeaders,
  ),
  baseOptions(),
)
assert.equal(oversizedBody.status, 413)

for (const invalidPayload of [
  null,
  [],
  { key: 'wrong:2026-12-28:1', content: 'hello' },
  { key: 'muse-announce:', content: 'hello' },
  { key: 'muse-announce:' + 'a'.repeat(107), content: 'hello' },
  { key: 'muse-announce:2026-12-28:empty', content: '   \n\t  ' },
  { key: 'muse-announce:2026-12-28:long', content: '测'.repeat(1001) },
  { key: 123, content: 'hello' },
  { key: 'muse-announce:2026-12-28:non-string', content: 123 },
]) {
  const rejected = await handleQqAnnounce(post(invalidPayload, authHeaders), baseOptions())
  assert.equal(rejected.status, 400)
}

assert.equal(sentMessages.length, 0)

const firstResponse = await handleQqAnnounce(
  post(
    {
      key: 'muse-announce:2026-12-28:first',
      content: '  【通知】今晚 19:30 开赛\n请提前 10 分钟进群准备。  ',
      group: 'IGNORED_GROUP_OPEN_ID',
    },
    authHeaders,
  ),
  baseOptions(),
)
assert.equal(firstResponse.status, 200)
assert.equal(firstResponse.headers.get('cache-control'), 'no-store')
assert.deepEqual(await firstResponse.json(), {
  sent: true,
  mode: 'text',
  messageId: 'msg-1',
  timestamp: '1798423201',
})
assert.equal(sentMessages.length, 1)
assert.deepEqual(sentMessages[0], {
  group: groupOpenId,
  content: '【通知】今晚 19:30 开赛\n请提前 10 分钟进群准备。',
})

const storedFirst = sqlite
  .prepare(
    'SELECT state, qq_message_id, qq_accepted_at FROM qq_announce_log WHERE idempotency_key=?',
  )
  .get('muse-announce:2026-12-28:first')
assert.equal(storedFirst.state, 'sent')
assert.equal(storedFirst.qq_message_id, 'msg-1')
assert.equal(storedFirst.qq_accepted_at, '1798423201')

const replayResponse = await handleQqAnnounce(
  post(
    {
      key: 'muse-announce:2026-12-28:first',
      content: '【通知】今晚 19:30 开赛\n请提前 10 分钟进群准备。',
    },
    authHeaders,
  ),
  baseOptions(),
)
assert.equal(replayResponse.status, 200)
assert.deepEqual(await replayResponse.json(), {
  sent: true,
  mode: 'text',
  messageId: 'msg-1',
  timestamp: '1798423201',
})
assert.equal(sentMessages.length, 1)

const conflictResponse = await handleQqAnnounce(
  post(
    {
      key: 'muse-announce:2026-12-28:first',
      content: '不同的文案内容',
    },
    authHeaders,
  ),
  baseOptions(),
)
assert.equal(conflictResponse.status, 409)
assert.equal(sentMessages.length, 1)

let releaseInFlight
const inFlightGate = new Promise(resolve => {
  releaseInFlight = resolve
})
const defaultSend = sendBehavior
sendBehavior = async (group, content) => {
  await inFlightGate
  return defaultSend(group, content)
}

const inFlightPromise = handleQqAnnounce(
  post({ key: 'muse-announce:2026-12-28:inflight', content: '进行中的通知' }, authHeaders),
  baseOptions(),
)
await new Promise(resolve => setTimeout(resolve, 10))
const duplicateInFlight = await handleQqAnnounce(
  post({ key: 'muse-announce:2026-12-28:inflight', content: '进行中的通知' }, authHeaders),
  baseOptions(),
)
assert.equal(duplicateInFlight.status, 409)
releaseInFlight()
const finishedInFlight = await inFlightPromise
assert.equal(finishedInFlight.status, 200)
assert.equal(sentMessages.length, 2)

sendBehavior = async () => {
  throw new Error('QQ OpenAPI 500 internal detail')
}
const failedResponse = await handleQqAnnounce(
  post({ key: 'muse-announce:2026-12-28:retry-me', content: '首次发送失败' }, authHeaders),
  baseOptions(),
)
assert.equal(failedResponse.status, 502)
const failedPayload = await failedResponse.json()
assert.doesNotMatch(JSON.stringify(failedPayload), /OpenAPI|500|internal detail/i)
assert.equal(
  sqlite
    .prepare('SELECT state FROM qq_announce_log WHERE idempotency_key=?')
    .get('muse-announce:2026-12-28:retry-me').state,
  'failed',
)

const failedConflict = await handleQqAnnounce(
  post({ key: 'muse-announce:2026-12-28:retry-me', content: '换了内容重试' }, authHeaders),
  baseOptions(),
)
assert.equal(failedConflict.status, 409)

sendBehavior = defaultSend
const retriedResponse = await handleQqAnnounce(
  post({ key: 'muse-announce:2026-12-28:retry-me', content: '首次发送失败' }, authHeaders),
  baseOptions(),
)
assert.equal(retriedResponse.status, 200)
assert.deepEqual(await retriedResponse.json(), {
  sent: true,
  mode: 'text',
  messageId: 'msg-3',
  timestamp: '1798423203',
})
assert.equal(
  sqlite
    .prepare('SELECT state, qq_message_id FROM qq_announce_log WHERE idempotency_key=?')
    .get('muse-announce:2026-12-28:retry-me').state,
  'sent',
)

for (let index = 4; index <= 10; index++) {
  const ok = await handleQqAnnounce(
    post(
      { key: `muse-announce:2026-12-28:rate-${index}`, content: `限流测试 ${index}` },
      authHeaders,
    ),
    baseOptions({ now: now + index * 1000 }),
  )
  assert.equal(ok.status, 200)
}
assert.equal(sentMessages.length, 10)

const rateLimited = await handleQqAnnounce(
  post({ key: 'muse-announce:2026-12-28:rate-11', content: '第 11 条应被限流' }, authHeaders),
  baseOptions({ now: now + 60 * 1000 }),
)
assert.equal(rateLimited.status, 429)
assert.equal(sentMessages.length, 10)

const replayWhileLimited = await handleQqAnnounce(
  post(
    {
      key: 'muse-announce:2026-12-28:first',
      content: '【通知】今晚 19:30 开赛\n请提前 10 分钟进群准备。',
    },
    authHeaders,
  ),
  baseOptions({ now: now + 60 * 1000 }),
)
assert.equal(replayWhileLimited.status, 200)
assert.equal(sentMessages.length, 10)

const afterWindow = await handleQqAnnounce(
  post({ key: 'muse-announce:2026-12-28:after-window', content: '一小时后恢复发送' }, authHeaders),
  baseOptions({ now: now + 3600 * 1000 + 2000 }),
)
assert.equal(afterWindow.status, 200)
assert.equal(sentMessages.length, 11)

sqlite.close()
await assertQqAnnounceImage()
console.log('QQ announce auth, validation, idempotency, retry and rate limit tests passed')
