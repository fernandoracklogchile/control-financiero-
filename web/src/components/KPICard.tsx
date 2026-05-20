import clsx from "clsx";
import { Icon, type IconName } from "./Icon";

interface Props {
  label: string;
  value: string;
  hint?: string;
  tone?: "default" | "positive" | "negative" | "warning";
  icon?: IconName;
  emphasis?: boolean;
}

const TONE = {
  default: { text: "text-slate-900", chip: "bg-slate-100 text-slate-500", bar: "bg-slate-200" },
  positive: { text: "text-emerald-600", chip: "bg-emerald-50 text-emerald-600", bar: "bg-emerald-400" },
  negative: { text: "text-rose-600", chip: "bg-rose-50 text-rose-600", bar: "bg-rose-400" },
  warning: { text: "text-amber-600", chip: "bg-amber-50 text-amber-600", bar: "bg-amber-400" },
} as const;

export function KPICard({ label, value, hint, tone = "default", icon, emphasis }: Props): JSX.Element {
  const t = TONE[tone];
  return (
    <div
      className={clsx(
        "group relative overflow-hidden rounded-2xl border bg-white p-4 shadow-card transition-all duration-200 hover:shadow-elevated hover:-translate-y-0.5",
        emphasis ? "border-brand-200 bg-gradient-to-br from-white to-brand-50/40" : "border-slate-200/80"
      )}
    >
      {/* accent bar */}
      <span className={clsx("absolute inset-x-0 top-0 h-0.5", t.bar)} />

      <div className="flex items-start justify-between gap-2">
        <div className="eyebrow">{label}</div>
        {icon && (
          <span className={clsx("grid place-items-center h-7 w-7 rounded-lg flex-shrink-0", t.chip)}>
            <Icon name={icon} size={15} />
          </span>
        )}
      </div>

      <div className={clsx("num mt-2 text-[1.65rem] font-semibold leading-none", t.text)}>
        {value}
      </div>

      {hint && <div className="text-xs text-slate-400 mt-2 font-medium">{hint}</div>}
    </div>
  );
}
