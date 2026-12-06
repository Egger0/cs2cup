import type { CSSProperties, ReactNode } from 'react'
import theme from '@/app/site-theme.module.css'
import { ruleBodySegments } from '@/lib/rule-links'
import type { FaqItem, RuleItem } from '@/lib/types'
import arrival from './Arrival.module.css'
import styles from './Sections.module.css'

interface HeadingCopy {
  meta?: string
  title: ReactNode
  lede?: string
}

export function PageMasthead({
  meta,
  title,
  lede,
  tone,
  art,
  children,
  feature,
  density = 'spacious',
  plain = false,
}: HeadingCopy & {
  tone?: string
  art?: ReactNode
  children?: ReactNode
  feature?: ReactNode
  density?: 'spacious' | 'compact'
  plain?: boolean
}) {
  if (plain)
    return (
      <header
        className={`${styles.pageHead} ${density === 'compact' ? styles.pageHeadCompact : ''}`}
      >
        {meta ? <span className={styles.meta}>{meta}</span> : null}
        <h1 className={styles.pageTitle}>{title}</h1>
        {lede ? <p className={styles.pageLede}>{lede}</p> : null}
      </header>
    )
  return (
    <header
      className={arrival.arrival}
      data-arrival
      data-density={density}
      style={tone ? ({ '--tone': tone } as CSSProperties) : undefined}
    >
      <div className={arrival.sky} aria-hidden="true" />
      {art ? (
        <div className={arrival.art} aria-hidden="true">
          {art}
        </div>
      ) : null}
      <div
        className={`wrap ${theme.dark} ${arrival.copy}`}
        data-featured={feature ? '' : undefined}
      >
        <div className={arrival.lead}>
          {meta ? <span className={arrival.meta}>{meta}</span> : null}
          <h1 className={arrival.title}>{scriptRuns(title)}</h1>
          {lede ? <p className={arrival.lede}>{lede}</p> : null}
          {children ? <div className={arrival.aside}>{children}</div> : null}
        </div>
        {feature ? <div className={arrival.feature}>{feature}</div> : null}
      </div>
    </header>
  )
}

function scriptRuns(title: ReactNode) {
  if (typeof title !== 'string') return title
  const runs =
    title.match(/\s+|[\x21-\x7e]+|[^\s\x21-\x7e届杯与，、：]*[届杯与，、：]+|[^\s\x21-\x7e]+/g) ??
    []
  if (runs.filter(run => run.trim()).length < 2) return title
  return runs.map((run, index) =>
    run.trim() && run.length <= 7 ? (
      <span key={index} className={arrival.run}>
        {run}
      </span>
    ) : (
      run
    ),
  )
}

export function SectionHead({ meta, title, lede }: HeadingCopy) {
  return (
    <div className={styles.head}>
      {meta ? <span className={styles.meta}>{meta}</span> : null}
      <h2 className={styles.title}>{title}</h2>
      {lede ? <p className={styles.lede}>{lede}</p> : null}
    </div>
  )
}

interface StatItem {
  value: string
  unit?: string
  key: string
}

export function StatRow({ items }: { items: StatItem[] }) {
  return (
    <div className={styles.stats}>
      {items.map(item => (
        <div key={item.key} className={styles.stat}>
          <div>
            <span className={styles.statValue}>{item.value}</span>
            {item.unit ? <span className={styles.statUnit}>{item.unit}</span> : null}
          </div>
          <div className={styles.statKey}>{item.key}</div>
        </div>
      ))}
    </div>
  )
}

export function RuleGrid({ rules }: { rules: RuleItem[] }) {
  return (
    <div className={styles.rules}>
      {rules.map(rule => (
        <article key={rule.title} className={styles.rule}>
          <div className={styles.ruleLabel}>{rule.label}</div>
          <h3 className={styles.ruleTitle}>{rule.title}</h3>
          <p className={styles.ruleBody}>
            {ruleBodySegments(rule.body).map((segment, index) =>
              segment.kind === 'link' ? (
                <a
                  key={`${segment.href}-${index}`}
                  href={segment.href}
                  target="_blank"
                  rel="noreferrer"
                >
                  {segment.value}
                </a>
              ) : (
                segment.value
              ),
            )}
          </p>
        </article>
      ))}
    </div>
  )
}

export function FaqList({ faqs }: { faqs: FaqItem[] }) {
  return (
    <div className={styles.faq}>
      {faqs.map(faq => (
        <details key={faq.question} className={styles.faqItem}>
          <summary>
            {faq.question}
            <span className={styles.faqSign} aria-hidden>
              +
            </span>
          </summary>
          <p className={styles.faqBody}>{faq.answer}</p>
        </details>
      ))}
    </div>
  )
}
