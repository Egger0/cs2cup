import { PageMasthead } from '@/components/domain/Sections'
import { ButtonLink, Empty } from '@/components/ui'
import { PosterWall, type Edition } from '@/components/domain/PosterWall'
import { getPhotos, listTournaments, safely } from '@/lib/queries/public'
import { Merit } from './Merit'

export const revalidate = 300

export const metadata = { title: '往届' }

export default async function ArchivePage() {
  const [tournaments, photos] = await Promise.all([
    safely(listTournaments, []),
    safely(() => getPhotos(), []),
  ])

  const editions: Edition[] = tournaments
    .filter(tournament => tournament.status === 'finished')
    .map(tournament => ({
      key: tournament.slug,
      year: tournament.season.replace(/[^0-9]/g, '') || String(tournament.edition),
      name: tournament.title,
      posters: photos.filter(photo => photo.tournamentId === tournament.id),
    }))
  const archivedCount = editions.filter(edition => edition.posters.length > 0).length
  const activityNames = [
    ...new Set(photos.flatMap(photo => (photo.activityName ? [photo.activityName] : []))),
  ]
  const activities: Edition[] = activityNames.map(name => ({
    key: `activity:${name}`,
    year: '活动',
    name,
    posters: photos.filter(photo => photo.activityName === name),
  }))

  return (
    <>
      <PageMasthead
        tone="#d8b169"
        title="往届存档"
        lede={
          archivedCount > 0 || activities.length > 0
            ? `已归档 ${[
                archivedCount ? `${archivedCount} 届赛事` : '',
                activities.length ? `${activities.length} 次社团活动` : '',
              ]
                .filter(Boolean)
                .join('、')}的海报、奖品与现场影像。`
            : '赛事影像正在逐项核对，整理完成后会按赛季在这里归档。'
        }
        density="compact"
      />
      <section className="section">
        <div className="wrap">
          {editions.length || activities.length ? (
            <PosterWall editions={[...activities, ...editions]} />
          ) : (
            <Empty
              action={
                <ButtonLink href="/tournaments" variant="primary">
                  看看正在发生的赛事
                </ButtonLink>
              }
            >
              档案整理中，第一批影像将在核对后公开。
            </Empty>
          )}
        </div>
      </section>
      <Merit />
    </>
  )
}
