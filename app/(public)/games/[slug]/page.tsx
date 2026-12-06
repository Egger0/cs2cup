import Image from 'next/image'
import { notFound } from 'next/navigation'
import { ButtonLink, Empty } from '@/components/ui'
import { PLANET_COLORS } from '@/lib/planets'
import { PostList } from '@/components/domain/PostList'
import { MastheadFeature } from '@/components/domain/MastheadFeature'
import { PageMasthead, SectionHead } from '@/components/domain/Sections'
import { TournamentList } from '@/components/domain/TournamentList'
import { Honours } from '@/components/domain/Honours'
import { cloudflareBindings } from '@/lib/cloudflare-bindings'
import { countGraphicsPresets } from '@/lib/graphics-presets'
import { queryLoadoutCodes } from '@/lib/loadout-queries'
import { homeTournamentSignal } from '@/lib/home-tournament-signal'
import { getGame, listHonours, listPosts, listTournaments, safely } from '@/lib/queries/public'
import styles from './game.module.css'
import { LoadoutCards } from './loadouts/LoadoutCards'
import { HeroStats } from './loadouts/LoadoutHero'

export const revalidate = 300

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const game = await safely(() => getGame(slug), null)
  return { title: game ? game.name : '项目' }
}

export default async function GamePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const game = await getGame(slug)
  if (!game) notFound()

  const [tournaments, posts, honours, presets, loadouts] = await Promise.all([
    safely(listTournaments, []),
    safely(() => listPosts(), []),
    safely(listHonours, []),
    safely(() => countGraphicsPresets(game.id), 0),
    game.loadoutCodes
      ? safely(async () => {
          const { codes } = await queryLoadoutCodes(
            cloudflareBindings().db,
            game.id,
            {},
            { limit: 3 },
          )
          return codes
        }, [])
      : Promise.resolve([]),
  ])

  const mine = tournaments.filter(tournament => tournament.gameId === game.id)
  const champions = honours.filter(honour => honour.tournament.gameId === game.id)
  const news = posts.filter(post => post.gameId === game.id)
  const active = mine
    .map(tournament => ({ tournament, signal: homeTournamentSignal(tournament) }))
    .filter(entry => entry.signal)
    .sort((a, b) => b.tournament.season.localeCompare(a.tournament.season))[0]
  const champion = champions
    .filter(honour => honour.champion)
    .sort(
      (a, b) =>
        b.tournament.season.localeCompare(a.tournament.season) ||
        b.tournament.edition - a.tournament.edition,
    )[0]
  return (
    <>
      <PageMasthead
        tone={PLANET_COLORS.get(game.slug)}
        meta={game.nameEn ?? game.slug}
        title={<span className={styles.name}>{game.name}</span>}
        lede={game.tagline ?? undefined}
        feature={
          active ? (
            <MastheadFeature
              kicker={`本项目赛事 · ${active.signal!.statusLabel}`}
              title={active.tournament.title}
              href={`/tournaments/${active.tournament.slug}`}
              action="进入赛事"
            >
              {champion ? (
                <span>
                  上届冠军 <strong>{champion.champion}</strong>
                </span>
              ) : null}
            </MastheadFeature>
          ) : null
        }
        art={
          PLANET_COLORS.has(game.slug) ? (
            <Image
              className={styles.planet}
              src={`/models/planet-${game.slug}.webp`}
              alt=""
              width={1600}
              height={924}
              priority
              unoptimized
            />
          ) : undefined
        }
      >
        <ButtonLink href="#game-tournaments" variant="primary">
          查看本项目赛事
        </ButtonLink>
        <ButtonLink href="/squads">组队参赛</ButtonLink>
        {game.loadoutCodes ? (
          <ButtonLink href={`/games/${game.slug}/maps`}>战术沙盘</ButtonLink>
        ) : null}
        {presets ? <ButtonLink href={`/games/${game.slug}/graphics`}>画质方案</ButtonLink> : null}
        <HeroStats
          items={(
            [
              ['届赛事', mine.length],
              ['套画质方案', presets],
              ['条动态', news.length],
            ] as const
          ).filter(([, value]) => value !== 0)}
        />
      </PageMasthead>

      {game.description ? (
        <section className={`section ${styles.overviewSection}`}>
          <div className="wrap">
            <div className={styles.about}>
              <div className={styles.descriptionBlock}>
                <p className={styles.description}>{game.description}</p>
              </div>
              {game.formatNote ? (
                <div className={styles.format}>
                  <div className="readout">社团赛制</div>
                  <p>{game.formatNote}</p>
                </div>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      <div className="divider" />

      <section className="section" id="game-tournaments">
        <div className="wrap">
          <div data-rise>
            <SectionHead title={`${game.name}${/[\x20-\x7e]$/.test(game.name) ? ' ' : ''}的比赛`} />
          </div>
          {mine.length > 0 ? (
            <TournamentList tournaments={mine} />
          ) : (
            <Empty
              action={
                <ButtonLink href="/about" variant="primary">
                  来牵头办一场
                </ButtonLink>
              }
            >
              这个项目还没有办过比赛。社团有服务器、有裁判、有海报设计，缺的是发起人。
            </Empty>
          )}
        </div>
      </section>

      {champions.length > 0 ? (
        <>
          <div className="divider" />
          <section className="section" id="game-honours">
            <div className="wrap">
              <div data-rise>
                <SectionHead title="历届冠军" />
              </div>
              <Honours honours={champions} />
            </div>
          </section>
        </>
      ) : null}

      {game.loadoutCodes ? (
        <>
          <div className="divider" />
          <section className="section" id="game-loadouts">
            <div className="wrap">
              <div data-rise className={styles.sectionBar}>
                <SectionHead
                  title="社员最常复制的方案"
                  lede="复制完整改枪码，到改枪台「方案 → 方案共享」粘贴导入。"
                />
                <ButtonLink href={`/games/${game.slug}/loadouts`}>
                  全部改枪码 · 投稿 <span aria-hidden="true">→</span>
                </ButtonLink>
              </div>
              {loadouts.length > 0 ? (
                <LoadoutCards codes={loadouts} />
              ) : (
                <Empty
                  action={
                    <ButtonLink
                      href={`/games/${game.slug}/loadouts#loadout-submit`}
                      variant="primary"
                    >
                      投稿第一条改枪码
                    </ButtonLink>
                  }
                >
                  还没有通过审核的改枪码。
                </Empty>
              )}
            </div>
          </section>
        </>
      ) : null}

      {news.length > 0 ? (
        <>
          <div className="divider" />
          <section className="section">
            <div className="wrap">
              <div data-rise>
                <SectionHead title={`${game.name} 相关`} />
              </div>
              <PostList posts={news} />
            </div>
          </section>
        </>
      ) : null}
    </>
  )
}
