'use client'

import { usePathname } from 'next/navigation'
import { PageSkeleton } from '@/components/layout/PageSkeleton'

export default function Loading() {
  return <PageSkeleton masthead={!usePathname().startsWith('/admin')} />
}
