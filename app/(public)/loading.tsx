'use client'

import { usePathname } from 'next/navigation'
import { HomeBackdrop } from '@/components/home/HomeBackdrop'
import { PageSkeleton } from '@/components/layout/PageSkeleton'

export default function Loading() {
  return usePathname() === '/' ? <HomeBackdrop /> : <PageSkeleton />
}
