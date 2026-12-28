import { useState, useEffect, ImgHTMLAttributes } from "react";
import { cn } from "@/lib/utils";

interface BlurImageProps extends ImgHTMLAttributes<HTMLImageElement> {
  wrapperClassName?: string;
  fallbackSrc?: string;
  /** Show an "Illustrative photo" label when the fallback (stock) image is used. */
  labelFallback?: boolean;
}

/**
 * Image with an animated blurred skeleton placeholder shown until the image loads.
 * Use as a drop-in replacement for <img>. Pass className to style the image itself,
 * and wrapperClassName to style the surrounding wrapper.
 *
 * If the primary `src` fails to load, swaps to `fallbackSrc` (when provided)
 * to avoid showing a broken-image icon.
 */
const BlurImage = ({
  className,
  wrapperClassName,
  onLoad,
  onError,
  loading = "lazy",
  decoding = "async",
  alt = "",
  src,
  srcSet,
  fallbackSrc,
  labelFallback = false,
  ...props
}: BlurImageProps) => {
  const [loaded, setLoaded] = useState(false);
  const [currentSrc, setCurrentSrc] = useState(src);
  const [currentSrcSet, setCurrentSrcSet] = useState(srcSet);
  // 0 = primary (maybe transformed srcSet), 1 = original src, 2 = fallback
  const [stage, setStage] = useState(0);

  useEffect(() => {
    setCurrentSrc(src);
    setCurrentSrcSet(srcSet);
    setLoaded(false);
    setStage(0);
  }, [src, srcSet]);

  return (
    <span className={cn("relative block overflow-hidden", wrapperClassName)}>
      {!loaded && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-gradient-to-br from-muted via-muted/60 to-muted backdrop-blur-md"
        />
      )}
      <img
        {...props}
        src={currentSrc as string | undefined}
        srcSet={currentSrcSet}
        alt={alt}
        loading={loading}
        decoding={decoding}
        onLoad={(e) => {
          setLoaded(true);
          onLoad?.(e);
        }}
        onError={(e) => {
          // Transformed (srcSet) variant failed — e.g. Supabase image
          // transforms not enabled: retry the untouched original first.
          if (stage === 0 && currentSrcSet) {
            setStage(1);
            setCurrentSrcSet(undefined);
            return;
          }
          if (stage < 2 && fallbackSrc && currentSrc !== fallbackSrc) {
            setStage(2);
            setCurrentSrcSet(undefined);
            setCurrentSrc(fallbackSrc);
            return;
          }
          setLoaded(true);
          onError?.(e);
        }}
        className={cn(
          "transition-all duration-500 ease-out",
          loaded ? "opacity-100 blur-0 scale-100" : "opacity-0 blur-lg scale-105",
          className
        )}
      />
      {labelFallback && (stage === 2 || (fallbackSrc !== undefined && currentSrc === fallbackSrc)) && (
        <span className="pointer-events-none absolute bottom-2 left-2 z-10 rounded-full bg-foreground/70 px-2 py-0.5 text-[10px] font-medium text-background">
          Illustrative photo
        </span>
      )}
    </span>
  );
};

export default BlurImage;
