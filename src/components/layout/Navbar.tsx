"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { FontAwesomeIcon } from "@fortawesome/react-fontawesome";
import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faGauge,
  faKey,
  faGlobe,
  faPlus,
  faLayerGroup,
  faChartSimple,
  faBookOpen,
  faRightFromBracket,
  faUser,
  faUsers,
  faWandMagicSparkles,
  faLock,
  faGear,
  faHeartPulse,
  faScroll,
  faShield,
  faChevronDown,
  faBars,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import { Button } from "../ui/Button";
import { BrandLogo } from "../brand/BrandLogo";

interface UserProfile {
  id: string;
  email: string;
  name?: string | null;
  role: "ADMIN" | "USER";
}

interface NavLink {
  label: string;
  href: string;
  icon: IconDefinition;
}

const PRIMARY_LINKS: NavLink[] = [
  { label: "Dashboard", href: "/dashboard", icon: faGauge },
  { label: "Applications", href: "/pages", icon: faGlobe },
  { label: "New application", href: "/pages?new=1", icon: faPlus },
  { label: "Tokens", href: "/tokens", icon: faKey },
];

const DOCS_LINK: NavLink = { label: "API Docs", href: "/docs", icon: faBookOpen };

const ADMIN_GROUPS: { title: string; links: NavLink[] }[] = [
  {
    title: "Manage",
    links: [
      { label: "Services", href: "/admin/services", icon: faLayerGroup },
      { label: "Tiers", href: "/admin/tiers", icon: faWandMagicSparkles },
      { label: "Licenses", href: "/admin/licenses", icon: faKey },
      { label: "Credentials", href: "/admin/credentials", icon: faLock },
      { label: "Users & Access", href: "/admin/users", icon: faUsers },
    ],
  },
  {
    title: "Insights",
    links: [
      { label: "Analytics", href: "/admin/analytics", icon: faChartSimple },
      { label: "Audit Log", href: "/admin/audit", icon: faScroll },
    ],
  },
  {
    title: "System",
    links: [
      { label: "Settings", href: "/admin/settings", icon: faGear },
      { label: "System Status", href: "/admin/status", icon: faHeartPulse },
      { label: "Origin Checks", href: "/admin/origin-checks", icon: faHeartPulse },
    ],
  },
];

function isActivePath(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(href + "/");
}

const linkClass = (active: boolean) =>
  `flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
    active ? "bg-slate-800 text-indigo-400 font-semibold" : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
  }`;

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [adminOpen, setAdminOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const adminMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/v1/auth/me")
      .then((res) => {
        if (!res.ok) throw new Error("Not auth");
        return res.json();
      })
      .then((data) => {
        if (data.user) setUser(data.user);
      })
      .catch(() => {
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, [pathname]);

  // Close menus on navigation
  useEffect(() => {
    setAdminOpen(false);
    setMobileOpen(false);
  }, [pathname]);

  // Close the admin dropdown on outside click or Escape
  useEffect(() => {
    if (!adminOpen) return;
    const onClick = (e: MouseEvent) => {
      if (!adminMenuRef.current?.contains(e.target as Node)) setAdminOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setAdminOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [adminOpen]);

  const handleLogout = async () => {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    setUser(null);
    router.push("/login");
  };

  const isAdmin = user?.role === "ADMIN";
  const adminActive = pathname.startsWith("/admin");

  return (
    <nav className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-6">
          {/* Mobile menu toggle */}
          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-900 hover:text-white md:hidden"
            aria-label={mobileOpen ? "Close menu" : "Open menu"}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <FontAwesomeIcon icon={faXmark} className="h-5 w-5" /> : <FontAwesomeIcon icon={faBars} className="h-5 w-5" />}
          </button>

          {/* Brand */}
          <Link href="/dashboard" className="flex shrink-0 items-center gap-2.5">
            <BrandLogo size={36} priority />
            <span className="text-base font-bold tracking-tight text-white">
              Service<span className="text-indigo-400">Auth</span>
            </span>
          </Link>

          {/* Desktop navigation */}
          <div className="hidden items-center gap-1 md:flex">
            {PRIMARY_LINKS.map((link) => (
              <Link key={link.href} href={link.href} className={linkClass(isActivePath(pathname, link.href))}>
                <FontAwesomeIcon icon={link.icon} className="h-4 w-4" />
                <span>{link.label}</span>
              </Link>
            ))}

            {isAdmin && (
              <div className="relative" ref={adminMenuRef}>
                <button
                  type="button"
                  onClick={() => setAdminOpen((o) => !o)}
                  className={linkClass(adminActive)}
                  aria-haspopup="menu"
                  aria-expanded={adminOpen}
                >
                  <FontAwesomeIcon icon={faShield} className="h-4 w-4" />
                  <span>Admin</span>
                  <FontAwesomeIcon icon={faChevronDown} className={`h-3 w-3 transition-transform ${adminOpen ? "rotate-180" : ""}`} />
                </button>

                {adminOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-full mt-2 w-60 rounded-xl border border-slate-800 bg-slate-950 p-2 shadow-2xl"
                  >
                    {ADMIN_GROUPS.map((group) => (
                      <div key={group.title} className="py-1">
                        <div className="px-3 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          {group.title}
                        </div>
                        {group.links.map((link) => (
                          <Link
                            key={link.href}
                            href={link.href}
                            role="menuitem"
                            className={linkClass(isActivePath(pathname, link.href))}
                          >
                            <FontAwesomeIcon icon={link.icon} className="h-4 w-4" />
                            <span>{link.label}</span>
                          </Link>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <Link href={DOCS_LINK.href} className={linkClass(isActivePath(pathname, DOCS_LINK.href))}>
              <FontAwesomeIcon icon={DOCS_LINK.icon} className="h-4 w-4" />
              <span>{DOCS_LINK.label}</span>
            </Link>
          </div>
        </div>

        {/* User Info & Actions */}
        <div className="flex shrink-0 items-center gap-2">
          {loading ? (
            <div className="h-8 w-24 animate-pulse rounded bg-slate-800" />
          ) : user ? (
            <>
              <Link
                href="/account"
                title="Account settings"
                className="flex items-center gap-2 rounded-lg px-2 py-1 text-right hover:bg-slate-900"
              >
                <div className="hidden min-w-0 sm:block">
                  <div className="max-w-[10rem] truncate text-xs font-medium text-slate-200 lg:max-w-[14rem]">
                    {user.name || user.email}
                  </div>
                  <div className="hidden max-w-[14rem] truncate text-[10px] text-slate-400 lg:block">
                    {user.email}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
                    isAdmin
                      ? "bg-purple-950/80 text-purple-300 border border-purple-800"
                      : "bg-blue-950/80 text-blue-300 border border-blue-800"
                  }`}
                >
                  {user.role}
                </span>
              </Link>
              <Button
                variant="ghost"
                size="sm"
                onClick={handleLogout}
                className="text-slate-400 hover:text-rose-400"
                title="Log out"
              >
                <FontAwesomeIcon icon={faRightFromBracket} className="h-4 w-4" />
              </Button>
            </>
          ) : (
            <Link href="/login">
              <Button variant="primary" size="sm">
                <FontAwesomeIcon icon={faUser} className="mr-1.5 h-3.5 w-3.5" />
                Sign In
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Mobile navigation panel */}
      {mobileOpen && (
        <div className="border-t border-slate-800 bg-slate-950 px-4 py-3 md:hidden">
          <div className="space-y-1">
            {[...PRIMARY_LINKS, DOCS_LINK].map((link) => (
              <Link key={link.href} href={link.href} className={linkClass(isActivePath(pathname, link.href))}>
                <FontAwesomeIcon icon={link.icon} className="h-4 w-4" />
                <span>{link.label}</span>
              </Link>
            ))}
          </div>
          {isAdmin &&
            ADMIN_GROUPS.map((group) => (
              <div key={group.title} className="mt-3 space-y-1">
                <div className="px-3 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  {group.title}
                </div>
                {group.links.map((link) => (
                  <Link key={link.href} href={link.href} className={linkClass(isActivePath(pathname, link.href))}>
                    <FontAwesomeIcon icon={link.icon} className="h-4 w-4" />
                    <span>{link.label}</span>
                  </Link>
                ))}
              </div>
            ))}
          {user && (
            <Link href="/account" className={`mt-3 ${linkClass(isActivePath(pathname, "/account"))}`}>
              <FontAwesomeIcon icon={faUser} className="h-4 w-4" />
              <span>Account</span>
            </Link>
          )}
        </div>
      )}
    </nav>
  );
}
