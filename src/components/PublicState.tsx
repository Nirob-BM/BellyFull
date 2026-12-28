import { Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Accessible loading indicator (spinner alone is invisible to AT). */
export const LoadingStatus = ({ label }: { label: string }) => (
  <div
    className="flex items-center justify-center py-12"
    role="status"
    aria-label={label}
  >
    <Loader2 className="h-8 w-8 animate-spin text-primary" aria-hidden="true" />
    <span className="sr-only">{label}</span>
  </div>
);

/**
 * Load-failure state with a real retry. A network/DB failure must never
 * be presented as "no dishes / no posts" (audit #8).
 */
export const ErrorRetry = ({
  message,
  onRetry,
  isRetrying = false,
}: {
  message: string;
  onRetry: () => void;
  isRetrying?: boolean;
}) => (
  <div className="py-12 text-center" role="alert">
    <p className="mx-auto max-w-md text-muted-foreground">{message}</p>
    <Button
      type="button"
      variant="outline"
      className="mt-4 min-h-11"
      onClick={onRetry}
      disabled={isRetrying}
    >
      <RefreshCw
        className={`mr-2 h-4 w-4 ${isRetrying ? "animate-spin" : ""}`}
        aria-hidden="true"
      />
      {isRetrying ? "Retrying…" : "Try again"}
    </Button>
  </div>
);

/**
 * Label shown when a dish has no real photo and a bundled stock/keyword
 * image is standing in, so visitors are not misled (audit #11).
 */
export const StockPhotoLabel = ({ className = "" }: { className?: string }) => (
  <span
    className={`pointer-events-none absolute bottom-2 left-2 z-10 rounded-full bg-foreground/70 px-2 py-0.5 text-[10px] font-medium text-background ${className}`}
  >
    Illustrative photo
  </span>
);
