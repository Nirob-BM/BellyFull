import { useEffect, useState } from "react";
import { UtensilsCrossed } from "lucide-react";
import { firstUsableImageUrl } from "@/lib/imageUrl";
import { cn } from "@/lib/utils";

interface MenuThumbProps {
  /** Candidate URLs in priority order (image_url, then gallery images). */
  urls: (string | null | undefined)[];
  name: string;
  className?: string;
  /** Show "No photo" caption inside the placeholder (list cards). */
  showCaption?: boolean;
}

/**
 * Admin menu thumbnail. Legacy rows may hold unusable image paths
 * (e.g. "/src/assets/...") or dead external URLs; instead of a broken-image
 * box this shows a branded placeholder so it is obvious the photo needs
 * re-uploading. No stock/food image is substituted in admin.
 */
const MenuThumb = ({ urls, name, className, showCaption = false }: MenuThumbProps) => {
  const src = firstUsableImageUrl(urls);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (!src || failed) {
    return (
      <div
        role="img"
        aria-label={`${name} — no photo`}
        title={`${name}: photo missing or link broken — re-upload in Edit`}
        className={cn(
          "flex shrink-0 flex-col items-center justify-center gap-1 rounded-lg bg-[#1a2e1f] text-[#d4a843]",
          className,
        )}
      >
        <UtensilsCrossed className="h-6 w-6" aria-hidden="true" />
        {showCaption && <span className="text-[10px] font-medium leading-none">No photo</span>}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn("shrink-0 rounded-lg object-cover", className)}
    />
  );
};

export default MenuThumb;
