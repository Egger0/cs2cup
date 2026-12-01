const leagueLabels: Record<string, string> = {
  'CCT Europe': 'CCT 欧洲系列赛',
  CROSSFIRE: '交叉火力',
  ESEA: 'ESEA 发展联赛',
  'European Pro League': '欧洲职业联赛',
  'Gamers Club Liga Série A': 'Gamers Club A 级联赛',
  'ROG Journey': 'ROG 征途赛',
  'Svenska Elitserien': '瑞典精英联赛',
  United21: 'United21 联赛',
}

const stages = ['', '一', '二', '三', '四', '五']

export function proStageLabel(value: string) {
  return value
    .replace(/\bGroup Stage\b/gi, '小组赛')
    .replace(/\bGroup ([A-Z])\b/gi, (_, group: string) => `${group.toUpperCase()} 组`)
    .replace(/\bStage ([1-5])\b/gi, (_, stage: string) => `第${stages[Number(stage)]}阶段`)
    .replace(/\bPlayoffs\b/gi, '淘汰赛')
    .replace(/\bGrand Finals?\b/gi, '总决赛')
    .replace(/\bFinals?\b/gi, '决赛')
    .replace(/\bClosed Qualifiers?\b/gi, '封闭预选赛')
    .replace(/\bOpen Qualifiers?\b/gi, '公开预选赛')
    .replace(/\bQualifiers?\b/gi, '预选赛')
}

export function proEventLabel(league: string, series: string | null) {
  if (!series) return leagueLabels[league] ?? proStageLabel(league)
  const year = /\b(20\d{2})$/.exec(series)?.[1]
  if (league === 'PGL Major' && year && series === `Singapore ${year}`) {
    return `PGL 新加坡 Major ${year}`
  }
  if (league === 'ROG Journey' && year && series === `Winter ${year}`) {
    return `ROG ${year} 冬季征途赛`
  }
  const numbered = /^Series #(\d+) (20\d{2})$/.exec(series)
  if (league === 'CCT Europe' && numbered) return `CCT ${numbered[2]} 欧洲系列赛 第${numbered[1]}季`
  const advanced = /^Advanced Europe season (\d+) (20\d{2})$/i.exec(series)
  if (league === 'ESEA' && advanced) return `ESEA 发展联赛 第${advanced[1]}赛季 欧洲`

  return `${leagueLabels[league] ?? proStageLabel(league)} ${proStageLabel(series)
    .replace(/\bSeason (\d+)\b/gi, '第$1赛季')
    .replace(/\bSeries #?(\d+)\b/gi, '第$1届')
    .replace(/\bDecember (20\d{2})\b/i, '$1 年 12 月')
    .replace(/\bWinter\b/i, '冬季赛')
    .replace(/\bFall\b/i, '秋季赛')}`
}
