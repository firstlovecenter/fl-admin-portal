/* eslint-disable jsx-a11y/alt-text */
import React from 'react'
import usePhotoSource from 'hooks/usePhotoSource'

export type LazyImageProps = {
  src: string
  size?: 'small' | 'large' | 'respond' | 'fullWidth'
  className?: string
  [key: string]: any
}

export const LAZY_IMAGE_PLACEHOLDER =
  'https://via.placeholder.com/150x150?text=No+Image'

// `size` is accepted for backwards compatibility with old call sites; it does
// not change the requested image.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const LazyImage = ({
  src,
  size,
  className,
  onError,
  ...rest
}: LazyImageProps) => {
  // Display copy through CloudFront first, then the original.
  const photo = usePhotoSource(src)

  return (
    <div className={'image-container ' + className}>
      <img
        src={src ? photo.src : LAZY_IMAGE_PLACEHOLDER}
        loading="lazy"
        onError={(e) => {
          photo.next(e.currentTarget.src)
          onError?.(e)
        }}
        {...rest}
      />
    </div>
  )
}

export default LazyImage

// Legacy export for backwards compatibility during migration
export { LazyImage as CloudinaryImage }
export type { LazyImageProps as CloudinaryImageProps }
