import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CalendarDays,
  ChevronDown,
  ChevronsLeft,
  FolderOpen,
  Gauge,
  HelpCircle,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MapPin,
  Plane,
  Settings,
  User,
  UserCog,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type { LucideProps } from 'lucide-react';
import CrewNotificationBell from '../notifications/CrewNotificationBell';

export type ActiveScreen =
  | 'dashboard'
  | 'users'
  | 'scheduling'
  | 'aircraft'
  | 'airports'
  | 'flights'
  | 'flight-history'
  | 'crew'
  | 'maintenance'
  | 'optimization'
  | 'help'
  | 'profile';

type LucideComponent = React.ForwardRefExoticComponent<
  Omit<LucideProps, 'ref'> & React.RefAttributes<SVGSVGElement>
>;

interface MenuItem {
  id: ActiveScreen;
  label: string;
  icon: LucideComponent;
  badge?: string;
}

interface MenuSection {
  id: 'dashboard' | 'operations' | 'configuration' | 'tracking' | 'support';
  label?: string;
  icon: LucideComponent;
  items: MenuItem[];
}

interface SidebarProps {
  activeScreen: ActiveScreen;
  setActiveScreen: (screen: ActiveScreen) => void;
  user: { userName: string; email: string; role?: string; refUser?: string } | null;
  onLogout: () => void;
  isCollapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  isMobileViewport?: boolean;
}

export type AvailableRoles =
  | 'Admin'
  | 'Planificateur'
  | 'Regulator'
  | 'Crew_Member'
  | 'Maintenance_Engineer'
  | 'Product_Owner';

type UserRoleLabel =
  | 'Utilisateur'
  | 'Administrateur système'
  | 'Planificateur des vols'
  | 'Régulateur OCC'
  | 'Membre d’équipage'
  | 'Ingénieur maintenance'
  | 'Product Owner';

// =============================================================================
// MENU
// =============================================================================

const MENU_SECTIONS: MenuSection[] = [
  {
    id: 'dashboard',
    icon: FolderOpen,
    items: [
      { id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard },
    ],
  },
  {
    id: 'operations',
    label: 'Opérations',
    icon: CalendarClock,
    items: [
      { id: 'scheduling', label: 'Programmation des vols', icon: CalendarClock },
      { id: 'flights', label: 'Gestion des vols', icon: CalendarDays },
      { id: 'optimization', label: 'Optimisation automatique', icon: Gauge },
      { id: 'crew', label: 'Affectation des équipages', icon: Users },
      { id: 'maintenance', label: 'Planification maintenance', icon: Wrench },
    ],
  },
  {
    id: 'configuration',
    label: 'Paramétrage',
    icon: FolderOpen,
    items: [
      { id: 'users', label: 'Gestion des utilisateurs', icon: UserCog },
      { id: 'aircraft', label: 'Gestion des aéronefs', icon: Plane },
      { id: 'airports', label: 'Aéroports', icon: MapPin },
    ],
  },
  {
    id: 'tracking',
    label: 'Suivi',
    icon: History,
    items: [
      { id: 'flight-history', label: 'Historique des vols', icon: History },
    ],
  },
  {
    id: 'support',
    label: 'Support',
    icon: HelpCircle,
    items: [
      { id: 'help', label: 'Aide et support', icon: HelpCircle },
    ],
  },
];

const allowedScreens: Record<AvailableRoles, ActiveScreen[]> = {
  Admin: [
    'dashboard', 'users', 'scheduling', 'aircraft', 'airports', 'flights',
    'flight-history', 'crew', 'maintenance', 'optimization', 'help', 'profile',
  ],
  Planificateur: [
    'dashboard', 'scheduling', 'aircraft', 'airports', 'flights',
    'flight-history', 'crew', 'optimization', 'help', 'profile',
  ],
  Regulator: [
    'dashboard', 'scheduling', 'airports', 'flights', 'flight-history',
    'crew', 'optimization', 'help', 'profile',
  ],
  Crew_Member: ['dashboard', 'flights', 'flight-history', 'crew', 'help', 'profile'],
  Maintenance_Engineer: [
    'dashboard', 'scheduling', 'aircraft', 'maintenance',
    'optimization', 'help', 'profile',
  ],
  Product_Owner: [
    'dashboard', 'scheduling', 'aircraft', 'flight-history',
    'maintenance', 'optimization', 'help', 'profile',
  ],
};

const roleLabels: Record<AvailableRoles, UserRoleLabel> = {
  Admin: 'Administrateur système',
  Planificateur: 'Planificateur des vols',
  Regulator: 'Régulateur OCC',
  Crew_Member: 'Membre d’équipage',
  Maintenance_Engineer: 'Ingénieur maintenance',
  Product_Owner: 'Product Owner',
};

const normalizeRole = (role?: string): AvailableRoles | undefined => {
  if (!role) return undefined;
  const cleanRole = role.trim().toLowerCase();
  return (Object.keys(roleLabels) as AvailableRoles[]).find(
    (key) => key.toLowerCase() === cleanRole
  );
};

// =============================================================================
// PETITS COMPOSANTS
// =============================================================================

const BrandMark = ({ size = 'md' }: { size?: 'sm' | 'md' }) => (
  <div
    className={`flex shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-blue-700 to-blue-900 shadow-md shadow-blue-800/25 ring-1 ring-blue-600/30 ${
      size === 'sm' ? 'h-8 w-8' : 'h-9 w-9'
    }`}
  >
    <Plane className={`-rotate-45 text-white ${size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4'}`} />
  </div>
);

// Titre de marque textuel (remplace l'ancien logo image dans la sidebar).
const BrandTitle = ({ compact = false }: { compact?: boolean }) => (
  <div className="flex min-w-0 items-center gap-2.5">
    <BrandMark size={compact ? 'sm' : 'md'} />
    <span
      className={`min-w-0 font-bold tracking-tight text-blue-900 ${
        compact ? 'truncate text-sm' : 'text-[15px] leading-tight'
      }`}
    >
      Airline Flight Scheduling
    </span>
  </div>
);

const Avatar = ({
  initial,
  hasUser,
  size = 'md',
}: {
  initial: string;
  hasUser: boolean;
  size?: 'sm' | 'md';
}) => (
  <div className="relative shrink-0">
    <div
      className={`flex items-center justify-center overflow-hidden rounded-full bg-linear-to-br from-emerald-100 to-emerald-200 font-bold text-emerald-800 ring-2 ring-white ${
        size === 'sm' ? 'h-8 w-8 text-xs' : 'h-9 w-9 text-sm'
      }`}
    >
      {hasUser ? initial : <User className="h-4 w-4" />}
    </div>
    <span
      className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white"
      aria-hidden="true"
    />
  </div>
);

/* ============================================================================
 * SIDEBAR
 * ========================================================================== */

export const Sidebar: React.FC<SidebarProps> = ({
  activeScreen,
  setActiveScreen,
  user,
  onLogout,
  isCollapsed,
  onCollapsedChange,
  isMobileViewport = false,
}) => {
  const [isMobileOpen, setIsMobileOpen] = useState(false);
  const [isMobileProfileOpen, setIsMobileProfileOpen] = useState(false);
  const mobileProfileRef = useRef<HTMLDivElement>(null);

  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    dashboard: true,
    operations: true,
    configuration: true,
    tracking: true,
    support: true,
  });

  const userDisplayName = user?.userName?.trim() || 'Utilisateur';
  const userInitial = userDisplayName.charAt(0).toUpperCase();

  const currentRole = useMemo(() => normalizeRole(user?.role), [user?.role]);

  const userRoleLabel: UserRoleLabel = currentRole
    ? roleLabels[currentRole]
    : 'Utilisateur';

  const visibleSections = useMemo(() => {
    if (!currentRole) return [];
    return MENU_SECTIONS.map((section) => ({
      ...section,
      items: section.items.filter((item) =>
        allowedScreens[currentRole].includes(item.id)
      ),
    })).filter((section) => section.items.length > 0);
  }, [currentRole]);

  const handleNavigate = (screen: ActiveScreen) => {
    if (!currentRole) return;
    if (!allowedScreens[currentRole].includes(screen)) return;
    setActiveScreen(screen);
    setIsMobileOpen(false);
  };

  const toggleSection = (sectionId: string) => {
    setOpenSections((prev) => ({ ...prev, [sectionId]: !prev[sectionId] }));
  };

  useEffect(() => {
    if (!isMobileOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileOpen]);

  useEffect(() => {
    if (!isMobileProfileOpen) return;

    const handlePointerDown = (event: PointerEvent) => {
      if (!mobileProfileRef.current?.contains(event.target as Node)) {
        setIsMobileProfileOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsMobileProfileOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isMobileProfileOpen]);

  useEffect(() => {
    if (isMobileOpen) {
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = '';
      };
    }
  }, [isMobileOpen]);

  // ===========================================================================
  // ÉLÉMENT DE MENU
  // ===========================================================================

  const renderItem = (item: MenuItem, collapsed: boolean) => {
    const Icon = item.icon;
    const isActive = activeScreen === item.id;

    return (
      <button
        key={item.id}
        type="button"
        onClick={() => handleNavigate(item.id)}
        aria-current={isActive ? 'page' : undefined}
        aria-label={collapsed ? item.label : undefined}
        title={collapsed ? item.label : undefined}
        className={`group relative flex h-10 w-full cursor-pointer select-none items-center rounded-xl text-left text-[13px] outline-none transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-1 focus-visible:ring-offset-white ${
          collapsed ? 'justify-center' : 'gap-2.5 pl-2 pr-2.5'
        } ${
          isActive
            ? 'bg-blue-50 font-semibold text-blue-900 ring-1 ring-inset ring-blue-100'
            : 'font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900'
        }`}
      >
        {/* Indicateur latéral de l'élément actif */}
        <span
          aria-hidden="true"
          className={`absolute left-0 top-1/2 w-0.75 -translate-y-1/2 rounded-r-full bg-blue-700 transition-all duration-200 ${
            isActive ? 'h-5 opacity-100' : 'h-0 opacity-0'
          }`}
        />

        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors duration-150 ${
            isActive
              ? 'bg-white text-blue-700 shadow-sm shadow-blue-900/10 ring-1 ring-blue-100'
              : 'text-slate-400 group-hover:text-blue-600'
          }`}
        >
          <Icon className="h-4.5 w-4.5" strokeWidth={isActive ? 2.2 : 2} />
        </span>

        {!collapsed && (
          <>
            <span className="min-w-0 flex-1 truncate">{item.label}</span>
            {item.badge && (
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                  isActive ? 'bg-blue-100 text-blue-700' : 'bg-slate-100 text-slate-600'
                }`}
              >
                {item.badge}
              </span>
            )}
          </>
        )}
      </button>
    );
  };

  // ===========================================================================
  // SECTIONS
  // ===========================================================================

  const renderSections = (collapsed: boolean) => (
    <div className={collapsed ? 'space-y-2' : 'space-y-4'}>
      {visibleSections.map((section, index) => {
        const isOpen = collapsed || (openSections[section.id] ?? true);
        const sectionId = `sidebar-section-${section.id}${collapsed ? '-c' : ''}`;

        return (
          <div key={section.id}>
            {collapsed ? (
              index > 0 && <div className="mx-auto mb-2 h-px w-6 bg-slate-200" aria-hidden />
            ) : section.label ? (
              <button
                type="button"
                onClick={() => toggleSection(section.id)}
                aria-expanded={isOpen}
                aria-controls={sectionId}
                className="group/section mb-1.5 flex w-full cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-slate-400 outline-none transition-colors hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-400"
              >
                <span className="shrink-0">{section.label}</span>
                <span className="h-px flex-1 bg-slate-100 transition-colors group-hover/section:bg-blue-100" aria-hidden="true" />
                <ChevronDown
                  className={`h-3.5 w-3.5 shrink-0 transition-transform duration-200 ${
                    isOpen ? '' : '-rotate-90'
                  }`}
                />
              </button>
            ) : null}

            <div
              id={sectionId}
              className={`grid transition-[grid-template-rows] duration-200 ${
                isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
              }`}
            >
              <div className="space-y-0.5 overflow-hidden">
                {section.items.map((item) => renderItem(item, collapsed))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );

  // ===========================================================================
  // DÉCONNEXION
  // ===========================================================================

  const renderLogout = (collapsed: boolean) => (
    <button
      type="button"
      onClick={onLogout}
      title={collapsed ? 'Déconnexion' : undefined}
      aria-label="Déconnexion"
      className={`group flex h-10 w-full cursor-pointer items-center rounded-xl text-[13px] font-medium text-slate-600 outline-none transition-colors hover:bg-rose-50 hover:text-rose-700 focus-visible:ring-2 focus-visible:ring-rose-500/30 ${
        collapsed ? 'justify-center' : 'gap-2.5 pl-2 pr-2.5'
      }`}
    >
      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-slate-400 transition-colors group-hover:text-rose-600">
        <LogOut className="h-4.5 w-4.5" />
      </span>
      {!collapsed && <span>Déconnexion</span>}
    </button>
  );

  // Carte utilisateur (lecture seule) affichée dans le pied de la sidebar.
  const renderUserCard = (collapsed: boolean) =>
    user ? (
      collapsed ? (
        <div className="flex justify-center pb-2" title={`${userDisplayName} · ${userRoleLabel}`}>
          <Avatar initial={userInitial} hasUser size="sm" />
        </div>
      ) : (
        <div className="mb-2 flex min-w-0 items-center gap-2.5 rounded-xl border border-slate-100 bg-slate-50/80 px-2.5 py-2">
          <Avatar initial={userInitial} hasUser size="sm" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-slate-900" title={userDisplayName}>
              {userDisplayName}
            </p>
            <p className="truncate text-[11px] text-slate-500" title={userRoleLabel}>
              {userRoleLabel}
            </p>
          </div>
        </div>
      )
    ) : null;

  const renderFooter = (collapsed: boolean) => (
    <div className="shrink-0 border-t border-slate-100 p-3">
      {renderUserCard(collapsed)}
      {renderLogout(collapsed)}
    </div>
  );

  // ===========================================================================
  // MOBILE : TIROIR
  // ===========================================================================

  const renderMobileDrawer = () => (
    <>
      <div
        onClick={() => setIsMobileOpen(false)}
        aria-hidden="true"
        className={`fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-sm transition-opacity duration-300 md:hidden ${
          isMobileOpen ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
      />

      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Navigation principale"
        className={`fixed inset-y-0 left-0 z-50 flex w-[85%] max-w-xs flex-col overflow-hidden border-r border-slate-200 bg-white shadow-2xl shadow-slate-900/20 transition-transform duration-300 ease-out md:hidden ${
          isMobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between gap-2 border-b border-slate-100 pl-4 pr-3">
          <BrandTitle />
          <button
            type="button"
            onClick={() => setIsMobileOpen(false)}
            aria-label="Fermer le menu"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 outline-none transition-colors hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-400"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Navigation principale">
          {renderSections(false)}
        </nav>

        {renderFooter(false)}
      </aside>
    </>
  );

  // ===========================================================================
  // MOBILE : BARRE DU HAUT
  // ===========================================================================

  const renderMobileTopbar = () => (
    <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-slate-200/80 bg-white/90 px-3 shadow-sm shadow-slate-900/5 backdrop-blur-md md:hidden">
      <button
        type="button"
        onClick={() => setIsMobileOpen(true)}
        aria-label="Ouvrir le menu"
        aria-expanded={isMobileOpen}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-slate-600 outline-none transition-colors hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-400"
      >
        <Menu className="h-5 w-5" />
      </button>

      <div className="flex min-w-0 flex-1 items-center justify-center gap-2">
        <BrandTitle compact />
      </div>

      <div className="flex shrink-0 items-center gap-1 sm:gap-2">
        {isMobileViewport && currentRole === 'Crew_Member' && user?.refUser && (
          <CrewNotificationBell userRef={user.refUser} />
        )}
        <div className="relative shrink-0" ref={mobileProfileRef}>
        <button
          type="button"
          onClick={() => setIsMobileProfileOpen((open) => !open)}
          aria-label={`Compte de ${userDisplayName}`}
          aria-haspopup="menu"
          aria-expanded={isMobileProfileOpen}
          title="Compte et déconnexion"
          className="flex h-10 w-10 items-center justify-center rounded-full outline-none transition hover:bg-emerald-50 focus-visible:ring-2 focus-visible:ring-emerald-500/50"
        >
          <Avatar initial={userInitial} hasUser={Boolean(user)} size="sm" />
        </button>
        {isMobileProfileOpen && (
          <div
            role="menu"
            aria-label="Menu du compte utilisateur"
            className="absolute right-0 top-[calc(100%+0.5rem)] z-[80] w-[min(19rem,calc(100vw-1.25rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white text-slate-900 shadow-2xl shadow-slate-900/15"
          >
            {/* Bandeau de profil sobre, visible sur petits écrans. */}
            <div className="relative border-b border-emerald-100 bg-emerald-50/60 px-4 pb-3.5 pt-4">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-white text-base font-bold text-emerald-700 shadow-sm">
                  {userInitial}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-slate-900" title={userDisplayName}>
                    {userDisplayName}
                  </p>
                  {user?.email && (
                    <p className="mt-0.5 truncate text-[11px] text-slate-500" title={user.email}>
                      {user.email}
                    </p>
                  )}
                </div>
              </div>
              <div className="mt-3 flex items-center gap-2">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden="true" />
                  <span className="truncate">{userRoleLabel}</span>
                </span>
              </div>
            </div>
            <div className="p-2.5">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsMobileProfileOpen(false);
                  setActiveScreen('profile');
                }}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-semibold text-slate-700 outline-none transition hover:bg-slate-50 active:bg-slate-100 focus-visible:ring-2 focus-visible:ring-emerald-500/30"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
                  <Settings className="h-4 w-4" />
                </span>
                <span className="flex-1">Paramètres du profil</span>
                <ChevronDown className="h-3.5 w-3.5 -rotate-90 text-slate-400" />
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsMobileProfileOpen(false);
                  onLogout();
                }}
                className="flex min-h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-[13px] font-semibold text-rose-600 outline-none transition hover:bg-rose-50 active:bg-rose-100 focus-visible:ring-2 focus-visible:ring-rose-500/30"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center">
                  <LogOut className="h-4 w-4" />
                </span>
                <span className="flex-1">Se déconnecter</span>
                <ChevronDown className="h-3.5 w-3.5 -rotate-90 text-rose-400" />
              </button>
            </div>
          </div>
        )}
        </div>
      </div>
    </header>
  );

  // ===========================================================================
  // RENDER
  // ===========================================================================

  return (
    <>
      {renderMobileTopbar()}
      {renderMobileDrawer()}

      <aside
        className={`fixed left-0 top-0 z-30 hidden h-screen flex-col border-r border-slate-200/80 bg-white shadow-[1px_0_12px_-4px_rgb(23_57_78/0.08)] transition-[width] duration-300 ease-in-out md:flex ${
          isCollapsed ? 'w-19' : 'w-64'
        }`}
      >
        {/* En-tête : marque + bouton de repli */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-slate-100 ${
            isCollapsed ? 'justify-center px-2' : 'justify-between gap-2 pl-4 pr-3'
          }`}
        >
          {isCollapsed ? (
            <button
              type="button"
              onClick={() => onCollapsedChange(false)}
              title="Agrandir le menu"
              aria-label="Agrandir le menu"
              className="cursor-pointer rounded-xl outline-none transition-transform duration-150 hover:scale-105 focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2"
            >
              <BrandMark />
            </button>
          ) : (
            <>
              <BrandTitle />

              <button
                type="button"
                onClick={() => onCollapsedChange(true)}
                title="Réduire le menu"
                aria-label="Réduire le menu"
                className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-transparent text-slate-400 outline-none transition-colors hover:border-blue-100 hover:bg-blue-50 hover:text-blue-700 focus-visible:ring-2 focus-visible:ring-blue-400"
              >
                <ChevronsLeft className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        {/* Navigation */}
        <nav
          className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-3 py-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          aria-label="Navigation principale"
        >
          {renderSections(isCollapsed)}
        </nav>

        {/* Pied : utilisateur + déconnexion */}
        {renderFooter(isCollapsed)}
      </aside>
    </>
  );
};

export default Sidebar;
