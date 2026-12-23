import { ReactNode } from 'react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from 'components/ui/dialog'
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from 'components/ui/drawer'
import { useIsMobile } from 'hooks/use-mobile'

type ResponsiveSheetProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description: string
  footer: ReactNode
  children: ReactNode
  /**
   * When false the drawer cannot be swiped away. vaul's swipe-to-close bypasses
   * a parent that refuses `onOpenChange(false)` and leaves the sheet stuck
   * half-dragged, so a parent that blocks closing must say so here.
   */
  dismissible?: boolean
}

/** Bottom drawer below `md`, centred dialog from `md` up; only the body scrolls. */
const ResponsiveSheet = ({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
  dismissible = true,
}: ResponsiveSheetProps) => {
  const isMobile = useIsMobile()

  if (isMobile) {
    return (
      <Drawer open={open} onOpenChange={onOpenChange} dismissible={dismissible}>
        <DrawerContent
          data-testid="responsive-sheet-drawer"
          className="data-[vaul-drawer-direction=bottom]:max-h-[92svh]"
        >
          <DrawerHeader className="border-b border-border group-data-[vaul-drawer-direction=bottom]/drawer-content:text-left">
            <DrawerTitle>{title}</DrawerTitle>
            <DrawerDescription>{description}</DrawerDescription>
          </DrawerHeader>
          <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-5">
            {children}
          </div>
          <DrawerFooter className="border-t border-border pb-[calc(1rem+env(safe-area-inset-bottom))] sm:flex-row sm:justify-end">
            {footer}
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="responsive-sheet-dialog"
        showCloseButton={false}
        className="flex max-h-[90vh] flex-col gap-0 p-0 sm:max-w-lg"
      >
        <DialogHeader className="border-b border-border p-6 pb-4">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
        <DialogFooter className="border-t border-border px-6 py-4">
          {footer}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default ResponsiveSheet
