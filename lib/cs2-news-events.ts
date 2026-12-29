export const canonicalTeams = (value: string) =>
  value
    .replaceAll('natusvincere', 'navi')
    .replaceAll('g2esports', 'g2')
    .replaceAll('小蜜蜂', 'vitality')
    .replace(/lynnvision(?:gaming)?/g, 'lvg')

export function resultId(event: string | undefined) {
  if (!event || !/^result:[1-9]\d{0,15}$/i.test(event)) return
  const id = Number(event.slice(7))
  if (Number.isSafeInteger(id)) return id
  return undefined
}

export function eventAliases(event: string) {
  const id = resultId(event)
  if (id) return ['result:' + id]
  const move = /^move:([a-z0-9]+):([a-z0-9]*):([a-z0-9]*)$/.exec(event)
  if (!move || (!move[2] && !move[3])) return []
  const player = move[1]!
  const from = canonicalTeams(move[2]!)
  const to = canonicalTeams(move[3]!)
  const keys = [event, 'move:' + player + ':' + from + ':' + to]
  if (to) keys.push('signed:' + to + ':' + player)
  return keys
}

export function eventKeys(title: string) {
  const keys: string[] = []
  const series = /major|iem|blast/.exec(title)?.[0]
  const winner = /^([a-z0-9]{2,24})(?:夺得|捧起|夺冠|拿下)/.exec(title)?.[1]
  if (series && winner && /夺冠|冠军/.test(title)) keys.push('champion:' + series + ':' + winner)
  const rank = /(?:top20第|top(?!20(?:选手|榜|年度|排名|第))|排名第|位列第)(\d{1,2})(?!\d)/.exec(
    title,
  )?.[1]
  if (
    title.includes('hltv') &&
    rank &&
    Number(rank) >= 1 &&
    Number(rank) <= 20 &&
    /年度|top20/.test(title) &&
    !/预测|提名|泄露|传闻|名单|候选/.test(title)
  )
    keys.push('rank:hltv:' + rank)
  const invitation =
    /(pgl|iem|blast|esl)(?:公布|宣布|官宣|揭晓)?([\p{Script=Han}a-z]{2,14}?站)(?:战队邀请|邀请|参赛|阵容|\d+队)/u.exec(
      title,
    )
  if (invitation) keys.push('invite:' + invitation[1] + invitation[2])
  return [...keys, ...signingKeys(title)]
}

export function signingKeys(title: string) {
  const keys: string[] = []
  const transfer =
    /(?:^|官宣|宣布)([a-z0-9]{2,22})(?:官宣|宣布|正式)?(?:签约|引入|引进)([a-z0-9]{2,22})$/.exec(
      title,
    )
  const join = /^([a-z0-9]{2,22})(?:正式)?(?:加入|加盟|转会至)([a-z0-9]{2,22})$/.exec(title)
  if (transfer) keys.push('signed:' + transfer[1] + ':' + transfer[2])
  const move = /^([a-z0-9]{2,22})从[a-z0-9]+转会至([a-z0-9]{2,22})$/.exec(title)
  if (move) keys.push('signed:' + move[2] + ':' + move[1])
  if (join) keys.push('signed:' + join[2] + ':' + join[1])
  return keys
}

export function expandHistory(history: string[]) {
  return history.flatMap(key => {
    if (key.startsWith('title:')) {
      const title = canonicalTeams(key.slice(6))
      return [key, 'title:' + title, ...eventKeys(title)]
    }
    if (key.startsWith('event:') || key.startsWith('move:'))
      return [key, ...eventAliases(key.replace(/^event:/, ''))]
    if (key.startsWith('champion:') || key.startsWith('signed:')) return [key, canonicalTeams(key)]
    return [key]
  })
}

export function articleId(value: string | undefined) {
  if (!value || !URL.canParse(value)) return
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return
  const { hostname, pathname: pathName } = url
  if (hostname === 'www.hltv.org' || hostname === 'hltv.org') {
    const id = /^\/news\/(\d+)(?:\/|$)/.exec(pathName)?.[1]
    if (id) return 'hltv:' + id
  }
  if (hostname === 'store.steampowered.com') {
    const id = /^\/news\/app\/730\/view\/(\d+)\/?$/.exec(pathName)?.[1]
    if (id) return 'valve:' + id
  }
  if (hostname === 'news.wmpvp.com' && pathName === '/news.html') {
    const id = url.searchParams.get('id')
    if (id && /^\d+$/.test(id)) return 'perfect:' + id
  }
  if (hostname === 'bbs.hupu.com') {
    const id = /^\/(\d+)\.html$/.exec(pathName)?.[1]
    if (id) return 'hupu:' + id
  }
  if (hostname === 'www.esportslord.com' && /^\/cs2\/news\/[a-z0-9-]+\/?$/.test(pathName))
    return 'esportslord:' + pathName.replace(/\/$/, '')
  if (pathName.length > 1 && /\/[a-z0-9_-]{5,}\/?$/i.test(pathName))
    return 'article:' + hostname.replace(/^www\./, '') + pathName.replace(/\/$/, '')
  return undefined
}
