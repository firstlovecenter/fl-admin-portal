import { useCallback, useMemo, useState } from 'react'
import { photoSources } from 'lib/photo-url'

export type PhotoSourceState = {
  /**
   * The URL to put in `src` right now. Once every source has failed it stays
   * on the last one (the original), so a plain <img> behaves as it did before
   * display copies existed; callers that hide broken images check `failed`.
   */
  src: string | undefined
  /**
   * Call from the <img> onError with `e.currentTarget.src`: moves to the next
   * source (display → original). An error for a src that is no longer the
   * current one (a late error from the previous photo) is ignored.
   */
  next: (failedSrc?: string) => void
  /** True once the display copy and the original have both failed. */
  failed: boolean
}

/**
 * Walks the display copy → original chain for a stored photo URL. The display
 * copy may not exist yet (made by a Lambda after upload; old photos are
 * backfilled later), so an image error falls back to the original, and only
 * when that fails too does the caller see `failed`.
 */
// <img>.src is the absolute, normalised form of what was set.
const sameUrl = (a: string, b: string | undefined) => {
  if (b === undefined) return false
  if (a === b) return true
  try {
    const base = typeof window !== 'undefined' ? window.location.href : undefined
    return new URL(a, base).href === new URL(b, base).href
  } catch {
    return false
  }
}

const usePhotoSource = (url: string | null | undefined): PhotoSourceState => {
  const sources = useMemo(() => photoSources(url), [url])
  // Keyed on the URL so a new photo starts again at its display copy on the
  // very first render, without a stale index from the previous photo.
  const [attempt, setAttempt] = useState<{ url: typeof url; index: number }>({
    url,
    index: 0,
  })
  const index = attempt.url === url ? attempt.index : 0

  const next = useCallback(
    (failedSrc?: string) => {
      setAttempt((prev) => {
        const prevIndex = prev.url === url ? prev.index : 0
        const current = sources[Math.min(prevIndex, sources.length - 1)]
        if (failedSrc !== undefined && !sameUrl(failedSrc, current)) {
          return prev
        }
        return { url, index: Math.min(prevIndex + 1, sources.length) }
      })
    },
    [url, sources]
  )

  return {
    src: sources[Math.min(index, sources.length - 1)],
    next,
    failed: index >= sources.length,
  }
}

export default usePhotoSource
