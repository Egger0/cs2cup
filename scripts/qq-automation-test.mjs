import assert from 'node:assert/strict'

const {
  QQ_STARDUST_REGISTRATION_NOTICE,
  claimQqWelcome,
  releaseQqWelcome,
  sendQqStardustRegistrationNotice,
  shanghaiDate,
} = await import('../lib/qq-automation.ts')
const { createMigratedDatabase } = await import('./sqlite-fixture.mjs')

const sqliteDatabase = await createMigratedDatabase()
const database = {
  prepare(query) {
    const statement = sqliteDatabase.prepare(query)
    return {
      bind(...values) {
        return {
          async first() {
            return statement.get(...values) ?? null
          },
          async run() {
            return statement.run(...values)
          },
        }
      },
    }
  },
}
const groupOpenId = 'official-group-openid'
const messages = []
const config = {
  async sendGroupMessage(group, content) {
    assert.equal(group, groupOpenId)
    messages.push(content)
    return {
      messageId: `message-${messages.length}`,
      timestamp: `2026-09-0${messages.length}T08:00:00+08:00`,
    }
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
const at = (day, hour) => Date.UTC(2026, 8, day, hour - 8)

try {
  assert.equal(shanghaiDate(at(5, 8)), '2026-09-05')
  assert.equal(shanghaiDate(at(5, 8) - 1), '2026-09-05')
  assert.equal(shanghaiDate(at(6, 0) - 1), '2026-09-05')
  assert.equal(shanghaiDate(at(6, 0)), '2026-09-06')

  assert.equal(await claimQqWelcome(database, groupOpenId, 'member-event-1'), true)
  assert.equal(await claimQqWelcome(database, groupOpenId, 'member-event-1'), false)
  await releaseQqWelcome(database, groupOpenId, 'member-event-1')
  assert.equal(await claimQqWelcome(database, groupOpenId, 'member-event-1'), true)
  const sendNotice = (at, delivery = config) =>
    sendQqStardustRegistrationNotice(delivery, database, groupOpenId, at)
  const noticeAt = at(6, 12)
  await assert.rejects(
    sendNotice(noticeAt, {
      async sendGroupMessage() {
        throw new Error('temporary QQ failure')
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
    }),
    /temporary QQ failure/,
  )
  assert.equal(await sendNotice(noticeAt + 1), false)
  const retryAt = noticeAt + 15 * 60_000
  assert.deepEqual(await Promise.all([sendNotice(retryAt), sendNotice(retryAt)]), [true, false])
  assert.equal(await sendNotice(at(7, 12)), false)
  const noticeRow = sqliteDatabase
    .prepare(
      'SELECT sent_at, qq_message_id, qq_accepted_at FROM qq_stardust_registration_notice WHERE id = 1',
    )
    .get()
  assert.ok(noticeRow.sent_at)
  assert.equal(noticeRow.qq_message_id, 'message-1')
  assert.equal(noticeRow.qq_accepted_at, '2026-09-01T08:00:00+08:00')

  assert.deepEqual(messages, [QQ_STARDUST_REGISTRATION_NOTICE])
} finally {
  sqliteDatabase.close()
}

console.log('QQ automation tests passed')
