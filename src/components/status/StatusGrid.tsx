import { Card } from "@/components/ui/Card";
import type { PublicStatus, SubsystemState } from "@/lib/integrations/public-status";

/** Colour and wording for each coarse state. Nothing more specific is ever shown publicly. */
const STATE_STYLE: Record<SubsystemState, { label: string; dot: string; text: string }> = {
  operational: { label: "Operational", dot: "bg-emerald-400", text: "text-emerald-300" },
  degraded: { label: "Degraded", dot: "bg-amber-400", text: "text-amber-300" },
  down: { label: "Down", dot: "bg-rose-500", text: "text-rose-300" },
};

const OVERALL_HEADLINE: Record<SubsystemState, string> = {
  operational: "All systems operational",
  degraded: "Some systems degraded",
  down: "Major outage",
};

export function StatusGrid({ status }: { status: PublicStatus }) {
  const overall = STATE_STYLE[status.status];
  return (
    <div className="space-y-6">
      <Card className="flex items-center gap-4">
        <span className={`h-3 w-3 shrink-0 rounded-full ${overall.dot}`} aria-hidden />
        <div>
          <h2 className="text-lg font-semibold text-white">{OVERALL_HEADLINE[status.status]}</h2>
          <p className="text-sm text-slate-400">
            Checked <time dateTime={status.updatedAt}>{new Date(status.updatedAt).toUTCString()}</time>
          </p>
        </div>
      </Card>

      <ul className="grid gap-3 sm:grid-cols-2">
        {status.components.map((component) => {
          const style = STATE_STYLE[component.state];
          return (
            <li key={component.name}>
              <Card className="flex items-center justify-between p-4">
                <span className="text-sm font-medium text-slate-200">{component.name}</span>
                <span className={`flex items-center gap-2 text-sm ${style.text}`}>
                  <span className={`h-2 w-2 rounded-full ${style.dot}`} aria-hidden />
                  {style.label}
                </span>
              </Card>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
