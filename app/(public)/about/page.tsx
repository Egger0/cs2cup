import { notFound } from 'next/navigation'
import { Avatar, AvatarStack, ButtonLink } from '@/components/ui'
import { CopyTextButton } from '@/components/ui/CopyTextButton'
import { MastheadFeature } from '@/components/domain/MastheadFeature'
import { PostList } from '@/components/domain/PostList'
import { PageMasthead, SectionHead, StatRow } from '@/components/domain/Sections'
import {
  getPhotos,
  getSiteSetting,
  listMembers,
  listPosts,
  listTournaments,
  safely,
} from '@/lib/queries/public'
import { qqGroupContact } from '@/lib/qq-group'
import styles from './page.module.css'

export const revalidate = 300

export const metadata = { title: '关于' }

export default async function ClubPage() {
  const [setting, members, posts, tournaments, photos] = await Promise.all([
    safely(getSiteSetting, null),
    safely(listMembers, []),
    safely(() => listPosts(), []),
    safely(listTournaments, []),
    safely(() => getPhotos(), []),
  ])

  if (!setting) notFound()

  const finished = tournaments.filter(tournament => tournament.status === 'finished')
  const qqGroup = qqGroupContact(setting.contactQq)
  const cupEdition = Math.max(
    0,
    ...tournaments
      .filter(tournament => tournament.title.includes('宁理杯'))
      .map(tournament => tournament.edition),
  )

  return (
    <>
      <PageMasthead
        title={<span className={styles.clubTitle}>{setting.clubName}</span>}
        lede="宁理杯的主办方，也是校园里找队友的地方。"
        feature={
          members.length ? (
            <MastheadFeature
              kicker="核心团队"
              title={members.map(member => member.name).join('、')}
              href="#join"
              action="加入我们"
            >
              <AvatarStack names={members.map(member => member.name)} />
              <span>解说、导播、摄影、设计和赛事运营都还缺人。</span>
            </MastheadFeature>
          ) : null
        }
      />
      <section className="section">
        <div className="wrap">
          <div data-rise="2">
            <div className={styles.intro}>
              <div>
                <p className={styles.paragraph}>
                  我们是{setting.school}
                  的学生电竞社团。日常做两件事：把校内比赛办起来，以及让想打比赛的人能找到队友。
                </p>
                <p className={styles.paragraph}>
                  {`宁理杯是社团每年的主赛事${cupEdition ? `，到今年已经办到第 ${cupEdition} 届` : ''}。除了 CS2，社团也组织其他项目的内部赛和观赛活动。`}
                </p>
                <p className={styles.paragraph}>
                  {
                    '一场比赛跑起来需要的远不止十个人——解说、OB 导播、现场摄影、海报设计、赛程编排，每个位置都缺人。不打比赛也能加入。'
                  }
                </p>
                <div className={styles.joinLink}>
                  <ButtonLink href="#join" variant="primary">
                    联系社团，加入我们
                  </ButtonLink>
                </div>
              </div>

              <div className={styles.facts}>
                <div className={styles.fact}>
                  <span className={styles.factKey}>学校</span>
                  <span className={styles.factValue}>{setting.school}</span>
                </div>
                <div className={styles.fact}>
                  <span className={styles.factKey}>主赛事</span>
                  <span className={styles.factValue}>宁理杯 · CS2</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="wrap">
        <StatRow
          items={[
            { value: String(tournaments.length), unit: '届', key: '举办赛事' },
            { value: String(finished.length), unit: '届', key: '已完赛' },
            { value: String(photos.length), unit: '张', key: '现场照片' },
            { value: String(members.length), unit: '人', key: '核心团队' },
          ]}
        />
      </div>

      <section id="join" className={`section ${styles.joinSection}`}>
        <div className="wrap">
          <div data-rise>
            <div className={styles.join}>
              <div className={styles.joinText}>
                <h2>想加入？直接来找我们</h2>
                <p>选手、解说、导播、摄影、设计、赛事运营——都缺人。先进群聊聊。</p>
              </div>
              <div className={styles.contacts}>
                {qqGroup ? (
                  <div className={styles.contact}>
                    <span>QQ 群</span>
                    {qqGroup.number}
                    {qqGroup.number ? (
                      <CopyTextButton value={qqGroup.number} label="复制群号" />
                    ) : null}
                    {qqGroup.kind === 'invite' ? (
                      <a href={qqGroup.href} target="_blank" rel="noreferrer">
                        一键加群 ↗
                      </a>
                    ) : null}
                  </div>
                ) : null}
                {setting.contactWechat && setting.contactWechat !== '无' ? (
                  <div className={styles.contact}>
                    <span>微信</span>
                    {setting.contactWechat}
                    <CopyTextButton value={setting.contactWechat} label="复制微信号" />
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </section>

      {members.length > 0 ? (
        <section className="section">
          <div className="wrap">
            <div data-rise>
              <SectionHead title="谁在把比赛跑起来" lede="名单会随赛季更新，分工则一直清楚。" />
            </div>
            <div data-rise="2">
              <div className={styles.roles}>
                {members.map(member => (
                  <article key={member.id} className={styles.role}>
                    <div className={styles.roleName}>{member.role}</div>
                    <div className={styles.roleHolder}>
                      <Avatar name={member.name} size={40} />
                      {member.name}
                    </div>
                    {member.intro ? <p className={styles.roleIntro}>{member.intro}</p> : null}
                  </article>
                ))}
              </div>
            </div>
          </div>
        </section>
      ) : null}

      <div className="divider" />

      <section className="section">
        <div className="wrap">
          <div data-rise>
            <SectionHead title="最近发生了什么" />
          </div>
          <div data-rise="2">
            <PostList posts={posts} />
          </div>
        </div>
      </section>
    </>
  )
}
