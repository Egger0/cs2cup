import type { Metadata } from 'next'
import { Newyear2027Client } from '@/components/newyear-2027/Newyear2027Client'

export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: '2027 · 电竞社跨年开箱',
  description: '宁波理工电竞社 2027 跨年限定武器箱抽奖活动，登录即可体验 CS2 武器箱开箱。',
  robots: { index: false, follow: false, nocache: true },
}

export default function Newyear2027Page() {
  return <Newyear2027Client />
}
