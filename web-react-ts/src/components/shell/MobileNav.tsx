import { useContext } from 'react'
import { NavLink } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { motion } from 'motion/react'
import { ChevronDown, HelpCircle, LogOut, Moon, Search, Sun } from 'lucide-react'
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from 'components/ui/sheet'
import { cn } from 'components/lib/utils'
import SynagoLogo from 'components/SynagoLogo'
import { primaryNav, secondaryNav, type NavItem } from './navigation-config'
import { useAuth as useAuthContext } from 'contexts/AuthContext'
import useAuth from 'auth/useAuth'
import { MemberContext } from 'contexts/MemberContext'
import { hasOnlyRolesFrom } from 'permission-utils'
import { useTheme } from './ThemeProvider'
import { LanguageSwitcher } from './LanguageSwitcher'
import { LanguageSwitcherMenu } from './LanguageSwitcherMenu'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from 'components/ui/dropdown-menu'
import { ChurchRoleScopePicker } from './ChurchRoleScopePicker'
import { ChurchScopeNavItem } from './ChurchScopeNavItem'
import { Avatar, AvatarFallback, AvatarImage } from 'components/ui/avatar'

const containerVariants = {
  hidden: {},
  visible: {
    transition: { staggerChildren: 0.04, delayChildren: 0.1 },
  },
}

const itemVariants = {
  hidden: { opacity: 0, x: -10 },
  visible: { opacity: 1, x: 0, transition: { duration: 0.2, ease: 'easeOut' as const } },
}

const MobileNavItem = ({
  item,
  onClose,
}: {
  item: NavItem
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const Icon = item.icon
  const label = t(item.nameKey)
  return (
    <motion.div variants={itemVariants}>
      <NavLink
        to={item.to}
        end={item.to === '/'}
        onClick={onClose}
        aria-label={label}
        className={({ isActive }) =>
          cn(
            'flex min-h-11 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium transition-colors',
            isActive
              ? 'bg-sidebar-accent text-sidebar-accent-foreground'
              : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground'
          )
        }
      >
        {({ isActive }) => (
          <>
            <Icon
              className={cn(
                'size-4 shrink-0',
                isActive && item.accentClass ? item.accentClass : ''
              )}
            />
            {label}
          </>
        )}
      </NavLink>
    </motion.div>
  )
}

interface MobileNavProps {
  open: boolean
  onClose: () => void
  userName?: string
  userImageUrl?: string
  onOpenSearch?: () => void
  onOpenHelp?: () => void
  /** When true, the guided tour is driving the drawer — disable Radix modal focus/pointer lock so tour controls stay clickable. */
  tourActive?: boolean
}

export const MobileNav = ({
  open,
  onClose,
  userName,
  userImageUrl,
  onOpenSearch,
  onOpenHelp,
  tourActive = false,
}: MobileNavProps) => {
  const { t } = useTranslation()
  const { logout } = useAuthContext()
  const { isAuthorised } = useAuth()
  const { currentUser } = useContext(MemberContext)
  const { theme, toggleTheme } = useTheme()
  const isDarkMode = theme === 'dark'
  const accountName = userName?.trim() || t('nav.account')
  const initials = accountName
    .split(' ')
    .map((n) => n[0])
    .slice(0, 2)
    .join('')
  const userRoles = currentUser?.roles

  // Filter upstream rather than wrapping each item in <RoleView>: hidden
  // <RoleView> children would still occupy slots in the staggerChildren
  // index below, leaving visible gaps.
  const visibilityFor = (item: NavItem) => {
    if (item.hideForRoles && hasOnlyRolesFrom(userRoles, item.hideForRoles))
      return false
    if (item.roles && !isAuthorised(item.roles)) return false
    if (item.additionalRoles && !isAuthorised(item.additionalRoles))
      return false
    return true
  }
  const visiblePrimary = primaryNav.filter(visibilityFor)
  const visibleSecondary = secondaryNav.filter(visibilityFor)

  return (
    <Sheet
      open={open}
      modal={!tourActive}
      onOpenChange={(v) => {
        if (!v && !tourActive) onClose()
      }}
    >
      <SheetContent
        side="left"
        showCloseButton={false}
        onInteractOutside={tourActive ? (e) => e.preventDefault() : undefined}
        onEscapeKeyDown={tourActive ? (e) => e.preventDefault() : undefined}
        className="flex w-72 flex-col border-r border-sidebar-border bg-sidebar p-0"
      >
        <SheetHeader className="flex h-14 flex-row items-center gap-3 border-b border-sidebar-border px-4 space-y-0">
          <div className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-brand text-brand-foreground">
            <SynagoLogo className="h-4 w-4" />
          </div>
          <SheetTitle className="text-sm font-semibold text-sidebar-foreground leading-tight">
            Synago
            <span className="block text-xs font-normal text-sidebar-foreground/60">
              {t('nav.portalTagline')}
            </span>
          </SheetTitle>
        </SheetHeader>

        {/* Stagger relies on Radix Sheet unmounting content when closed.
            If forceMount is ever added to SheetPortal/SheetContent, add
            key={String(open)} here to guarantee remount on each open. */}
        <motion.nav
          className="flex flex-1 flex-col gap-px overflow-y-auto px-2 py-2 pb-24"
          initial="hidden"
          animate="visible"
          variants={containerVariants}
        >
          {onOpenSearch && (
            <motion.button
              type="button"
              data-tour="shell-search"
              variants={itemVariants}
              onClick={() => {
                onClose()
                onOpenSearch()
              }}
              aria-label={t('nav.openSearch')}
              className="mb-1.5 flex min-h-11 items-center gap-2.5 rounded-md border border-sidebar-border bg-sidebar-accent/40 px-2.5 text-sm font-medium text-sidebar-foreground/70 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground"
            >
              <Search className="size-4 shrink-0" />
              {t('nav.search')}
            </motion.button>
          )}

          <div data-tour="shell-primary-nav" className="flex flex-col gap-px">
            {visiblePrimary.map((item) => (
              <MobileNavItem key={item.to} item={item} onClose={onClose} />
            ))}
          </div>
          <motion.div
            variants={itemVariants}
            className="my-1.5 h-px bg-sidebar-border"
          />
          <motion.div variants={itemVariants} data-tour="shell-scope-picker">
            <ChurchRoleScopePicker />
          </motion.div>
          <motion.div variants={itemVariants}>
            <ChurchScopeNavItem variant="mobile" onNavigate={onClose} />
          </motion.div>
          {visibleSecondary.map((item) => (
            <MobileNavItem key={item.to} item={item} onClose={onClose} />
          ))}

          {onOpenHelp && (
            <motion.button
              type="button"
              data-tour="shell-help-trigger"
              variants={itemVariants}
              onClick={() => {
                onClose()
                onOpenHelp()
              }}
              aria-label={t('nav.openHelp')}
              className="flex min-h-11 items-center gap-2.5 rounded-md px-2.5 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
            >
              <HelpCircle className="size-4 shrink-0" />
              {t('nav.help')}
            </motion.button>
          )}

          <motion.div variants={itemVariants} className="mt-1.5">
            <LanguageSwitcher variant="row" align="start" side="top" />
          </motion.div>
        </motion.nav>

        <div className="absolute bottom-0 left-0 right-0 border-t border-sidebar-border px-4 py-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left hover:bg-sidebar-accent/70"
                aria-label={t('nav.openProfileMenu')}
              >
                <Avatar className="size-8 shrink-0 border border-sidebar-border/60">
                  {userImageUrl ? (
                    <AvatarImage src={userImageUrl} alt={accountName} />
                  ) : null}
                  <AvatarFallback className="bg-sidebar-accent text-xs font-semibold text-sidebar-foreground">
                    {initials}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="text-xs text-sidebar-foreground/60">
                    {t('nav.signedInAs')}
                  </p>
                  <p className="truncate text-sm font-medium text-sidebar-foreground">
                    {accountName}
                  </p>
                </div>
                <ChevronDown className="ml-auto size-4 shrink-0 text-sidebar-foreground/60" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side="top" align="start" className="w-56">
              <DropdownMenuLabel className="truncate">
                {accountName}
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={toggleTheme}>
                {isDarkMode ? (
                  <Sun className="size-4" />
                ) : (
                  <Moon className="size-4" />
                )}
                {isDarkMode ? t('nav.switchToLight') : t('nav.switchToDark')}
              </DropdownMenuItem>
              <LanguageSwitcherMenu />
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => {
                  logout()
                  onClose()
                }}
              >
                <LogOut className="size-4" />
                {t('nav.logOut')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </SheetContent>
    </Sheet>
  )
}
