"use client";

import { useState, useEffect, useRef, useMemo } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { usePathname, useRouter } from "next/navigation";
import ChatInboxButton from "./ChatInboxButton";
import ProfileMenu from "./ProfileMenu";
import SidebarProfile from "./SidebarProfile";
import LiveNowBanner from "./LiveNowBanner";
import InviteClaimer from "./InviteClaimer";
import styles from "./Nav.module.css";
import { Home, Map, Users, Heart, Newspaper, CalendarDays, Images, Video, Clapperboard, BriefcaseBusiness, Trophy, MessageCircle, GraduationCap, BookOpen, ClipboardList, Sparkles, FolderOpen, Star, LogOut, Puzzle } from "lucide-react";
import { logout } from "@/lib/client-auth";
import { useMembership } from "@/lib/membership";
const CHEVRON = (
  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
    <path d="M4.5 2.5L8 6L4.5 9.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function SearchForm({ className, inputRef }) {
  const t = useTranslations("nav");
  const router = useRouter();
  const [query, setQuery] = useState("");

  function handleSearch(e) {
    e.preventDefault();
    const q = query.trim();
    if (q) {
      router.push(`/search?q=${encodeURIComponent(q)}`);
      setQuery("");
    }
  }

  return (
    <form
      className={className || styles.topbarSearchWrap}
      onSubmit={handleSearch}
      role="search"
      aria-label={t("searchPlaceholder")}
    >
      <span className={styles.topbarSearchIcon}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
          <circle cx="11" cy="11" r="7" />
          <line x1="21" y1="21" x2="16.5" y2="16.5" />
        </svg>
      </span>
      <input
        ref={inputRef}
        className={styles.topbarInput}
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={t("searchPlaceholder")}
        aria-label={t("searchPlaceholder")}
      />
    </form>
  );
}

function getAdministrationLinks(role) {
  if (role === "owner") {
    return [
      { href: "/admin/analytics", key: "analytics" },
      { href: "/admin/rooms", key: "manageRooms" },
      { href: "/admin/courses", key: "manageCourses" },
      { href: "/admin/collections", key: "collections" },
      { href: "/admin/questions", key: "questions" },
      { href: "/admin/hosts", key: "scopedHosts" },
      { href: "/admin/moderation", key: "moderation" },
      { href: "/admin/automations", key: "automations" },
    ];
  }
  if (role === "moderator") {
    return [
      { href: "/admin/hosts", key: "scopedHosts" },
      { href: "/admin/moderation", key: "moderation" },
    ];
  }
  return [];
}

const HOME_ITEMS = [
  { href: "/account/profile", key: "profile" },
  { href: "/account/membership", key: "membership" },
];

const COMMUNITY_ITEMS = [
  { href: "/neighbourhoods", key: "neighbourhoods" },
  { href: "/members", key: "members" },
  { href: "/match", key: "match" },
  { href: "/feed", key: "feed" },
  { href: "/events", key: "events" },
  { href: "/gallery", key: "gallery" },
  { href: "/recordings", key: "recordings" },
  { href: "/community/studio", key: "studio" },
  { href: "/portfolio", key: "portfolio" },
  { href: "/leaderboard", key: "leaderboard" },
];

const LOUNGE_ITEMS = [
  { href: "/rooms/happy-hour-hub", key: "roomHappyHour" },
  { href: "/rooms/lo-fi-and-loops", key: "roomLofi" },
  { href: "/rooms/velvet-den", key: "roomVelvetDen" },
  { href: "/rooms/silent-studio", key: "roomSilentStudio" },
];

const LEARN_ITEMS = [
  { href: "/integrations", key: "integrations", label: "Integrations" },
  { href: "/courses", key: "courses" },
  { href: "/crochetalong", key: "crochetAlongs" },
  { href: "/quizzes", key: "quizzes" },
  { href: "/resources", key: "resources" },
];

const NAV_ICONS = {
  neighbourhoods: Map, members: Users, match: Heart, feed: Newspaper, events: CalendarDays,
  gallery: Images, recordings: Video, studio: Clapperboard, portfolio: BriefcaseBusiness,
  leaderboard: Trophy, profile: Home, membership: Star, courses: GraduationCap,
  crochetAlongs: BookOpen, quizzes: ClipboardList, resources: FolderOpen, integrations: Puzzle,
  roomHappyHour: MessageCircle, roomLofi: MessageCircle, roomVelvetDen: MessageCircle, roomSilentStudio: MessageCircle,
};

function SidebarGroup({ id, label, items, open, onToggle, t, close, children }) {
  const isOpen = open.has(id);
  return (
    <div>
      <button type="button" className={styles.groupToggle} onClick={() => onToggle(id)} aria-expanded={isOpen}>
        <span className={styles.groupLabel}>{label}</span>
        <span className={isOpen ? `${styles.groupChevron} ${styles.groupChevronOpen}` : styles.groupChevron}>{CHEVRON}</span>
      </button>
      <div className={isOpen ? `${styles.groupBody} ${styles.groupBodyOpen}` : styles.groupBody}>
        {items && items.map((item) => (
          <Link key={item.href} className={styles.sidebarLink} href={item.href} onClick={close}>
            {(() => { const Icon = NAV_ICONS[item.key]; return Icon ? <Icon className={styles.sidebarItemIcon} size={18} strokeWidth={1.8} aria-hidden="true" /> : null; })()}
            <span>{item.label || t(item.key)}</span>
          </Link>
        ))}
        {children}
      </div>
    </div>
  );
}

function BottomNav({ t, canJoinLounges, canJoinNeighborhoods }) {
  const pathname = usePathname();
  const router = useRouter();
  const items = [
    { href: "/dashboard", label: t("home"), icon: "home", show: true },
    { href: "/community", label: t("footerCommunity"), icon: "community", show: true },
    { href: "/rooms", label: t("footerLounges"), icon: "rooms", show: canJoinLounges },
    { href: "/neighbourhoods", label: t("neighbourhoods"), icon: "neighbourhoods", show: canJoinNeighborhoods },
  ];
  const visible = items.filter((i) => i.show);
  if (pathname?.startsWith("/rooms/")) return null;
  return (
    <nav className={styles.bottomNav} aria-label="Bottom navigation">
      {visible.map((item) => {
        const active = pathname === item.href || pathname?.startsWith(item.href + "/");
        return (
          <Link
            key={item.href}
            href={item.href}
            className={active ? `${styles.bottomNavLink} ${styles.bottomNavActive}` : styles.bottomNavLink}
          >
            <span className={styles.bottomNavIcon}>{icons[item.icon]}</span>
            <span className={styles.bottomNavLabel}>{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

const icons = {
  home: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M3 11.5 12 4l9 7.5" />
      <path d="M5 9.8V20h5v-6h4v6h5V9.8" />
    </svg>
  ),
  rooms: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <rect x="3" y="4" width="7" height="6" rx="1" />
      <rect x="14" y="4" width="7" height="6" rx="1" />
      <rect x="3" y="14" width="7" height="6" rx="1" />
      <rect x="14" y="14" width="7" height="6" rx="1" />
    </svg>
  ),
  community: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="12" cy="10" r="6" />
      <circle cx="7.5" cy="6.5" r="1.6" />
      <circle cx="16.5" cy="6.5" r="1.6" />
      <path d="M9 11.8c.9 1.4 5.1 1.4 6 0" />
    </svg>
  ),
  neighbourhoods: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 20l4-3M14 20l-2-4M4 15l2-6M10 13l3-5" />
      <path d="M6 20c2 0 4-1.5 4.5-.5z" />
      <path d="M14 20c2 0 4-1.5 4.5-.5z" />
      <circle cx="9" cy="10" r="1.4" />
      <circle cx="14" cy="9" r="1.4" />
    </svg>
  ),
  feed: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 6h16M4 12h16M4 18h10" />
    </svg>
  ),
  members: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.4 3.4-5 6.5-5s5.7 1.6 6.5 5" />
      <circle cx="17" cy="9" r="2.5" />
      <path d="M17.5 15c2.4.3 4 1.7 4.5 4" />
    </svg>
  ),
  sparkle: (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1M12 7.5l1.2 2.4 2.6.3-1.9 1.8.5 2.6-2.4-1.3-2.4 1.3.5-2.6-1.9-1.8 2.6-.3z" />
    </svg>
  ),
};

export default function Nav({ role, children }) {
  const t = useTranslations("nav");
  const { membership } = useMembership();
  const canJoinLounges = membership?.capabilities?.video?.canJoin === true;
  const canUseMatchmaker = membership?.capabilities?.matchmaker === true;
  const canJoinNeighborhoods = membership?.capabilities?.neighborhoods?.join === true;
  const canUseHostTools = membership?.capabilities?.hosting === true || role === "owner" || role === "moderator";
  const visibleCommunityItems = useMemo(() => COMMUNITY_ITEMS.filter((item) => {
    if (item.href === "/match") return canUseMatchmaker;
    if (item.href === "/neighbourhoods") return canJoinNeighborhoods;
    return true;
  }), [canUseMatchmaker, canJoinNeighborhoods]);
  const visibleLoungeItems = useMemo(() => canJoinLounges ? LOUNGE_ITEMS : [], [canJoinLounges]);
  const pathname = usePathname();
  const router = useRouter();
  const isRoomPage = pathname?.startsWith("/rooms/");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => typeof window !== "undefined" && window.localStorage.getItem("sidebarCollapsed") === "1"
  );
  const [openGroups, setOpenGroups] = useState(() => new Set());
  const [collections, setCollections] = useState([]);
  const [hasHostTools, setHasHostTools] = useState(
    () => role === "owner" || role === "moderator" || role === "host"
  );
  const [mobileSearch, setMobileSearch] = useState(false);
  const mobileSearchInputRef = useRef(null);
  const [sidebarData, setSidebarData] = useState(null);
  const administrationLinks = useMemo(() => getAdministrationLinks(role), [role]);
  const close = () => setMobileOpen(false);

  async function handleTopbarLogout() {
    await logout();
    router.push("/login");
    router.refresh();
  }

  useEffect(() => {
    if (!mobileSearch) return undefined;
    const frame = requestAnimationFrame(() => mobileSearchInputRef.current?.focus());
    function onKeyDown(e) {
      if (e.key === "Escape") setMobileSearch(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileSearch]);

  useEffect(() => {
    let active = true;
    fetch("/api/sidebar")
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.ok) setSidebarData(json.data);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  function toggleGroup(id) {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  useEffect(() => {
    const allGroups = [
      { id: "home", items: HOME_ITEMS },
      { id: "community", items: visibleCommunityItems },
      { id: "lounges", items: visibleLoungeItems },
      { id: "learn", items: LEARN_ITEMS },
      { id: "administration", items: administrationLinks },
      { id: "host", items: hasHostTools && role !== "owner" ? [{ href: "/host" }] : [] },
    ];
    const matched = allGroups
      .filter((g) => g.items.some((item) => pathname === item.href || pathname.startsWith(item.href + "/")))
      .map((g) => g.id);
    if (matched.length) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- auto-expand the sidebar group for the current route, only when the route changes
      setOpenGroups((prev) => {
        const next = new Set(prev);
        matched.forEach((id) => next.add(id));
        return next;
      });
    }
  }, [pathname, administrationLinks, hasHostTools, role, visibleCommunityItems, visibleLoungeItems]);

  useEffect(() => {
    window.localStorage.setItem("sidebarCollapsed", collapsed ? "1" : "0");
  }, [collapsed]);

  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => { document.body.style.overflow = ""; };
  }, [mobileOpen]);

  function toggleSidebar() {
    if (typeof window !== "undefined" && window.matchMedia("(max-width: 900px)").matches) {
      setMobileOpen((v) => !v);
    } else {
      setCollapsed((v) => !v);
    }
  }

  useEffect(() => {
    fetch("/api/collections")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data)) {
          setCollections(data.filter((collection) => collection.spaces.length > 0));
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!canUseHostTools || role === "owner" || role === "moderator") return;
    fetch("/api/host/scopes")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data) setHasHostTools(data.scopes.length > 0);
      })
      .catch(() => {});
  }, [role, canUseHostTools]);

  // Admin has a dedicated console shell and navigation. Do not render the
  // community topbar, sidebar, or fixed bottom navigation around it. This must
  // stay after every hook call: returning early before the effects above would
  // change the number of hooks between renders and crash navigation between
  // the admin console and the community (React "Rendered more/fewer hooks").
  if (pathname?.startsWith("/admin")) return children;

  // Live lounge routes are an immersive meeting surface. Keep the global
  // community chrome (logo, hamburger, search, inbox, profile/sign-out,
  // sidebar and bottom navigation) off every /rooms/[slug] screen. The
  // /rooms directory itself retains normal navigation.
  if (pathname?.startsWith("/rooms/")) return children;

  return (
    <>
      <header className={styles.topbar}>
        <div className={styles.topbarLeft}>
          <button
            type="button"
            className={mobileOpen ? `${styles.burger} ${styles.burgerOpen}` : styles.burger}
            onClick={toggleSidebar}
            aria-expanded={mobileOpen || !collapsed}
            aria-controls="sidebar-menu"
            aria-label={t("toggleNav")}
          >
            <span className={styles.burgerLine} />
            <span className={styles.burgerLine} />
            <span className={styles.burgerLine} />
          </button>
        </div>
        <Link href="/dashboard" className={styles.communityBrand} aria-label="Christa’s Speakeasy home">
          <img src="https://www.christasspeakeasy.com/icon-192.png" alt="" />
          <span>Christa’s Speakeasy</span>
        </Link>
        <div className={styles.topbarCenter}>
          <SearchForm />
        </div>
        <div className={styles.topbarRight}>
          <button
            type="button"
            className={`${styles.topbarIconBtn} ${styles.topbarSearchMobile}`}
            onClick={() => setMobileSearch(true)}
            aria-label={t("searchPlaceholder")}
            title={t("searchPlaceholder")}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <circle cx="11" cy="11" r="7" />
              <line x1="21" y1="21" x2="16.5" y2="16.5" />
            </svg>
          </button>
          <ChatInboxButton />
          <ProfileMenu />
          <button
            type="button"
            className={styles.topbarSignOut}
            onClick={handleTopbarLogout}
            aria-label="Sign out"
          >
            <LogOut size={19} strokeWidth={2.3} aria-hidden="true" />
            <span>Sign out</span>
          </button>
        </div>
      </header>
      {mobileSearch && (
        <div className={styles.mobileSearchOverlay} role="dialog" aria-modal="true" aria-label={t("searchPlaceholder")}>
          <SearchForm inputRef={mobileSearchInputRef} />
          <button
            type="button"
            className={styles.topbarIconBtn}
            onClick={() => setMobileSearch(false)}
            aria-label="Close search"
            title="Close search"
          >
            ×
          </button>
        </div>
      )}

      <div className={styles.shell}>
        <aside
          id="sidebar-menu"
          className={
            mobileOpen
              ? `${styles.sidebar} ${styles.sidebarOpen}`
              : collapsed
                ? `${styles.sidebar} ${styles.sidebarCollapsed}`
                : styles.sidebar
          }
        >
          {!mobileOpen && !collapsed && (
            <button
              type="button"
              className={styles.collapseToggle}
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="m14 6-6 6 6 6" />
              </svg>
            </button>
          )}
          <div className={styles.sidebarInner} data-tour="tour-sidebar">
            <nav className={styles.sidebarNav}>
              <SidebarGroup id="home" label={t("overview")} items={HOME_ITEMS} open={openGroups} onToggle={toggleGroup} t={t} close={close} />
              <SidebarGroup id="community" label={t("communitySection")} items={visibleCommunityItems} open={openGroups} onToggle={toggleGroup} t={t} close={close} />
              {visibleLoungeItems.length > 0 && (
                <SidebarGroup id="lounges" label={t("connect")} items={visibleLoungeItems} open={openGroups} onToggle={toggleGroup} t={t} close={close} />
              )}
              <SidebarGroup id="learn" label={t("learn")} items={LEARN_ITEMS} open={openGroups} onToggle={toggleGroup} t={t} close={close} />
              <Link className={styles.sidebarLink} href="/calendar" onClick={close}>{t("calendar")}</Link>

              {collections.length > 0 && (
                <SidebarGroup id="collections" label={t("collections")} open={openGroups} onToggle={toggleGroup} t={t} close={close}>
                  {collections.map((collection) => (
                    <div key={collection.id} className={styles.collection}>
                      <p className={styles.collectionName}>{collection.name}</p>
                      {collection.spaces.map((space) => (
                        <Link key={space.id} className={styles.sidebarLinkNested} href={`/spaces/${space.slug}`} onClick={close}>
                          {space.name}
                        </Link>
                      ))}
                    </div>
                  ))}
                </SidebarGroup>
              )}

              {hasHostTools && canUseHostTools && role !== "owner" && (
                <SidebarGroup id="host" label={t("host")} items={[{ href: "/host", key: "hostTools" }]} open={openGroups} onToggle={toggleGroup} t={t} close={close} />
              )}

              {administrationLinks.length > 0 && (
                <SidebarGroup id="administration" label={t("administration")} items={administrationLinks} open={openGroups} onToggle={toggleGroup} t={t} close={close} />
              )}
            </nav>
            <SidebarProfile
              points={sidebarData?.points}
              streak={sidebarData?.streak}
              close={close}
            />
          </div>
        </aside>

        {mobileOpen && (
          <div className={styles.backdrop} onClick={close} aria-hidden="true" />
        )}

        <button
          type="button"
          className={`${styles.reopenToggle} ${collapsed ? styles.reopenVisible : ""}`}
          onClick={() => setCollapsed(false)}
          aria-label="Expand sidebar"
          title="Expand sidebar"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>

        <div className={styles.content}>
          <InviteClaimer />
          {!isRoomPage && canJoinLounges && <LiveNowBanner />}
          {children}
        </div>
      </div>
      <BottomNav t={t} canJoinLounges={canJoinLounges} canJoinNeighborhoods={canJoinNeighborhoods} />
    </>
  );
}
