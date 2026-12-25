import { useState } from "react";
import { Check, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { dishShareUrl } from "@/lib/dishShare";


interface ShareDishButtonProps {
  itemId: string;
  itemName: string;
  className?: string;
}

/** Copies the dish's /product/:id link (Web Share sheet when available). */
const ShareDishButton = ({ itemId, itemName, className }: ShareDishButtonProps) => {
  const [copied, setCopied] = useState(false);

  const share = async () => {
    const url = dishShareUrl(window.location.origin, itemId);
    try {
      if (navigator.share) {
        await navigator.share({ title: itemName, url });
        return;
      }
      throw new Error("no web share");
    } catch (err) {
      // User dismissed the share sheet — don't then also copy.
      if (err instanceof DOMException && err.name === "AbortError") return;
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } catch {
        window.prompt("Copy this dish link:", url);
      }
    }
  };

  return (
    <Button
      type="button"
      variant="outline"
      onClick={share}
      className={`min-h-11 ${className ?? ""}`}
      aria-label={`Copy link to ${itemName}`}
    >
      {copied ? <Check className="h-4 w-4 mr-2" aria-hidden="true" /> : <Link2 className="h-4 w-4 mr-2" aria-hidden="true" />}
      <span aria-live="polite">{copied ? "Link copied" : "Copy dish link"}</span>
    </Button>
  );
};

export default ShareDishButton;
