type Props<T extends string> = {
  value: T;
  /** `controls`: the id of the panel this tab shows */
  options: { value: T; label: string; badge?: number; controls?: string }[];
  onChange: (value: T) => void;
  label: string;
  className?: string;
};

/**
 * iOS-style segmented control. The thumb glides to the chosen segment on a
 * CSS spring-like curve: no animation library needed for one transform.
 */
export function SegmentedControl<T extends string>({ value, options, onChange, label, className = '' }: Props<T>) {
  const index = Math.max(0, options.findIndex(o => o.value === value));
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`relative grid rounded-[0.7rem] bg-gray-200/70 p-0.5 ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0.5 left-0.5 rounded-[0.55rem] bg-surface shadow-[0_1px_3px_rgb(0_0_0/0.12),0_1px_1px_rgb(0_0_0/0.04)] transition-transform duration-[420ms] ease-[cubic-bezier(0.34,1.3,0.64,1)] motion-reduce:transition-none"
        style={{ width: `calc((100% - 0.25rem) / ${options.length})`, transform: `translateX(${index * 100}%)` }}
      />
      {options.map(o => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            role="tab"
            aria-selected={active}
            aria-controls={o.controls}
            onClick={() => onChange(o.value)}
            className={`relative py-1.5 text-[0.8125rem] font-semibold transition-colors duration-200 rounded-[0.55rem] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 ${active ? 'text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}
          >
            <span className="relative inline-flex items-center gap-1.5">
              {o.label}
              {!!o.badge && (
                <span className="min-w-[1.125rem] h-[1.125rem] px-1 rounded-full bg-amber-500 text-white text-[0.625rem] font-bold flex items-center justify-center tabular-nums">
                  {o.badge > 9 ? '9+' : o.badge}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}
