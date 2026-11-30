import React, { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Expand, X } from 'lucide-react'
import { cn } from 'components/lib/utils'
import { Button } from 'components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from 'components/ui/dialog'
import usePhotoSource from 'hooks/usePhotoSource'
import { originalUrlFor } from 'lib/photo-url'

export type PhotoProps = Omit<
  React.ImgHTMLAttributes<HTMLImageElement>,
  'src'
> & {
  /** The stored photo URL (S3 or CloudFront, original form). */
  src: string | null | undefined
  /**
   * Adds an "Open original" control that shows the full-resolution file in
   * an in-app full-screen viewer. Use on evidence photos (banking slips,
   * selfies, bussing pictures) where the detail matters.
   */
  openOriginal?: boolean
  /** Extra classes for the "Open original" button. */
  openOriginalClassName?: string
}

export type OpenOriginalButtonProps = {
  /** The stored photo URL (S3, CloudFront or display copy). */
  src: string | null | undefined
  alt?: string
  className?: string
}

/**
 * "Open original" control: shows the full-resolution file in an in-app
 * full-screen viewer (no new tab, so it works in the installed PWA). Tap the
 * picture to switch between fit-to-screen and actual size. Renders nothing
 * when there is no photo.
 */
export const OpenOriginalButton = ({
  src,
  alt = '',
  className,
}: OpenOriginalButtonProps) => {
  const { t } = useTranslation()
  const [viewerOpen, setViewerOpen] = useState(false)
  const [actualSize, setActualSize] = useState(false)
  const original = originalUrlFor(src)

  if (!original) return null

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        className={cn(
          'min-h-11 gap-2 px-3 text-sm text-muted-foreground',
          className
        )}
        onClick={() => {
          setActualSize(false)
          setViewerOpen(true)
        }}
      >
        <Expand className="size-4" aria-hidden />
        {t('shared.photo.openOriginal')}
      </Button>
      <Dialog open={viewerOpen} onOpenChange={setViewerOpen}>
        <DialogContent
          showCloseButton={false}
          className="flex h-[100dvh] w-screen max-w-none flex-col gap-0 rounded-none border-0 bg-black p-0 sm:max-w-none"
        >
          <div
            className="flex items-center justify-between gap-2 px-2 text-white"
            style={{ paddingTop: 'env(safe-area-inset-top)' }}
          >
            <DialogTitle className="truncate px-2 text-base font-medium text-white">
              {t('shared.photo.originalTitle')}
            </DialogTitle>
            <DialogClose asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 text-white hover:bg-white/10 hover:text-white"
                aria-label={t('shared.photo.close')}
              >
                <X className="size-6" aria-hidden />
              </Button>
            </DialogClose>
          </div>
          <div
            className={cn(
              'min-h-0 flex-1',
              actualSize
                ? 'overflow-auto'
                : 'flex items-center justify-center overflow-hidden'
            )}
            style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
          >
            <button
              type="button"
              className={cn(
                'block',
                actualSize ? 'cursor-zoom-out' : 'h-full w-full cursor-zoom-in'
              )}
              onClick={() => setActualSize((v) => !v)}
            >
              <img
                src={original}
                alt={alt || t('shared.photo.originalTitle')}
                className={cn(
                  actualSize ? 'max-w-none' : 'h-full w-full object-contain'
                )}
              />
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * Shows the screen-size display copy of a stored photo through CloudFront,
 * falling back to the original when the copy is not there yet. The <img>
 * keeps the caller's className, so swapping a raw <img> for <Photo> does not
 * change the layout.
 */
const Photo = ({
  src,
  alt = '',
  openOriginal = false,
  openOriginalClassName,
  onError,
  ...imgProps
}: PhotoProps) => {
  const { src: current, next } = usePhotoSource(src)

  return (
    <>
      <img
        src={current}
        alt={alt}
        onError={(e) => {
          next(e.currentTarget.src)
          onError?.(e)
        }}
        {...imgProps}
      />
      {openOriginal ? (
        <OpenOriginalButton
          src={src}
          alt={alt}
          className={openOriginalClassName}
        />
      ) : null}
    </>
  )
}

export default Photo
