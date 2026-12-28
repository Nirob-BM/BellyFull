import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { useActiveMenuItems } from "@/hooks/usePublicData";
import { motion, useReducedMotion } from "framer-motion";
import { Star, Flame, Leaf, ShoppingBag, ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { useCart } from "@/contexts/CartContext";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import BlurImage from "@/components/ui/blur-image";
import { resolveImageUrl, sanitizeImageUrl } from "@/lib/imageUrl";
import { supabaseImageSrcSet } from "@/lib/publicFrontend";
import { ErrorRetry, LoadingStatus } from "@/components/PublicState";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";

import dishButterChicken from "@/assets/dish-butter-chicken.jpg";

interface PopularItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  category: string;
  image_url: string | null;
  is_popular: boolean | null;
  is_spicy: boolean | null;
  is_veg: boolean | null;
}

const PopularItems = forwardRef<HTMLElement>((_, forwardedRef) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const paused = useRef(false);
  const resumeTimeout = useRef<ReturnType<typeof setTimeout>>();
  const { addItem } = useCart();
  const { toast } = useToast();
  const reduceMotion = useReducedMotion();
  const [inViewport, setInViewport] = useState(true);
  const sectionRef = useRef<HTMLElement | null>(null);
  const { isOpen: isRestaurantOpen, isLoading: hoursLoading, nextOpeningLabel } = useOpeningStatus();
  const canOrder = hoursLoading || isRestaurantOpen;
  // Derived from the shared active-menu cache (no separate query).
  const { data: menuItems, isLoading, isError, refetch, isRefetching } =
    useActiveMenuItems<PopularItem>();
  const items = useMemo(
    () => (menuItems ?? []).filter((item) => item.is_popular).slice(0, 12),
    [menuItems],
  );

  // Continuous slow auto-scroll loop with seamless infinite wrap
  // Pause auto-scroll while the carousel is off-screen.
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      ([entry]) => setInViewport(entry.isIntersecting),
      { threshold: 0.05 },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [items.length]);

  useEffect(() => {
    if (reduceMotion || !inViewport || items.length === 0 || !scrollRef.current) return;
    let animationId: number;
    const speed = 0.5;

    const step = () => {
      const el = scrollRef.current;
      if (!el) return;
      if (!paused.current && !document.hidden) {
        // Content is tripled: [items][items][items]
        // One set width = total scrollable / 3 (approximately)
        const oneSetWidth = el.scrollWidth / 3;
        if (el.scrollLeft >= oneSetWidth * 2) {
          el.scrollLeft -= oneSetWidth;
        }
        el.scrollLeft += speed;
      }
      animationId = requestAnimationFrame(step);
    };

    animationId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(animationId);
      if (resumeTimeout.current) clearTimeout(resumeTimeout.current);
    };
  }, [items, reduceMotion, inViewport]);

  const pauseAutoScroll = (duration = 2000) => {
    paused.current = true;
    if (resumeTimeout.current) clearTimeout(resumeTimeout.current);
    resumeTimeout.current = setTimeout(() => { paused.current = false; }, duration);
  };

  const scroll = (direction: "left" | "right") => {
    if (!scrollRef.current) return;
    pauseAutoScroll();
    const cardWidth = scrollRef.current.firstElementChild?.clientWidth ?? 280;
    const gap = 24;
    const scrollAmount = cardWidth + gap;
    scrollRef.current.scrollBy({
      left: direction === "left" ? -scrollAmount : scrollAmount,
      behavior: reduceMotion ? "auto" : "smooth",
    });
  };

  const handleAddToCart = (item: PopularItem) => {
    if (!canOrder) {
      toast({
        title: "We're closed right now",
        description: nextOpeningLabel
          ? `${nextOpeningLabel}. You can still browse the menu.`
          : "Ordering reopens with our next service.",
        variant: "destructive",
      });
      return;
    }
    if (!addItem({
      id: item.id,
      name: item.name,
      price: item.price,
      image_url: item.image_url ?? undefined,
    })) {
      toast({ title: "Your cart is full", description: "Remove an item before adding more.", variant: "destructive" });
      return;
    }
    toast({ title: "Added to cart", description: `${item.name} added successfully` });
  };

  if (isLoading) {
    return (
      <section className="py-16 bg-muted/20">
        <div className="container">
          <LoadingStatus label="Loading popular dishes" />
        </div>
      </section>
    );
  }

  if (isError) {
    return (
      <section className="py-8 bg-muted/20">
        <div className="container">
          <ErrorRetry
            message="We couldn't load our popular dishes right now."
            onRetry={() => void refetch()}
            isRetrying={isRefetching}
          />
        </div>
      </section>
    );
  }

  if (items.length === 0) return null;

  return (
    <section
      ref={(el) => {
        sectionRef.current = el;
        if (typeof forwardedRef === "function") forwardedRef(el);
        else if (forwardedRef && typeof forwardedRef === "object") {
          (forwardedRef as { current: HTMLElement | null }).current = el;
        }
      }}
      className="py-8 md:py-10 bg-gradient-to-b from-background to-muted/20 overflow-hidden"
    >
      <div className="container px-4 md:px-6">
        {/* Header */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6 }}
          className="flex items-end justify-between mb-5 md:mb-6"
        >
          <div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondary/15 text-secondary-foreground text-xs font-medium mb-2 border border-secondary/30">
              <Star className="w-3.5 h-3.5 fill-gold-text text-gold-text" />
              Customer Favorites
            </span>
            <h2 className="font-display text-2xl sm:text-3xl md:text-4xl font-bold text-foreground">
              Popular <span className="text-gold-text">Dishes</span>
            </h2>
          </div>
          <div className="hidden sm:flex gap-2">
            <Button
              variant="outline"
              size="icon"
              aria-label="Scroll popular dishes left"
              className="rounded-full border-border hover:bg-primary hover:text-primary-foreground transition-colors"
              onClick={() => scroll("left")}
            >
              <ChevronLeft className="h-5 w-5" />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-label="Scroll popular dishes right"
              className="rounded-full border-border hover:bg-primary hover:text-primary-foreground transition-colors"
              onClick={() => scroll("right")}
            >
              <ChevronRight className="h-5 w-5" />
            </Button>
          </div>
        </motion.div>

        {/* Carousel */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.6, delay: 0.2 }}
        >
          <div
            ref={scrollRef}
            role="region"
            aria-roledescription="carousel"
            aria-label="Popular dishes"
            className="flex snap-x snap-mandatory gap-4 overflow-x-auto overscroll-x-contain scrollbar-hide pb-4 -mx-4 px-4 sm:gap-5 md:gap-6"
            style={{ scrollbarWidth: "none", msOverflowStyle: "none" }}
            onMouseEnter={() => { paused.current = true; if (resumeTimeout.current) clearTimeout(resumeTimeout.current); }}
            onMouseLeave={() => { paused.current = false; }}
            onFocus={() => { paused.current = true; if (resumeTimeout.current) clearTimeout(resumeTimeout.current); }}
            onBlur={() => { paused.current = false; }}
            onTouchStart={() => pauseAutoScroll(4000)}
          >
            {[...items, ...items, ...items].map((item, index) => {
              const isDuplicate = index >= items.length;
              return (
              <div
                key={`${item.id}-${index}`}
                aria-hidden={isDuplicate || undefined}
                className="w-[min(170px,72vw)] shrink-0 snap-start sm:w-[190px] md:w-[220px] lg:w-[240px]"
              >
                <div className="group bg-card rounded-2xl border border-border overflow-hidden hover:shadow-xl hover:border-primary/30 transition-all duration-300">
                <Link
                  to={`/product/${item.id}`}
                  tabIndex={isDuplicate ? -1 : undefined}
                  aria-label={`View ${item.name}`}
                  className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <div className="relative aspect-[3/2] overflow-hidden">
                    <BlurImage
                      src={resolveImageUrl(item.image_url, dishButterChicken)}
                      srcSet={supabaseImageSrcSet(sanitizeImageUrl(item.image_url), [240, 360, 480])}
                      sizes="(min-width: 1024px) 240px, (min-width: 768px) 220px, 170px"
                      fallbackSrc={dishButterChicken}
                      labelFallback
                      alt={item.name}
                      wrapperClassName="absolute inset-0 w-full h-full"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                    <div className="absolute top-2 left-2 sm:top-3 sm:left-3 flex gap-1 sm:gap-1.5">
                      {item.is_spicy && (
                        <span className="bg-red-700/95 text-white text-[10px] sm:text-xs font-medium px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full backdrop-blur-sm flex items-center gap-0.5 sm:gap-1">
                          <Flame className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> Spicy
                        </span>
                      )}
                      {item.is_veg && (
                        <span className="bg-green-700/95 text-white text-[10px] sm:text-xs font-medium px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full backdrop-blur-sm flex items-center gap-0.5 sm:gap-1">
                          <Leaf className="w-2.5 h-2.5 sm:w-3 sm:h-3" /> Veg
                        </span>
                      )}
                    </div>
                    <div className="absolute top-2 right-2 sm:top-3 sm:right-3">
                      <span className="bg-secondary/90 text-secondary-foreground text-[10px] sm:text-xs font-bold px-2 sm:px-2.5 py-0.5 sm:py-1 rounded-full backdrop-blur-sm flex items-center gap-0.5 sm:gap-1">
                        <Star className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-current" /> Popular
                      </span>
                    </div>
                  </div>
                  <div className="p-2.5 pb-0 sm:p-3 sm:pb-0 md:p-4 md:pb-0">
                    <p className="text-[10px] sm:text-xs text-muted-foreground font-medium uppercase tracking-wider mb-0.5 sm:mb-1">
                      {item.category}
                    </p>
                    <h3 className="font-display text-sm sm:text-base font-semibold text-foreground group-hover:text-primary transition-colors line-clamp-1">
                      {item.name}
                    </h3>
                    {item.description && (
                      <p className="text-muted-foreground text-xs sm:text-sm mt-0.5 line-clamp-1">
                        {item.description}
                      </p>
                    )}
                  </div>
                </Link>
                  <div className="flex items-center justify-between p-2.5 pt-2 sm:p-3 sm:pt-3 md:p-4 md:pt-3">
                    <span className="text-base sm:text-lg font-bold text-primary">
                      ৳{item.price}
                    </span>
                    <Button
                      size="sm"
                      tabIndex={isDuplicate ? -1 : undefined}
                      disabled={!canOrder}
                      aria-label={`Add ${item.name} to cart`}
                      className="rounded-full bg-primary text-primary-foreground hover:bg-primary/90 gap-1 sm:gap-1.5 text-xs sm:text-sm min-h-11 px-3 sm:px-4"
                      onClick={() => handleAddToCart(item)}
                    >
                      <ShoppingBag className="w-3 h-3 sm:w-4 sm:h-4" aria-hidden="true" />
                      {canOrder ? "Add" : "Closed"}
                    </Button>
                  </div>
                </div>
              </div>
              );
            })}
          </div>
        </motion.div>

        {/* View all link */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.7, duration: 0.5 }}
          className="text-center mt-6"
        >
          <Button
            asChild
            size="default"
            variant="outline"
            className="rounded-full border-primary text-primary hover:bg-primary hover:text-primary-foreground gap-2 px-6 py-4 text-sm transition-all duration-300"
          >
            <Link to="/menu">
              View All Dishes
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
        </motion.div>
      </div>
    </section>
  );
});

PopularItems.displayName = "PopularItems";

export default PopularItems;
