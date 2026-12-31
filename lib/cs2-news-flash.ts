import { fixtureCandidates } from './cs2-bulletin-fixtures.ts'
import {
  articleCandidate,
  isRumor,
  normalized,
  relevant,
  storyKeys,
  type Story,
  type Candidate,
} from './cs2-bulletin-stories.ts'
import { similar } from './cs2-bulletin.ts'
import { groupReports, supportingDetails, urgent } from './cs2-news-editor.ts'
import { expandHistory, resultId } from './cs2-news-events.ts'
import { readIngestRequest } from './cs2-news-ingest.ts'
import { formatSiteTime } from './datetime.ts'
import { claimBulletin, deliverClaimedBulletin, flashAttempt, loadBulletin } from './qq-bulletin.ts'
import type { QqGroupDelivery } from './qq-delivery.ts'

type Options = Pick<
  Parameters<typeof readIngestRequest>[1],
  'database' | 'media' | 'token' | 'now'
> & {
  group?: string
}
type Data = Awaited<ReturnType<typeof loadBulletin>>
const headers = { 'Cache-Control': 'no-store' }

function flashCandidate(item: Story, data: Data) {
  const row: Candidate = {
    article: item,
    keys: storyKeys(item),
    section: item.section!,
    score: 0,
    time: item.time,
    text: item.title,
  }
  const reports = [
    item,
    ...data.stories.filter(
      report => report.key !== item.key && relevant(report) && !isRumor(report),
    ),
  ]
  const headline = 'title:' + normalized(item.title)
  for (const report of reports) {
    if (report === item || (report.section && report.section !== item.section)) continue
    if (similar(headline, 'title:' + normalized(report.title))) row.keys.push(...storyKeys(report))
  }
  const { rows } = fixtureCandidates(data.fixtures, reports, data.now, 'morning', data.syncedAt)
  for (const result of rows) {
    if (result.section === 'result' && result.keys.includes(item.key)) row.keys.push(...result.keys)
  }
  groupReports([row], reports)
  return row
}

function conflictingEvent(item: Story, data: Data) {
  const id = resultId(item.event)
  if (!id)
    return (
      /^result:/i.test(item.event!) || (item.section !== 'transfer' && /^move:/i.test(item.event!))
    )
  if (item.section !== 'news') return true
  const match = data.fixtures.find(f => f.external_id === id)
  if (
    !match ||
    !match.finishedAt ||
    match.finishedAt <= data.now - 45 * 60000 ||
    !match.score ||
    !fixtureCandidates([match], [], data.now, 'flash', data.syncedAt).rows.some(
      result => result.section === 'result',
    )
  )
    return true
  const winner = match.teams[match.score[0] > match.score[1] ? 0 : 1]
  return normalized(item.title.split(/夺冠|夺得|捧起/)[0]!) !== normalized(winner.name)
}

const unconfirmed =
  /并未|未曾|没有|取消|未能|尚未|不会|不再|拒绝|搁置|暂缓|推迟|延期|否认|辟谣|疑似|有望|传闻|传言|预告|预测|概率|可能性|能否|计划|即将|拟定|接洽|谈判|赞助|合作伙伴|资格赛|预选赛|候选|提名|排行榜|top\s*20/i

function evaluate(item: Story, data: Data) {
  const row = flashCandidate(item, data)
  const { now, flashes } = data
  const history = new Set(expandHistory(data.history))
  const titles = data.history.filter(key => key.startsWith('title:'))
  if (
    row.keys.some(
      key =>
        history.has(key) || (key.startsWith('title:') && titles.some(title => similar(key, title))),
    )
  )
    return { status: 'duplicate' } as const
  if (item.time > now || item.time <= now - 45 * 60000) return { status: 'stale' } as const
  if (
    !relevant(item) ||
    isRumor(item) ||
    conflictingEvent(item, data) ||
    !/^[a-z0-9][a-z0-9:._-]{2,79}$/i.test(item.event!) ||
    unconfirmed.test(item.title + ' ' + item.summary) ||
    /回忆|转述|今日|明日|昨日|今晚|明天|昨天|将于|下周|下月|预计|前瞻/.test(item.title) ||
    (item.section === 'news' && !/(?:冠军|夺冠)[！!。]?$/.test(item.title)) ||
    (item.section === 'transfer' &&
      articleCandidate(item, false, false)[0]?.section !== 'transfer') ||
    !urgent(row, now)
  )
    return { status: 'ineligible' } as const
  const detail = supportingDetails(row, [item])
  if (!detail) return { status: 'invalid_summary' } as const
  if (flashes.length >= 3 || flashes.some(time => time > now - 3600000))
    return { status: 'rate_limited' } as const
  const content = ['⚡ CS2 快讯｜' + formatSiteTime(now), item.title, detail].join('\n')
  return { status: 'ready', keys: row.keys, content, sources: [item] } as const
}

async function prepare(request: Request, options: Options) {
  const input = await readIngestRequest(request, { ...options, flash: true })
  if (input instanceof Response) return input
  const group = options.group?.trim()
  if (!group) return new Response(null, { status: 503, headers })
  const { database, now, stories, inlineImages } = input
  const item = stories[0]!
  const data = await loadBulletin(database, group, 'flash', now)
  const decision = evaluate(item, data)
  const imageSource = inlineImages.has(item.key) ? 'bytes' : item.imageUrl ? 'url' : null
  const info = {
    slot: 'flash',
    saved: 0,
    key: item.key,
    imageAccepted: Boolean(imageSource),
    imageSource,
    status: decision.status,
  }
  if (decision.status !== 'ready') return Response.json(info, { headers })
  return { database, group, now, info, decision, inlineImages }
}

export async function previewFlash(request: Request, options: Options) {
  const result = await prepare(request, options)
  if (result instanceof Response) return result
  return Response.json({ ...result.info, content: result.decision.content }, { headers })
}

export async function claimFlash(request: Request, options: Options) {
  const result = await prepare(request, options)
  if (result instanceof Response) return result
  const { database, group, now, info, decision } = result
  const scheduled = flashAttempt(now, group)
  if (!(await claimBulletin(database, group, scheduled.key, now, scheduled.attempt, decision.keys)))
    return Response.json({ ...info, status: 'conflict' }, { headers })
  return { ...result, scheduled }
}

export async function submitFlash(
  request: Request,
  options: Options & { delivery?: QqGroupDelivery },
) {
  if (!options.delivery) {
    const check = await prepare(request, options)
    if (check instanceof Response) return check
    return new Response(null, { status: 503, headers })
  }
  const result = await claimFlash(request, options)
  if (result instanceof Response) return result
  const { database, group, scheduled, info, decision, inlineImages } = result
  const mode = await deliverClaimedBulletin(
    database,
    options.delivery,
    group,
    scheduled,
    decision,
    {
      media: options.media,
      inlineImages,
    },
  )
  if (!mode) return Response.json({ ...info, status: 'unconfirmed' }, { status: 502, headers })
  return Response.json({ slot: info.slot, key: info.key, status: 'sent', mode }, { headers })
}
