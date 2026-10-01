import { Shield } from "lucide-react";

export const authInputClass =
  "w-full rounded-lg border border-slate-700 bg-slate-950 py-2 pl-9 pr-3 text-sm text-white focus:border-indigo-500 focus:outline-none";

export function AuthShell({ subtitle, children }: { subtitle: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-12 sm:px-6 lg:px-8">
      <div className="w-full max-w-md space-y-8 rounded-2xl border border-slate-800 bg-slate-900/90 p-8 shadow-2xl backdrop-blur-sm">
        <div className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-600 shadow-lg">
            <Shield className="h-6 w-6 text-white" />
          </div>
          <h2 className="mt-4 text-2xl font-bold tracking-tight text-white">
            Service<span className="text-indigo-400">Auth</span> Platform
          </h2>
          <p className="mt-1 text-xs text-slate-400">{subtitle}</p>
        </div>
        {children}
      </div>
    </div>
  );
}

export function AuthAlert({ tone, children }: { tone: "error" | "success"; children: React.ReactNode }) {
  const cls =
    tone === "error"
      ? "bg-rose-950/80 border-rose-800 text-rose-300"
      : "bg-emerald-950/80 border-emerald-800 text-emerald-300";
  return <div className={`rounded-lg border p-3 text-xs ${cls}`}>{children}</div>;
}
