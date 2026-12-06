import { MastheadFeature } from '@/components/domain/MastheadFeature'
import { PageMasthead } from '@/components/domain/Sections'
import { PostList } from '@/components/domain/PostList'
import { Empty } from '@/components/ui'
import { listPosts, safely } from '@/lib/queries/public'

export const revalidate = 300

export const metadata = { title: '动态' }

export default async function NewsPage() {
  const posts = await safely(() => listPosts(), [])
  const lead = posts.length > 1 ? (posts.find(post => post.pinned) ?? posts[0]) : null

  return (
    <>
      <PageMasthead
        title="公告与记录"
        lede="赛事通知、纳新、服务器变更都在这里。"
        density="compact"
        feature={
          lead ? (
            <MastheadFeature
              kicker={lead.pinned ? '置顶公告' : '最新公告'}
              title={lead.title}
              href={`/news/${lead.slug}`}
              action="读全文"
            >
              <span>{lead.summary}</span>
            </MastheadFeature>
          ) : null
        }
      />
      <section className="section">
        <div className="wrap">
          {posts.length > 0 ? <PostList posts={posts} /> : <Empty>还没有发布动态</Empty>}
        </div>
      </section>
    </>
  )
}
