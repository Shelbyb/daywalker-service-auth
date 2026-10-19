import { Skeleton } from "@/components/ui/Skeleton";

export default function DocsLoading() {
  return (
    <div className="min-h-screen bg-slate-900 text-slate-100 animate-in fade-in-50 duration-300">
      <header className="border-b border-slate-800 bg-slate-950 px-6 py-4">
        <div className="mx-auto flex max-w-7xl items-center justify-between">
          <div className="flex items-center space-x-3">
            <Skeleton className="h-5 w-32 rounded" />
            <span className="text-slate-600">|</span>
            <Skeleton className="h-6 w-60 rounded" />
          </div>
          <Skeleton className="h-5 w-44 rounded-full" />
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-8 space-y-6">
          <div className="space-y-3">
            <Skeleton className="h-8 w-64 rounded-lg" />
            <Skeleton className="h-4 w-96 rounded" />
            <Skeleton className="h-4 w-72 rounded" />
          </div>

          <div className="space-y-4 pt-6 border-t border-slate-800">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="flex items-center justify-between p-4 rounded-lg bg-slate-900/60 border border-slate-800 animate-pulse"
              >
                <div className="flex items-center space-x-3">
                  <Skeleton className="h-6 w-16 rounded uppercase" />
                  <Skeleton className="h-4 w-48 rounded" />
                </div>
                <Skeleton className="h-4 w-32 rounded" />
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
