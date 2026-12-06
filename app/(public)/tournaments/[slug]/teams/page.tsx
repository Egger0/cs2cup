import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { SectionHead } from '@/components/domain/Sections'
import { TeamExplorer } from '@/components/discovery/TeamExplorer'
import { getPublicTeams, getRegistrationStatus, getTournament, safely } from '@/lib/queries/public'
import styles from './teams.module.css'

export const revalidate = 300
export const metadata: Metadata = { title: '参赛战队' }

export default async function TeamsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const tournament = await getTournament(slug)
  if (!tournament) notFound()

  const [teams, registration] = await Promise.all([
    getPublicTeams(tournament.id),
    safely(() => getRegistrationStatus(slug), null),
  ])
  const pendingCount = registration ? Math.max(0, registration.taken - teams.length) : 0

  return (
    <section className="section">
      <div className="wrap">
        <div data-rise>
          <SectionHead
            meta={`${teams.length} / ${tournament.teamCap} 支`}
            title="参赛战队"
            lede={
              tournament.status === 'finished'
                ? '点击战队可查看阵容、战绩和比赛日程。'
                : '找到你的队友，也认识下一位对手。点击战队可查看阵容、战绩和比赛日程。'
            }
          />
          {pendingCount > 0 ? (
            <p className={styles.pendingNote}>
              已展示 {teams.length} 支过审战队，另有 {pendingCount} 支审核中
            </p>
          ) : null}
        </div>
        <div data-rise="2">
          <TeamExplorer
            teams={teams}
            slug={slug}
            cap={tournament.teamCap}
            finished={tournament.status === 'finished'}
          />
        </div>
      </div>
    </section>
  )
}
