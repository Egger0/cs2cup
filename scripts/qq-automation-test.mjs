import assert from 'node:assert/strict'

const {
  QQ_STARDUST_REGISTRATION_NOTICE,
  claimQqWelcome,
  releaseQqWelcome,
  QQ_MORNING_MESSAGE,
  sendQqMorning,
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
  assert.equal(await sendQqMorning(config, database, groupOpenId, at(5, 9)), true)
  assert.equal(await sendQqMorning(config, database, groupOpenId, at(5, 23)), false)
  assert.equal(
    await sendQqMorning(
      {
        async sendGroupMessage() {
          return { messageId: 'rpc-morning-1', timestamp: '2026-09-06T09:00:00+08:00' }
        },
      },
      database,
      groupOpenId,
      at(6, 9),
    ),
    true,
  )
  let morningContent
  assert.equal(
    await sendQqMorning(
      {
        async sendGroupMessage(_group, content) {
          morningContent = content
          return { messageId: null, timestamp: null }
        },
      },
      database,
      groupOpenId,
      at(7, 9),
      '【今日赛程】1 场 S 级比赛',
    ),
    true,
  )
  assert.equal(morningContent, `${QQ_MORNING_MESSAGE}\n\n【今日赛程】1 场 S 级比赛`)

  const deliveryLogs = sqliteDatabase
    .prepare(
      'SELECT delivery_key, qq_message_id, qq_accepted_at FROM qq_bot_delivery_log ORDER BY delivery_key',
    )
    .all()
    .map(row => ({ ...row }))
  assert.deepEqual(deliveryLogs, [
    {
      delivery_key: `morning:${groupOpenId}:2026-09-05`,
      qq_message_id: 'message-1',
      qq_accepted_at: '2026-09-01T08:00:00+08:00',
    },
    {
      delivery_key: `morning:${groupOpenId}:2026-09-06`,
      qq_message_id: 'rpc-morning-1',
      qq_accepted_at: '2026-09-06T09:00:00+08:00',
    },
    {
      delivery_key: `morning:${groupOpenId}:2026-09-07`,
      qq_message_id: null,
      qq_accepted_at: null,
    },
    {
      delivery_key: `welcome:${groupOpenId}:member-event-1`,
      qq_message_id: null,
      qq_accepted_at: null,
    },
  ])

  const sendNotice = (at, delivery = config) =>
    sendQqStardustRegistrationNotice(delivery, database, groupOpenId, at)
  const noticeAt = at(6, 12)
  await assert.rejects(
    sendNotice(noticeAt, {
      async sendGroupMessage() {
        throw new Error('temporary QQ failure')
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
  assert.equal(noticeRow.qq_message_id, 'message-2')
  assert.equal(noticeRow.qq_accepted_at, '2026-09-02T08:00:00+08:00')

  assert.deepEqual(messages, [QQ_MORNING_MESSAGE, QQ_STARDUST_REGISTRATION_NOTICE])
} finally {
  sqliteDatabase.close()
}

console.log('QQ automation tests passed')
