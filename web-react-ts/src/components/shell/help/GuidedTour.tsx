import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowLeft, ArrowRight, Compass, X } from 'lucide-react'
import { Button } from 'components/ui/button'
import { MemberContext } from 'contexts/MemberContext'
import { useOptionalChurchRoleScope } from 'contexts/ChurchRoleScopeContext'
import { getTourStepsForUser, markTourCompleted } from './help-registry'

interface GuidedTourProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onMobileNavOpenChange?: (open: boolean) => void
}

interface SpotlightRect {
  top: number
  left: number
  width: number
  height: number
}

const SPOTLIGHT_PADDING = 6
const CARD_WIDTH = 340
const CARD_ESTIMATED_HEIGHT = 220
const VIEWPORT_MARGIN = 16
const MOBILE_BREAKPOINT_PX = 768

const MOBILE_DRAWER_TARGETS = new Set([
  'shell-search',
  'shell-primary-nav',
  'shell-scope-picker',
])

const isMobileViewport = () =>
  typeof window !== 'undefined' && window.innerWidth < MOBILE_BREAKPOINT_PX

const isElementVisibleInViewport = (el: HTMLElement): DOMRect | null => {
  const rect = el.getBoundingClientRect()
  if (rect.width <= 0 || rect.height <= 0) return null
  if (typeof window !== 'undefined') {
    if (rect.right <= 0 || rect.left >= window.innerWidth) return null
  }
  return rect
}

const findVisibleTarget = (
  target?: string
): { el: HTMLElement; rect: SpotlightRect } | null => {
  if (!target || typeof document === 'undefined') return null
  const nodes = document.querySelectorAll<HTMLElement>(`[data-tour="${target}"]`)
  for (const el of Array.from(nodes)) {
    const rect = isElementVisibleInViewport(el)
    if (!rect) continue
    return {
      el,
      rect: {
        top: Math.max(0, rect.top - SPOTLIGHT_PADDING),
        left: Math.max(0, rect.left - SPOTLIGHT_PADDING),
        width: rect.width + SPOTLIGHT_PADDING * 2,
        height: rect.height + SPOTLIGHT_PADDING * 2,
      },
    }
  }
  return null
}

const hasVisibleFloatingHelpButton = (): boolean => {
  if (typeof document === 'undefined') return false
  const el = document.querySelector<HTMLElement>(
    '[data-tour-floating-help="true"]'
  )
  return Boolean(el && isElementVisibleInViewport(el))
}

const computeCardPosition = (rect: SpotlightRect | null) => {
  if (!rect || typeof window === 'undefined') return null

  const vw = window.innerWidth
  const vh = window.innerHeight
  const cardWidth = Math.min(CARD_WIDTH, vw - VIEWPORT_MARGIN * 2)

  // Prefer placing the card to the right of sidebar elements when space allows
  const fitsRight =
    rect.left + rect.width + 16 + cardWidth <= vw - VIEWPORT_MARGIN
  if (fitsRight) {
    const top = Math.min(
      Math.max(rect.top, VIEWPORT_MARGIN),
      vh - CARD_ESTIMATED_HEIGHT - VIEWPORT_MARGIN
    )
    return {
      top,
      left: rect.left + rect.width + 16,
      width: cardWidth,
    }
  }

  // Otherwise place below or above the target, clamped inside viewport
  const left = Math.min(
    Math.max(rect.left, VIEWPORT_MARGIN),
    vw - cardWidth - VIEWPORT_MARGIN
  )
  const fitsBelow =
    rect.top + rect.height + 16 + CARD_ESTIMATED_HEIGHT <= vh - VIEWPORT_MARGIN
  const fitsAbove = rect.top - 16 - CARD_ESTIMATED_HEIGHT >= VIEWPORT_MARGIN

  let top: number
  if (fitsBelow) {
    top = rect.top + rect.height + 16
  } else if (fitsAbove) {
    top = rect.top - CARD_ESTIMATED_HEIGHT - 16
  } else {
    // Tall target (e.g. primary nav group on short mobile screen): anchor to bottom
    top = Math.max(VIEWPORT_MARGIN, vh - CARD_ESTIMATED_HEIGHT - VIEWPORT_MARGIN)
  }

  return { top, left, width: cardWidth }
}

export const GuidedTour = ({
  open,
  onOpenChange,
  onMobileNavOpenChange,
}: GuidedTourProps) => {
  const { t } = useTranslation()
  const memberContext = useContext(MemberContext)
  const currentUser = memberContext?.currentUser
  const scopeContext = useOptionalChurchRoleScope()
  const hasScopeOptions = (scopeContext?.roleChurchOptions.length ?? 0) > 0

  const steps = useMemo(
    () => getTourStepsForUser(currentUser?.roles, hasScopeOptions),
    [currentUser?.roles, hasScopeOptions]
  )

  const [stepIndex, setStepIndex] = useState(0)
  const [targetRect, setTargetRect] = useState<SpotlightRect | null>(null)

  const currentStep = steps[stepIndex] ?? steps[0]

  const finishTour = useCallback(() => {
    markTourCompleted(currentUser?.id)
    onMobileNavOpenChange?.(false)
    onOpenChange(false)
  }, [currentUser?.id, onMobileNavOpenChange, onOpenChange])

  // Reset to first step whenever tour opens
  useEffect(() => {
    if (open) {
      setStepIndex(0)
    }
  }, [open])

  // On mobile viewports, automatically open/close the MobileNav drawer so the
  // tour can highlight the real Search, Nav, Scope Picker, and Help items.
  useEffect(() => {
    if (!onMobileNavOpenChange) return
    if (!open || !currentStep) {
      return
    }
    if (!isMobileViewport()) return

    const target = currentStep.target
    if (!target) {
      onMobileNavOpenChange(false)
      return
    }

    if (MOBILE_DRAWER_TARGETS.has(target)) {
      onMobileNavOpenChange(true)
      return
    }

    if (target === 'shell-help-trigger') {
      // Spotlight the floating mobile '?' button when present; otherwise open
      // the drawer to highlight the Help & Guide item inside MobileNav.
      onMobileNavOpenChange(!hasVisibleFloatingHelpButton())
      return
    }

    onMobileNavOpenChange(false)
  }, [open, currentStep, onMobileNavOpenChange])

  // Track spotlight target geometry (including across MobileNav slide-in animations)
  useEffect(() => {
    if (!open || !currentStep) {
      setTargetRect(null)
      return
    }

    let scrolledTarget: HTMLElement | null = null

    const update = (allowScroll = false) => {
      const found = findVisibleTarget(currentStep.target)
      if (!found) {
        setTargetRect(null)
        return
      }
      if (
        allowScroll &&
        scrolledTarget !== found.el &&
        typeof found.el.scrollIntoView === 'function'
      ) {
        scrolledTarget = found.el
        found.el.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }
      setTargetRect(found.rect)
    }

    update(true)

    const rafId = window.requestAnimationFrame(() => update(true))
    const settleTimers = [80, 220, 400, 560].map((delay) =>
      window.setTimeout(() => update(delay === 220), delay)
    )

    const onViewportChange = () => update(false)
    window.addEventListener('resize', onViewportChange)
    window.addEventListener('scroll', onViewportChange, true)

    return () => {
      window.cancelAnimationFrame(rafId)
      settleTimers.forEach((id) => window.clearTimeout(id))
      window.removeEventListener('resize', onViewportChange)
      window.removeEventListener('scroll', onViewportChange, true)
    }
  }, [open, currentStep])

  // Escape key closes and marks tour completed
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        finishTour()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, finishTour])

  if (!open || !currentStep || typeof document === 'undefined') {
    return null
  }

  const isFirst = stepIndex === 0
  const isLast = stepIndex === steps.length - 1
  const cardPos = computeCardPosition(targetRect)

  return createPortal(
    <AnimatePresence>
      <div
        className="pointer-events-auto fixed inset-0 z-[60]"
        role="dialog"
        aria-modal="true"
        aria-label={t('shell.tour.dialogLabel')}
      >
        {/* Backdrop — click outside to dismiss */}
        {targetRect ? (
          <>
            <div
              className="fixed inset-0"
              onClick={finishTour}
              aria-hidden="true"
            />
            <motion.div
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{
                opacity: 1,
                top: targetRect.top,
                left: targetRect.left,
                width: targetRect.width,
                height: targetRect.height,
              }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="pointer-events-none fixed rounded-xl ring-2 ring-primary"
              style={{
                boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.55)',
              }}
            />
          </>
        ) : (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={finishTour}
            className="fixed inset-0 bg-black/55 backdrop-blur-[1px]"
            aria-hidden="true"
          />
        )}

        {/* Tour Popover / Modal Card */}
        <motion.div
          key={currentStep.id}
          initial={{ opacity: 0, y: 8, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 8, scale: 0.98 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
          style={
            cardPos
              ? {
                  position: 'fixed',
                  top: cardPos.top,
                  left: cardPos.left,
                  width: cardPos.width,
                }
              : undefined
          }
          className={
            cardPos
              ? 'z-10 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-xl'
              : 'fixed left-1/2 top-1/2 z-10 w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-xl'
          }
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-primary">
              <Compass className="size-3.5" />
              <span>
                {t('shell.tour.stepCounter', {
                  current: stepIndex + 1,
                  total: steps.length,
                })}
              </span>
            </div>
            <button
              type="button"
              onClick={finishTour}
              aria-label={t('shared.actions.close')}
              className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-4" />
            </button>
          </div>

          <h2 className="mt-2 text-base font-semibold text-foreground">
            {t(currentStep.titleKey)}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {t(currentStep.descriptionKey)}
          </p>

          {/* Progress dots */}
          <div className="mt-4 flex items-center gap-1.5" aria-hidden="true">
            {steps.map((step, idx) => (
              <span
                key={step.id}
                className={
                  idx === stepIndex
                    ? 'h-1.5 w-5 rounded-full bg-primary transition-all'
                    : 'size-1.5 rounded-full bg-muted-foreground/30 transition-all'
                }
              />
            ))}
          </div>

          <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/60 pt-3.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={finishTour}
              className="text-muted-foreground"
            >
              {t('shell.tour.skip')}
            </Button>

            <div className="flex items-center gap-2">
              {!isFirst && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setStepIndex((i) => Math.max(0, i - 1))}
                  className="gap-1"
                >
                  <ArrowLeft className="size-3.5" />
                  {t('shell.tour.back')}
                </Button>
              )}
              {isLast ? (
                <Button type="button" size="sm" onClick={finishTour}>
                  {t('shell.tour.done')}
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  onClick={() =>
                    setStepIndex((i) => Math.min(steps.length - 1, i + 1))
                  }
                  className="gap-1"
                >
                  {t('shell.tour.next')}
                  <ArrowRight className="size-3.5" />
                </Button>
              )}
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  )
}
