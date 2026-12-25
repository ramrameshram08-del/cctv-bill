import { AlertTriangle, CheckCircle2, Info, RefreshCw } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, Skeleton } from '@/components/ui/primitives'
import { cn } from '@/lib/utils'

export function AlertBanner({
  variant = 'info',
  title,
  children,
  className,
}: {
  variant?: 'info' | 'warning' | 'danger' | 'success'
  title?: string
  children: ReactNode
  className?: string
}) {
  const styles = {
    info: 'border-[rgb(var(--accent))]/30 bg-[rgb(var(--accent-soft))] text-[rgb(var(--accent-soft-fg))]',
    warning: 'border-[rgb(var(--warning))]/30 bg-[rgb(var(--warning-soft))] text-[rgb(var(--warning))]',
    danger: 'border-[rgb(var(--danger))]/30 bg-[rgb(var(--danger-soft))] text-[rgb(var(--danger))]',
    success: 'border-[rgb(var(--success))]/30 bg-[rgb(var(--success-soft))] text-[rgb(var(--success))]',
  }[variant]
  const Icon =
    variant === 'success' ? CheckCircle2 : variant === 'info' ? Info : AlertTriangle
  return (
    <div role="alert" className={cn('flex gap-3 rounded-lg border p-3.5 text-sm', styles, className)}>
      <Icon className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1 space-y-0.5">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className="opacity-95">{children}</div>
      </div>
    </div>
  )
}

export function LoadingCard({ lines = 4 }: { lines?: number }) {
  return (
    <Card>
      <CardContent className="space-y-3 pt-5">
        {Array.from({ length: lines }).map((_, idx) => (
          <Skeleton key={idx} className={cn('h-4', idx === 0 ? 'w-1/3' : idx === lines - 1 ? 'w-2/3' : 'w-full')} />
        ))}
      </CardContent>
    </Card>
  )
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string
  message: string
  onRetry?: () => void
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[rgb(var(--danger-soft))] text-[rgb(var(--danger))]">
          <AlertTriangle className="h-5 w-5" />
        </div>
        <div className="space-y-1">
          <p className="font-semibold">{title}</p>
          <p className="max-w-md text-sm text-[rgb(var(--fg-muted))]">{message}</p>
        </div>
        {onRetry ? (
          <Button variant="outline" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" />
            Try again
          </Button>
        ) : null}
      </CardContent>
    </Card>
  )
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[rgb(var(--surface-muted))] text-[rgb(var(--fg-muted))]">
          {icon}
        </div>
        <div className="space-y-1">
          <p className="font-semibold">{title}</p>
          <p className="max-w-md text-sm text-[rgb(var(--fg-muted))]">{description}</p>
        </div>
        {action}
      </CardContent>
    </Card>
  )
}
