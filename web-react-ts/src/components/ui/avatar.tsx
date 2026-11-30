import * as React from 'react'
import { cn } from 'components/lib/utils'
import usePhotoSource from 'hooks/usePhotoSource'

const Avatar = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'relative flex h-10 w-10 shrink-0 overflow-hidden rounded-full',
      className
    )}
    {...props}
  />
))
Avatar.displayName = 'Avatar'

const AvatarImage = React.forwardRef<
  HTMLImageElement,
  React.ImgHTMLAttributes<HTMLImageElement>
>(({ className, alt = '', src, onError, onLoad, ...props }, ref) => {
  // Display copy through CloudFront first, then the original; only when both
  // fail does the avatar hide and let AvatarFallback show.
  const photo = usePhotoSource(src)

  if (!src || photo.failed || !photo.src) return null

  return (
    <img
      ref={ref}
      src={photo.src}
      alt={alt}
      onLoad={onLoad}
      onError={(e) => {
        photo.next(e.currentTarget.src)
        onError?.(e)
      }}
      className={cn(
        'absolute inset-0 aspect-square h-full w-full object-cover',
        className
      )}
      {...props}
    />
  )
})
AvatarImage.displayName = 'AvatarImage'

const AvatarFallback = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'flex h-full w-full items-center justify-center rounded-full bg-muted text-sm font-medium text-muted-foreground',
      className
    )}
    {...props}
  />
))
AvatarFallback.displayName = 'AvatarFallback'

export { Avatar, AvatarImage, AvatarFallback }
