import { motion, useReducedMotion } from "framer-motion";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Tap Pill Glide: sliding background pill behind the active tab. */
export function GlidePill({ layoutId, className }: { layoutId: string; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.span
      layoutId={layoutId}
      aria-hidden
      className={cn("absolute inset-0 rounded-full bg-primary", className)}
      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 420, damping: 34, mass: 0.7 }}
    />
  );
}

export function PillButton({
  active, layoutId, children, className, ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active: boolean; layoutId: string; children: ReactNode }) {
  return (
    <button
      {...props}
      aria-pressed={props["aria-pressed"] ?? active}
      className={cn(
        "relative isolate inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-full px-4 py-2 text-sm font-medium capitalize transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring motion-reduce:transition-none",
        active ? "text-primary-foreground" : "border border-border bg-card text-muted-foreground hover:text-foreground",
        className,
      )}
    >
      {active && <GlidePill layoutId={layoutId} />}
      <span className="relative z-10 inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
