import { Star } from "lucide-react";
import { Button } from "@/components/ui/button";

export const GOOGLE_REVIEW_URL =
  "https://www.google.com/maps/search/?api=1&query=Belly+Full+Cafe+%26+Restaurant+Kishoreganj";

const GoogleReviewCTA = () => (
  <div className="mx-auto mt-12 max-w-2xl rounded-2xl border border-border bg-card p-8 text-center shadow-elegant">
    <div className="mb-4 flex justify-center gap-1" aria-hidden="true">
      {[...Array(5)].map((_, i) => (
        <Star key={i} className="h-6 w-6 fill-gold-text text-gold-text" />
      ))}
    </div>
    <h3 className="mb-3 font-display text-2xl font-bold text-foreground">
      Loved your meal at Belly Full?
    </h3>
    <p className="mx-auto mb-6 max-w-xl text-muted-foreground">
      Your review on Google helps other food lovers in Kishoreganj find us — it
      takes less than a minute. Thank you for supporting us!
    </p>
    <Button asChild size="lg">
      <a href={GOOGLE_REVIEW_URL} target="_blank" rel="noopener noreferrer">
        <Star className="mr-2 h-5 w-5" aria-hidden="true" />
        Review us on Google
      </a>
    </Button>
  </div>
);

export default GoogleReviewCTA;
