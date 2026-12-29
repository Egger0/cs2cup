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
  return history.flatMap(key =>
    key.startsWith('title:') ? [key, ...eventKeys(key.slice(6))] : [key],
  )
}
