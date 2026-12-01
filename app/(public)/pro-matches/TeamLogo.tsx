'use client'

import Image from 'next/image'
import { useState } from 'react'
import styles from './pro-matches.module.css'

export default function TeamLogo({ src, team }: { src: string | null; team: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <span className={styles.logo} aria-hidden="true">
      {src && !failed ? (
        <Image
          src={src}
          alt=""
          width={30}
          height={30}
          unoptimized
          onError={() => setFailed(true)}
        />
      ) : (
        <span>{Array.from(team.trim()).slice(0, 2).join('').toUpperCase()}</span>
      )}
    </span>
  )
}
