import { useTranslation } from 'react-i18next'
import { Skeleton } from 'components/ui/skeleton'

type LoadingScreenProps = {
  text?: string
}

const LoadingScreen = ({ text }: LoadingScreenProps) => {
  const { t } = useTranslation()
  const label = text ?? t('shared.loading')

  return (
    <div
      role="status"
      aria-busy="true"
      aria-label={label}
      className="mx-auto flex min-h-svh w-full max-w-5xl flex-col gap-6 bg-background px-4 py-8 sm:px-6 lg:px-8"
    >
      {/* Header skeleton */}
      <div className="space-y-2.5">
        <Skeleton className="h-3.5 w-28" />
        <Skeleton className="h-8 w-56 max-w-full" />
        {text ? (
          <p className="text-sm text-muted-foreground">{text}</p>
        ) : (
          <span className="sr-only">{label}</span>
        )}
      </div>

      {/* Summary cards skeleton */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-20" />
          <Skeleton className="h-3 w-32" />
        </div>
        <div className="space-y-3 rounded-xl border border-border bg-card p-5">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-8 w-16" />
          <Skeleton className="h-3 w-28" />
        </div>
        <div className="hidden space-y-3 rounded-xl border border-border bg-card p-5 lg:block">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-24" />
          <Skeleton className="h-3 w-36" />
        </div>
      </div>

      {/* Main list / content skeleton */}
      <div className="space-y-3 rounded-xl border border-border bg-card p-5">
        <Skeleton className="h-5 w-40" />
        <div className="space-y-3 pt-2">
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-full rounded-lg" />
          <Skeleton className="h-12 w-3/4 rounded-lg" />
        </div>
      </div>
    </div>
  )
}

export default LoadingScreen
