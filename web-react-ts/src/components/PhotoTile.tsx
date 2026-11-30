import { useTranslation } from 'react-i18next'
import { VisuallyHidden } from 'radix-ui'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from 'components/ui/dialog'
import Photo from 'components/Photo'
import { originalUrlFor } from 'lib/photo-url'

export type PhotoTileProps = {
  src: string
  label: string
  shape?: 'rect' | 'square'
}

/**
 * Tap-to-expand evidence photo (treasurer selfie, family picture, banking
 * slip, on-stage pictures). The tile shows the screen-size display copy
 * (falling back to the original); tapping it opens the full-resolution
 * original in an in-app dialog.
 */
const PhotoTile = ({ src, label, shape = 'rect' }: PhotoTileProps) => {
  const { t } = useTranslation()
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label={t('services.details.expandPhoto', { label })}
          className={
            shape === 'square'
              ? 'group relative aspect-square w-full overflow-hidden rounded-lg ring-offset-background transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'
              : 'group relative h-44 w-full overflow-hidden rounded-lg ring-offset-background transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2'
          }
        >
          <Photo
            src={src}
            alt={label}
            loading="lazy"
            className="h-full w-full object-cover object-top transition group-hover:scale-[1.02] group-active:scale-[0.99]"
          />
        </button>
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="max-w-3xl border-0 bg-transparent p-0 shadow-none sm:max-w-3xl"
      >
        <VisuallyHidden.Root>
          <DialogTitle>{label}</DialogTitle>
        </VisuallyHidden.Root>
        <img
          src={originalUrlFor(src)}
          alt={label}
          className="h-auto max-h-[85vh] w-full rounded-lg object-contain"
        />
      </DialogContent>
    </Dialog>
  )
}

export default PhotoTile
