import Image from 'next/image'
import { qqGroupContact } from '@/lib/qq-group'
import { QqGroupJoin } from './QqGroupJoin'
import styles from './CommunityChannels.module.css'

const KOOK_WIDGET_URL = 'https://kookapp.cn/api/guilds/3715592670073195/widget.json'
const KOOK_INVITE_URL = 'https://kook.vip/f5xEe8'
const DOUYIN_URL =
  'https://www.douyin.com/user/MS4wLjABAAAAK_oJdWYhYr1B4f2dL0iz62o_pUmLFmrgCU0TSn-eDnpVenZMzEOgoJxTZB0q69HY'
const GITHUB_REPO_URL = 'https://github.com/Egger0/cs2cup'

async function getKookWidget() {
  try {
    const response = await fetch(KOOK_WIDGET_URL, { next: { revalidate: 300 } })
    if (!response.ok) return null

    const data: unknown = await response.json()
    if (typeof data !== 'object' || !data) return null

    const { invite_link: inviteLink, online_count: onlineCount } = data as Record<string, unknown>
    const online = Number(onlineCount)
    if (typeof inviteLink !== 'string' || !Number.isSafeInteger(online) || online < 0) return null

    const inviteUrl = new URL(inviteLink)
    if (inviteUrl.protocol !== 'https:' || inviteUrl.hostname !== 'kook.vip') return null

    return { inviteUrl: inviteUrl.href, onlineCount: online }
  } catch {
    return null
  }
}

export async function CommunityChannels({
  contactQq,
  className,
}: {
  contactQq: string | null
  className?: string
}) {
  const kook = await getKookWidget()
  const kookLabel = kook ? `加入 KOOK 社群，${kook.onlineCount} 人在线` : '加入 KOOK 社群'
  const qqGroup = qqGroupContact(contactQq)

  return (
    <div className={[styles.channels, className].filter(Boolean).join(' ')}>
      {qqGroup?.kind === 'invite' ? (
        <a
          className={styles.chip}
          href={qqGroup.href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={qqGroup.number ? `加入 QQ 群 ${qqGroup.number}` : '加入官方 QQ 群'}
        >
          <span className={styles.chipIcon} aria-hidden="true">
            <Image src="/brand/qq.svg" alt="" width={20} height={20} />
          </span>
          <span>加入 QQ 群</span>
          {qqGroup.number ? <small>{qqGroup.number}</small> : null}
        </a>
      ) : qqGroup?.kind === 'number' ? (
        <QqGroupJoin number={qqGroup.number} />
      ) : null}

      <a
        className={styles.chip}
        href={kook?.inviteUrl ?? KOOK_INVITE_URL}
        target="_blank"
        rel="noreferrer"
        aria-label={kookLabel}
      >
        <span className={styles.chipIcon} aria-hidden="true">
          <Image src="/brand/kook.svg" alt="" width={20} height={20} />
        </span>
        <span>KOOK</span>
        {kook ? <small>{kook.onlineCount} 在线</small> : null}
      </a>

      <span className={styles.douyin}>
        <a
          className={styles.chip}
          href={DOUYIN_URL}
          target="_blank"
          rel="noreferrer"
          aria-label="打开电竞社抖音主页"
        >
          <span className={styles.chipIcon} aria-hidden="true">
            <Image src="/brand/douyin.svg" alt="" width={20} height={20} />
          </span>
          <span>抖音</span>
          <small>主页</small>
        </a>
        <span className={styles.qr}>
          <Image
            src="/brand/douyin-qr.webp"
            alt="电竞社抖音关注码"
            width={168}
            height={168}
            loading="lazy"
            unoptimized
          />
          手机抖音扫码关注
        </span>
      </span>

      <a className={styles.chip} href={GITHUB_REPO_URL} target="_blank" rel="noopener noreferrer">
        <span className={`${styles.chipIcon} ${styles.githubIcon}`} aria-hidden="true">
          <Image src="/brand/github-mark.svg" alt="" width={14} height={14} />
        </span>
        <span>GitHub</span>
        <small>开源仓库</small>
      </a>
    </div>
  )
}
