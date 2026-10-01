"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  KeyRound,
  Shield,
  Layers,
  BarChart3,
  BookOpen,
  LogOut,
  User as UserIcon,
  Users,
  Sparkles,
  Lock,
  CreditCard,
  ScrollText,
} from "lucide-react";
import { Button } from "../ui/Button";

interface UserProfile {
  id: string;
  email: string;
  name?: string | null;
  role: "ADMIN" | "USER";
}

export function Navbar() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);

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

  const handleLogout = async () => {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    setUser(null);
    router.push("/login");
  };

  const isAdmin = user?.role === "ADMIN";

  const navLinks = [
    { label: "Dashboard", href: "/", icon: KeyRound },
    { label: "Tokens", href: "/tokens", icon: KeyRound },
    ...(isAdmin
      ? [
          { label: "Services", href: "/admin/services", icon: Layers },
          { label: "Tiers", href: "/admin/tiers", icon: Sparkles },
          { label: "Credentials", href: "/admin/credentials", icon: Lock },
          { label: "Users & Access", href: "/admin/users", icon: Users },
          { label: "Settings", href: "/admin/settings", icon: CreditCard },
          { label: "Analytics", href: "/admin/analytics", icon: BarChart3 },
          { label: "Audit Log", href: "/admin/audit", icon: ScrollText },
        ]
      : []),
    { label: "API Docs", href: "/docs", icon: BookOpen },
  ];

  return (
    <nav className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
        {/* Brand */}
        <div className="flex items-center space-x-8">
          <Link href="/" className="flex items-center space-x-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 shadow-md">
              <Shield className="h-5 w-5 text-white" />
            </div>
            <span className="text-base font-bold tracking-tight text-white">
              Service<span className="text-indigo-400">Auth</span>
            </span>
          </Link>

          {/* Navigation Links */}
          <div className="hidden md:flex md:space-x-1">
            {navLinks.map((link) => {
              const Icon = link.icon;
              const isActive =
                link.href === "/"
                  ? pathname === "/"
                  : pathname === link.href || pathname.startsWith(link.href + "/");

              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`flex items-center space-x-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                    isActive
                      ? "bg-slate-800 text-indigo-400 font-semibold"
                      : "text-slate-400 hover:bg-slate-900 hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{link.label}</span>
                </Link>
              );
            })}
          </div>
        </div>

        {/* User Info & Actions */}
        <div className="flex items-center space-x-3">
          {loading ? (
            <div className="h-8 w-24 animate-pulse rounded bg-slate-800" />
          ) : user ? (
            <div className="flex items-center space-x-3">
              <Link
                href="/account"
                title="Account settings"
                className="flex items-center space-x-2 rounded-lg px-2 py-1 text-right hover:bg-slate-900"
              >
                <div className="hidden sm:block">
                  <div className="text-xs font-medium text-slate-200">
                    {user.name || user.email}
                  </div>
                  <div className="text-[10px] text-slate-400">{user.email}</div>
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
                <LogOut className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <Link href="/login">
              <Button variant="primary" size="sm">
                <UserIcon className="mr-1.5 h-3.5 w-3.5" />
                Sign In
              </Button>
            </Link>
          )}
        </div>
      </div>
    </nav>
  );
}
