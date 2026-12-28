import assert from 'node:assert/strict'
import { handleQqAnnounce } from '../lib/qq-announce.ts'
import { createMigratedDatabase, d1Adapter } from './sqlite-fixture.mjs'

export async function assertQqAnnounceImage() {
  const sqlite = await createMigratedDatabase()
  const database = d1Adapter(sqlite)
  const now = Date.parse('2026-12-28T12:00:00+08:00')
  const token = 'secret-muse-announce-image-token-2026'
  const groupOpenId = 'GROUP_OPEN_ID_001'
  const authHeaders = { authorization: `Bearer ${token}` }
  const posterUrl = 'https://cn.nbtesportsclub.online/posters/spring-cup.png'

  const post = body =>
    new Request('https://cn.nbtesportsclub.online/api/qq/announce', {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...authHeaders },
      body: JSON.stringify(body),
    })

  const events = []
  let textCount = 0
  let singleCount = 0
  let failSingle = false

  const delivery = {
    async sendGroupMessage(group, content) {
      textCount += 1
      events.push({ kind: 'text', group, content })
      return {
        messageId: `text-${textCount}`,
        timestamp: String(1798430400 + textCount),
      }
    },
    async sendGroupImage() {
      events.push({ kind: 'split-image' })
      throw new Error('Split image delivery must not be used by announce')
    },
    async sendGroupMessageWithImage(group, content, imageUrl) {
      events.push({ kind: 'single', group, content, imageUrl })
      if (failSingle) throw new Error('QQ markdown image upload internal detail')
      singleCount += 1
      return {
        messageId: `single-${singleCount}`,
        timestamp: String(1798430500 + singleCount),
      }
    },
  }

  const options = (offsetMs = 0) => ({
    database,
    delivery,
    groupOpenId,
    token,
    now: now + offsetMs,
  })

  try {
    for (const imageUrl of [
      'http://cn.nbtesportsclub.online/poster.png',
      'not-a-url',
      '',
      '   ',
      null,
      42,
      'https://cn.nbtesportsclub.online/a b.png',
      `https://cn.nbtesportsclub.online/${'a'.repeat(2020)}`,
    ]) {
      const rejected = await handleQqAnnounce(
        post({ key: 'muse-announce:2026-12-28:bad-img', content: '海报通知', imageUrl }),
        options(),
      )
      assert.equal(rejected.status, 400)
    }
    assert.equal(events.length, 0)

    const textOnly = await handleQqAnnounce(
      post({ key: 'muse-announce:2026-12-28:text-only', content: '纯文字通知' }),
      options(1000),
    )
    assert.equal(textOnly.status, 200)
    const textOnlyJson = await textOnly.json()
    assert.deepEqual(textOnlyJson, {
      sent: true,
      mode: 'text',
      messageId: 'text-1',
      timestamp: '1798430401',
    })
    assert.equal('imageMessageId' in textOnlyJson, false)
    assert.deepEqual(events, [{ kind: 'text', group: groupOpenId, content: '纯文字通知' }])

    const addImageConflict = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:text-only',
        content: '纯文字通知',
        imageUrl: posterUrl,
      }),
      options(2000),
    )
    assert.equal(addImageConflict.status, 409)

    events.length = 0
    const withImage = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:poster',
        content: '春季赛海报通知',
        imageUrl: `  ${posterUrl}  `,
      }),
      options(3000),
    )
    assert.equal(withImage.status, 200)
    assert.deepEqual(await withImage.json(), {
      sent: true,
      mode: 'single',
      messageId: 'single-1',
      timestamp: '1798430501',
      imageMessageId: 'single-1',
    })
    assert.deepEqual(events, [
      { kind: 'single', group: groupOpenId, content: '春季赛海报通知', imageUrl: posterUrl },
    ])

    events.length = 0
    const replayWithImage = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:poster',
        content: '春季赛海报通知',
        imageUrl: posterUrl,
      }),
      options(3500),
    )
    assert.equal(replayWithImage.status, 200)
    assert.deepEqual(await replayWithImage.json(), {
      sent: true,
      mode: 'single',
      messageId: 'single-1',
      timestamp: '1798430501',
      imageMessageId: 'single-1',
    })
    assert.equal(events.length, 0)

    const changedImage = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:poster',
        content: '春季赛海报通知',
        imageUrl: 'https://cn.nbtesportsclub.online/posters/other.png',
      }),
      options(4000),
    )
    assert.equal(changedImage.status, 409)

    const droppedImage = await handleQqAnnounce(
      post({ key: 'muse-announce:2026-12-28:poster', content: '春季赛海报通知' }),
      options(4500),
    )
    assert.equal(droppedImage.status, 409)

    events.length = 0
    failSingle = true
    const failedSingle = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:poster-retry',
        content: '单条失败不拆分',
        imageUrl: posterUrl,
      }),
      options(5000),
    )
    assert.equal(failedSingle.status, 502)
    assert.deepEqual(
      {
        ...sqlite
          .prepare(
            'SELECT state, qq_message_id, qq_accepted_at FROM qq_announce_log WHERE idempotency_key=?',
          )
          .get('muse-announce:2026-12-28:poster-retry'),
      },
      { state: 'failed', qq_message_id: null, qq_accepted_at: null },
    )
    assert.deepEqual(events, [
      { kind: 'single', group: groupOpenId, content: '单条失败不拆分', imageUrl: posterUrl },
    ])

    events.length = 0
    failSingle = false
    const retriedSingle = await handleQqAnnounce(
      post({
        key: 'muse-announce:2026-12-28:poster-retry',
        content: '单条失败不拆分',
        imageUrl: posterUrl,
      }),
      options(6000),
    )
    assert.equal(retriedSingle.status, 200)
    assert.deepEqual(await retriedSingle.json(), {
      sent: true,
      mode: 'single',
      messageId: 'single-2',
      timestamp: '1798430502',
      imageMessageId: 'single-2',
    })
    assert.deepEqual(events, [
      { kind: 'single', group: groupOpenId, content: '单条失败不拆分', imageUrl: posterUrl },
    ])
  } finally {
    sqlite.close()
  }
}
