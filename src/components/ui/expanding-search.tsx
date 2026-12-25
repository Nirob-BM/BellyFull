import { useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { cn } from "@/lib/utils";

/** Search Expand: grows smoothly on focus, 44px target, no layout shift (flex-1 container). */
export function ExpandingSearch({
  value, onChange, placeholder, ariaLabel, className, inputClassName,
}: {
  value: string; onChange: (v: string) => void; placeholder: string;
  ariaLabel: string; className?: string; inputClassName?: string;
}) {
  const [focused, setFocused] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  const expanded = focused || value.length > 0;
  return (
    <div className={cn("relative min-w-0 flex-1", className)}>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        ref={ref} type="search" value={value} placeholder={placeholder} aria-label={ariaLabel}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        className={cn(
          "h-11 w-full rounded-full border border-border bg-card pl-10 pr-11 text-sm outline-none transition-[box-shadow,border-color] duration-250 focus:border-primary focus:ring-2 focus:ring-ring/40 motion-reduce:transition-none",
          expanded && "shadow-sm", inputClassName,
        )}
      />
      {value && (
        <button type="button" aria-label="Clear search"
          onClick={() => { onChange(""); ref.current?.focus(); }}
          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:text-foreground">
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
