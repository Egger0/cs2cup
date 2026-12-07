import Link, { type LinkProps } from 'next/link'
import type { AnchorHTMLAttributes, ButtonHTMLAttributes, Ref } from 'react'
import styles from './Button.module.css'
import { GlassFill } from './GlassFill'

type ButtonVariant = 'primary' | 'ghost' | 'danger'
type ButtonSize = 'md' | 'mini'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant
  size?: ButtonSize
  ref?: Ref<HTMLButtonElement>
}

type ButtonLinkProps = LinkProps &
  Omit<AnchorHTMLAttributes<HTMLAnchorElement>, keyof LinkProps> & {
    variant?: ButtonVariant
    size?: ButtonSize
  }

function buttonClasses(variant: ButtonVariant, size: ButtonSize, className?: string) {
  return [styles.button, styles[variant], size === 'mini' ? styles.mini : '', className]
    .filter(Boolean)
    .join(' ')
}

export function Button({
  variant = 'ghost',
  size = 'md',
  className,
  children,
  ...props
}: ButtonProps) {
  const glass = variant === 'primary'
  return (
    <button
      className={buttonClasses(variant, size, className)}
      data-glass-host={glass ? '' : undefined}
      {...props}
    >
      {glass ? <GlassFill disabled={props.disabled} /> : null}
      {children}
    </button>
  )
}

export function ButtonLink({
  variant = 'ghost',
  size = 'md',
  className,
  children,
  ...props
}: ButtonLinkProps) {
  const glass = variant === 'primary'
  return (
    <Link
      className={buttonClasses(variant, size, className)}
      data-glass-host={glass ? '' : undefined}
      {...props}
    >
      {glass ? <GlassFill /> : null}
      {children}
    </Link>
  )
}
