import { useState, useEffect, useMemo, useRef } from "react";
import { motion } from "framer-motion";
import { 
  Flame, Leaf, Star, ShoppingBag, Eye, ArrowLeft, Search, ArrowUpDown,
  UtensilsCrossed, Coffee, Pizza, Salad, Beef, Fish as FishIcon, Soup, IceCream, Cookie, 
  Sandwich, Drumstick, Egg, Croissant, Apple, Cherry, Grape, Cake, Wine, Beer, 
  GlassWater, CupSoda, Milk, Wheat, ChefHat, LucideIcon,
  SlidersHorizontal, ShieldCheck, X
} from "lucide-react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import ImageLightbox from "@/components/ImageLightbox";
import DishDetailModal, { type DishDetail } from "@/components/DishDetailModal";
import OrderDialog from "@/components/OrderDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { GlidePill } from "@/components/ui/animated-pill";
import { ExpandingSearch } from "@/components/ui/expanding-search";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useActiveMenuItems, useVisibleCategories } from "@/hooks/usePublicData";
import { resolveCategoryParam, filterItemsByCategory } from "@/lib/menu";
import { useCart } from "@/contexts/CartContext";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";
import Header from "@/components/Header";
import ComingSoonBanner from "@/components/ComingSoonBanner";
import Footer from "@/components/Footer";
import BlurImage from "@/components/ui/blur-image";
import { resolveImageUrl, sanitizeImageUrl } from "@/lib/imageUrl";
import { createdAtTime, supabaseImageSrcSet } from "@/lib/publicFrontend";
import { ErrorRetry } from "@/components/PublicState";
import Seo from "@/components/Seo";


// Import local dish images as fallbacks
import dishBiryani from "@/assets/dish-biryani.jpg";
import dishButterChicken from "@/assets/dish-butter-chicken.jpg";
import dishFish from "@/assets/dish-fish.jpg";
import dishVegetable from "@/assets/dish-vegetable.jpg";
import dishCoffee from "@/assets/dish-coffee.jpg";
import dishBurger from "@/assets/dish-burger.jpg";
import { applyDishConsistencyList } from "@/lib/dishConsistency";

// Map categories/keywords to fallback images
const getFallbackImage = (name: string, category: string): string => {
  const lowerName = name.toLowerCase();
  const lowerCategory = category.toLowerCase();
  
  if (lowerName.includes('biryani')) return dishBiryani;
  if (lowerName.includes('butter chicken') || lowerName.includes('tikka') || lowerName.includes('paneer')) return dishButterChicken;
  if (lowerName.includes('fish') || lowerName.includes('ilish')) return dishFish;
  if (lowerName.includes('vegetable') || lowerName.includes('veg curry')) return dishVegetable;
  if (lowerName.includes('coffee') || lowerName.includes('cappuccino') || lowerName.includes('lassi')) return dishCoffee;
  if (lowerName.includes('burger')) return dishBurger;
  
  // Category-based fallbacks
  if (lowerCategory.includes('beverage') || lowerCategory.includes('drink')) return dishCoffee;
  if (lowerCategory.includes('main') || lowerCategory.includes('curry')) return dishButterChicken;
  if (lowerCategory.includes('biryani')) return dishBiryani;
  
  return dishButterChicken; // Default fallback
};

// Map of preset icon names to their components
const presetIconMap: Record<string, LucideIcon> = {
  UtensilsCrossed, ChefHat, Pizza, Beef, Drumstick, Fish: FishIcon, Salad, Soup, Sandwich,
  Egg, Coffee, CupSoda, Beer, Wine, GlassWater, Milk, IceCream, Cake, Cookie,
  Croissant, Apple, Cherry, Grape, Flame, Leaf, Wheat
};

interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  category: string;
  image_url: string | null;
  images: string[] | null;
  is_popular: boolean | null;
  is_spicy: boolean | null;
  is_veg: boolean | null;
  is_active: boolean | null;
  ingredients?: string[] | null;
  allergens?: string[] | null;
  spice_level?: number | null;
  prep_time_minutes?: number | null;
  created_at?: string | null;
}

interface Category {
  id: string;
  name: string;
  icon_url: string | null;
  is_visible: boolean;
  sort_order: number;
}

// Skeleton card that mirrors the real menu card layout for perceived speed
const MenuCardSkeleton = () => (
  <div
    aria-hidden="true"
    className="bg-card rounded-2xl overflow-hidden shadow-elegant border border-border animate-pulse"
  >
    <div className="aspect-[4/3] bg-muted" />
    <div className="p-4 sm:p-5 lg:p-6 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div className="h-5 bg-muted rounded-md w-2/3" />
        <div className="hidden sm:block h-5 bg-muted rounded-md w-14" />
      </div>
      <div className="space-y-2">
        <div className="h-3.5 bg-muted rounded-md w-full" />
        <div className="h-3.5 bg-muted rounded-md w-4/5" />
      </div>
      <div className="h-9 bg-muted rounded-md w-full" />
    </div>
  </div>
);

const MenuPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const categoryFromUrl = searchParams.get('category');

  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<"default" | "price_low" | "price_high" | "newest">("default");
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<MenuItem | null>(null);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<MenuItem | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [dietFilters, setDietFilters] = useState({ veg: false, mildOnly: false, popular: false });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [excludedAllergens, setExcludedAllergens] = useState<string[]>([]);
  const { toast } = useToast();
  const { addItem } = useCart();
  const { isOpen: isRestaurantOpen, isLoading: hoursLoading, nextOpeningLabel } = useOpeningStatus();
  const canOrder = hoursLoading || isRestaurantOpen;
  const closedReason = nextOpeningLabel
    ? `${nextOpeningLabel}. You can still browse the menu.`
    : "Ordering reopens with our next service.";

  // Shared cache with the homepage sections; one realtime channel
  // invalidates both keys when admin edits menu/categories.
  const {
    data: categoryRows, isLoading: categoriesLoading,
    isError: categoriesError, refetch: refetchCategories, isRefetching: refetchingCategories,
  } = useVisibleCategories<Category>();
  const {
    data: menuRows, isLoading: itemsLoading,
    isError: itemsError, refetch: refetchItems, isRefetching: refetchingItems,
  } = useActiveMenuItems<MenuItem>();
  const isError = categoriesError || itemsError;
  const categories = useMemo(() => categoryRows ?? [], [categoryRows]);
  const menuItems = useMemo(
    () => applyDishConsistencyList(menuRows ?? []),
    [menuRows],
  );
  const isLoading = categoriesLoading || itemsLoading;

  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const resultsRef = useRef<HTMLDivElement | null>(null);

  // Category deep-link filter: ?category= (exact name, any casing, or
  // slug) filters the grid to that category. Unknown values resolve to
  // null once loaded and show an explicit empty state below.
  const knownCategoryNames = useMemo(() => {
    const names = categories.map((c) => c.name);
    if (menuItems.some((i) => !names.includes(i.category))) names.push("Other");
    return names;
  }, [categories, menuItems]);
  const resolvedCategory = categoryFromUrl
    ? resolveCategoryParam(categoryFromUrl, knownCategoryNames)
    : "All";
  const activeCategory = resolvedCategory ?? categoryFromUrl ?? "All";
  const categoryNotFound = !isLoading && !!categoryFromUrl && !resolvedCategory;

  const handleCategoryChange = (category: string) => {
    const next = new URLSearchParams(searchParams);
    if (category === "All") next.delete('category');
    else next.set('category', category);
    setSearchParams(next, { preventScrollReset: true });
  };

  // Deep link: bring the filtered results into view once data loads.
  const deepLinkScrolledFor = useRef<string | null>(null);
  useEffect(() => {
    if (isLoading || !categoryFromUrl) return;
    if (deepLinkScrolledFor.current === categoryFromUrl) return;
    deepLinkScrolledFor.current = categoryFromUrl;
    const t = window.setTimeout(() => {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      resultsRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }, 150);
    return () => window.clearTimeout(t);
  }, [isLoading, categoryFromUrl]);

  // Keep the active tab scrolled into view inside the tab bar
  useEffect(() => {
    const tab = tabRefs.current[activeCategory];
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    tab?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", inline: "center", block: "nearest" });
  }, [activeCategory]);

  // All allergens present across the menu, for exclusion filters
  const allAllergens = useMemo(() => {
    const set = new Set<string>();
    menuItems.forEach(item => item.allergens?.forEach(a => set.add(a)));
    return Array.from(set).sort();
  }, [menuItems]);

  // Filter and sort items
  const filteredAndSortedItems = useMemo(() => {
    let result = categoryNotFound
      ? []
      : filterItemsByCategory([...menuItems], resolvedCategory, categories.map((c) => c.name));

    // Search filter
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase();
      result = result.filter(item => 
        item.name.toLowerCase().includes(query) ||
        item.description?.toLowerCase().includes(query) ||
        item.category.toLowerCase().includes(query) ||
        item.ingredients?.some(ing => ing.toLowerCase().includes(query))
      );
    }

    // Dietary filters
    if (dietFilters.veg) {
      result = result.filter(item => item.is_veg);
    }
    if (dietFilters.mildOnly) {
      result = result.filter(item => !item.is_spicy);
    }
    if (dietFilters.popular) {
      result = result.filter(item => item.is_popular);
    }

    // Allergen exclusions
    if (excludedAllergens.length > 0) {
      result = result.filter(item =>
        !item.allergens?.some(a => excludedAllergens.includes(a))
      );
    }
    

    
    // Sorting
    switch (sortBy) {
      case "price_low":
        result.sort((a, b) => a.price - b.price);
        break;
      case "price_high":
        result.sort((a, b) => b.price - a.price);
        break;
      case "newest":
        result.sort((a, b) => createdAtTime(b) - createdAtTime(a));
        break;
      default:
        // Keep original sort_order
        break;
    }
    
    return result;
  }, [menuItems, searchQuery, sortBy, dietFilters, excludedAllergens, resolvedCategory, categoryNotFound, categories]);

  // Group the filtered items into their visible categories (in sort order)
  const groupedItems = useMemo(() => {
    const groups: { category: Category; items: MenuItem[] }[] = [];
    for (const cat of categories) {
      const items = filteredAndSortedItems.filter((i) => i.category === cat.name);
      if (items.length > 0) groups.push({ category: cat, items });
    }
    // Items whose category isn't in the visible categories list
    const known = new Set(categories.map((c) => c.name));
    const other = filteredAndSortedItems.filter((i) => !known.has(i.category));
    if (other.length > 0) {
      groups.push({
        category: { id: "other", name: "Other", icon_url: null, is_visible: true, sort_order: 999 },
        items: other,
      });
    }
    return groups;
  }, [filteredAndSortedItems, categories]);

  // Tabs always list every category so a filtered view can switch
  // straight to another category (groupedItems only has the filtered one).
  const tabCategories = useMemo<Category[]>(() => {
    const known = new Set(categories.map((c) => c.name));
    // Zero-item categories get no tab (deep links to them still resolve
    // via knownCategoryNames and show the explicit empty state).
    const tabs = categories.filter((c) => menuItems.some((i) => i.category === c.name));
    if (menuItems.some((i) => !known.has(i.category))) {
      tabs.push({ id: "other", name: "Other", icon_url: null, is_visible: true, sort_order: 999 });
    }
    return tabs;
  }, [categories, menuItems]);

  const handleItemClick = (item: MenuItem) => {
    setSelectedItem(item);
    setQuantity(1);
    setIsDialogOpen(true);
  };

  const handleViewImage = (item: MenuItem, e: React.MouseEvent) => {
    e.stopPropagation();
    // Eye = full-image lightbox (image click opens the detail modal).
    setLightboxItem(item);
    setIsLightboxOpen(true);
  };

  const handleImageClick = (item: MenuItem) => {
    setDetailItem(item);
    setIsDetailOpen(true);
  };

  const handleDetailAddToCart = (item: DishDetail) => {
    if (!canOrder) {
      toast({
        title: "We're closed right now",
        description: closedReason,
        variant: "destructive",
      });
      return;
    }
    if (!addItem({
      id: item.id,
      name: item.name,
      price: item.price,
      image_url: item.image_url || undefined
    })) {
      toast({ title: "Your cart is full", description: "Remove an item before adding more.", variant: "destructive" });
      return;
    }
    toast({
      title: "Added to your order 🎉",
      description: `1x ${item.name} - ৳${item.price}`,
      action: (
        <ToastAction altText="Go to checkout" onClick={() => navigate('/checkout')}>
          Checkout
        </ToastAction>
      ),
    });
    setIsDetailOpen(false);
    setDetailItem(null);
  };

  const toggleAllergenExclusion = (allergen: string) => {
    setExcludedAllergens(prev =>
      prev.includes(allergen) ? prev.filter(a => a !== allergen) : [...prev, allergen]
    );
  };

  const hasActiveFilters =
    dietFilters.veg || dietFilters.mildOnly || dietFilters.popular ||
    excludedAllergens.length > 0 || activeCategory !== "All";

  const clearFilters = () => {
    setDietFilters({ veg: false, mildOnly: false, popular: false });
    setExcludedAllergens([]);
    handleCategoryChange("All");
  };


  const getItemImages = (item: MenuItem): string[] => {
    const candidates = [item.image_url, ...(item.images ?? [])]
      .map((img) => sanitizeImageUrl(img))
      .filter((img): img is string => Boolean(img));
    const unique = [...new Set(candidates)];
    return unique.length > 0 ? unique : [getFallbackImage(item.name, item.category)];
  };

  const handleAddToOrder = (goToCheckout = false) => {
    if (!selectedItem) return;
    if (!canOrder) {
      toast({
        title: "We're closed right now",
        description: closedReason,
        variant: "destructive",
      });
      return;
    }
    if (!addItem({
      id: selectedItem.id,
      name: selectedItem.name,
      price: selectedItem.price,
      image_url: selectedItem.image_url || undefined
    }, quantity)) {
      toast({ title: "Your cart is full", description: "Remove an item before adding more.", variant: "destructive" });
      return;
    }

    if (goToCheckout) {
      setIsDialogOpen(false);
      setSelectedItem(null);
      setQuantity(1);
      navigate('/checkout');
      return;
    }

    toast({
      title: "Added to your order 🎉",
      description: `${quantity}x ${selectedItem.name} - ৳${selectedItem.price * quantity}`,
      action: (
        <ToastAction altText="Go to checkout" onClick={() => navigate('/checkout')}>
          Checkout
        </ToastAction>
      ),
    });
    setIsDialogOpen(false);
    setSelectedItem(null);
    setQuantity(1);
  };

  const renderMenuCard = (item: MenuItem, index: number) => (
    <motion.div
      key={item.id}
      initial={{ opacity: 0, y: 30 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-40px" }}
      transition={{ delay: Math.min(index, 6) * 0.05, duration: 0.5 }}
      className="group bg-card rounded-2xl overflow-hidden shadow-elegant border border-border hover:shadow-elegant-lg hover:-translate-y-1 hover:border-secondary/40 focus-within:shadow-elegant-lg focus-within:border-secondary/40 transition-all duration-300 ease-out"
    >
      {/* Image - Click to view dish details */}
      <div className="relative aspect-[4/3] overflow-hidden bg-muted">
        <BlurImage
          src={resolveImageUrl(item.image_url, getFallbackImage(item.name, item.category))}
          srcSet={supabaseImageSrcSet(sanitizeImageUrl(item.image_url))}
          sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
          fallbackSrc={getFallbackImage(item.name, item.category)}
          labelFallback
          alt={item.name}
          wrapperClassName="absolute inset-0 w-full h-full"
          className="w-full h-full object-cover transition-transform duration-500 ease-out group-hover:scale-110 motion-reduce:group-hover:scale-100"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-primary/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-300" />
        <button
          type="button"
          onClick={() => handleImageClick(item)}
          aria-label={`View details of ${item.name}`}
          className="absolute inset-0 z-[1] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-secondary"
        />

        {/* Eye Icon - View Details */}
        <button
          onClick={(e) => handleViewImage(item, e)}
          aria-label={`View full image of ${item.name}`}
          className="absolute top-2 right-2 z-[2] sm:top-4 sm:right-4 flex h-11 w-11 items-center justify-center rounded-full bg-card/90 backdrop-blur-sm text-foreground hover:bg-secondary hover:text-secondary-foreground hover:scale-110 focus-visible:scale-110 focus-visible:bg-secondary focus-visible:text-secondary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary transition-all duration-200 opacity-100 md:opacity-0 md:group-hover:opacity-100 group-focus-within:opacity-100 focus-visible:opacity-100 shadow-lg"
          title="View full image"
        >
          <Eye className="h-4 w-4 sm:h-5 sm:w-5" />
        </button>

        {/* Badges */}
        <div className="pointer-events-none absolute top-3 left-3 z-[2] sm:top-4 sm:left-4 flex flex-wrap gap-1.5 sm:gap-2 max-w-[75%]">
          {item.is_popular && (
            <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full bg-secondary text-secondary-foreground text-[10px] sm:text-xs font-medium">
              <Star className="h-2.5 w-2.5 sm:h-3 sm:w-3 fill-current" />
              Popular
            </span>
          )}
          {item.is_spicy && (
            <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full bg-red-700 text-white text-[10px] sm:text-xs font-medium">
              <Flame className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
              Spicy
            </span>
          )}
          {item.is_veg && (
            <span className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-0.5 sm:py-1 rounded-full bg-green-700 text-white text-[10px] sm:text-xs font-medium">
              <Leaf className="h-2.5 w-2.5 sm:h-3 sm:w-3" />
              Veg
            </span>
          )}
        </div>

        {/* Price Badge */}
        <div className="pointer-events-none absolute bottom-3 right-3 z-[2] sm:bottom-4 sm:right-4">
          <span className="inline-block px-2 py-1 sm:px-3 sm:py-1.5 rounded-lg bg-card/95 backdrop-blur-sm font-display text-base sm:text-lg font-bold text-gold-text">
            ৳{item.price}
          </span>
        </div>
      </div>

      {/* Content */}
      <div className="min-w-0 p-3 sm:p-5 lg:p-6">
        <div className="flex items-start justify-between gap-2 sm:gap-4 mb-2">
          <h3 className="min-w-0 font-display text-base sm:text-lg lg:text-xl font-semibold text-foreground group-hover:text-gold-text group-focus-within:text-gold-text transition-colors duration-300 line-clamp-2">
            <Link to={`/product/${item.id}`} className="break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">{item.name}</Link>
          </h3>
          <span className="hidden sm:inline text-xs text-muted-foreground bg-muted px-2 py-1 rounded shrink-0">
            {item.category}
          </span>
        </div>
        <p className="text-muted-foreground text-xs sm:text-sm leading-relaxed mb-3 sm:mb-4 line-clamp-2">
          {item.description}
        </p>
        <Button
          onClick={() => handleItemClick(item)} disabled={!canOrder} aria-disabled={!canOrder} title={!canOrder ? closedReason : undefined}
          size="sm"
          className="h-auto min-h-11 w-full whitespace-normal py-2 leading-tight bg-primary hover:bg-primary/90 text-primary-foreground sm:text-sm transition-all duration-200 hover:shadow-lg hover:shadow-primary/25 active:scale-[0.98] focus-visible:ring-2 focus-visible:ring-secondary focus-visible:ring-offset-2"
        >
          <ShoppingBag className="h-4 w-4 mr-2" />
          {canOrder ? "Order Now" : "Closed — ordering unavailable"}
        </Button>
      </div>
    </motion.div>
  );

  // Schema always describes the full active menu (incl. "Other"), never
  // the visitor's current search/filter view.
  const schemaSections = (() => {
    const known = new Set(categories.map((c) => c.name));
    const sections = categories
      .map((category) => ({ category, items: menuItems.filter((m) => m.category === category.name) }))
      .filter(({ items }) => items.length > 0);
    const other = menuItems.filter((m) => !known.has(m.category));
    if (other.length > 0) {
      sections.push({
        category: { id: "other", name: "Other", icon_url: null, is_visible: true, sort_order: 999 },
        items: other,
      });
    }
    return sections;
  })();
  const menuSchema = {
    "@context": "https://schema.org",
    "@type": "Menu",
    name: "Belly Full Menu",
    hasMenuSection: schemaSections.map(({ category, items }) => ({
      "@type": "MenuSection",
      name: category.name,
      hasMenuItem: items.map((m) => ({
        "@type": "MenuItem",
        name: m.name,
        description: m.description ?? undefined,
        url: `https://bellyfull.lovable.app/product/${m.id}`,
        offers: {
          "@type": "Offer",
          price: m.price,
          priceCurrency: "BDT",
          availability: "https://schema.org/InStock",
        },
      })),
    })),
  };

  return (
    <div className="min-h-screen bg-background">
      <Seo
        title="Menu — Belly Full Restaurant, Kishoreganj"
        description="Browse Belly Full's full multicuisine menu — Bengali, Indian and international dishes with prices, photos and online ordering."
        path="/menu"
        ogTitle="Menu — Belly Full Restaurant"
        ogDescription="Browse our full menu of Bengali, Indian and international dishes."
      >
        <script type="application/ld+json">{JSON.stringify(menuSchema)}</script>
      </Seo>
      <Header />
      <ComingSoonBanner />
      
      
      <main className="pt-24 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-16">
        <div className="container">

          {/* Page Header */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6 }}
            className="text-center max-w-2xl mx-auto mb-6 sm:mb-10"
          >
            <span className="inline-block px-4 py-1.5 rounded-full bg-secondary/20 text-secondary-foreground text-sm font-medium mb-4">
              Full Menu
            </span>
            <h1 className="font-display text-3xl sm:text-4xl md:text-5xl font-bold text-foreground mb-4">
              Explore Our <span className="text-gold-text">Complete Menu</span>
            </h1>
            <p className="text-muted-foreground text-lg">
              Browse through all our delicious dishes and find your favorites
            </p>
          </motion.div>

          {/* Search and Sort Controls */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15, duration: 0.6 }}
            className="mx-auto mb-4 flex w-full max-w-3xl flex-col gap-3 sm:flex-row sm:gap-4"
          >
            {/* Search Bar */}
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                type="text"
                placeholder="Search dishes..."
                aria-label="Search menu dishes"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-11 pl-10 bg-card border-border"
              />
            </div>
            
            {/* Sort Dropdown */}
            <div className="flex w-full items-center gap-2 sm:w-auto">
              <label htmlFor="menu-sort" className="shrink-0 text-sm font-medium text-foreground">Sort by</label>
              <Select value={sortBy} onValueChange={(value) => setSortBy(value as typeof sortBy)}>
              <SelectTrigger id="menu-sort" className="min-h-11 w-full bg-card border-border sm:w-[170px]">
                <ArrowUpDown className="h-4 w-4 mr-2 shrink-0 text-muted-foreground" aria-hidden="true" />
                <SelectValue placeholder="Default" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="default">Default</SelectItem>
                <SelectItem value="price_low">Price: Low to High</SelectItem>
                <SelectItem value="price_high">Price: High to Low</SelectItem>
                <SelectItem value="newest">Newest First</SelectItem>
              </SelectContent>
              </Select>
            </div>
          </motion.div>

          {/* Filters — preferences and allergen exclusions in one tidy panel */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.18, duration: 0.6 }}
            className="mx-auto mb-6 w-full max-w-3xl"
          >
            <button
              type="button"
              onClick={() => setFiltersOpen((v) => !v)}
              aria-expanded={filtersOpen}
              aria-controls="menu-filters-panel"
              className="mb-2 flex min-h-11 w-full items-center justify-between rounded-xl border border-border bg-card px-4 text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:hidden"
            >
              <span className="inline-flex items-center gap-2"><SlidersHorizontal className="h-4 w-4" aria-hidden="true" /> Filters{hasActiveFilters ? " (active)" : ""}</span>
              <span aria-hidden="true">{filtersOpen ? "−" : "+"}</span>
            </button>
            <div id="menu-filters-panel" className={`${filtersOpen ? "block" : "hidden"} rounded-2xl border border-border bg-card/70 p-3 shadow-elegant sm:block sm:p-4`}>
              {/* Preferences */}
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-muted-foreground sm:w-32 sm:justify-end sm:text-xs">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Preferences
                </span>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Dietary filters">
                  <Button
                    size="sm"
                    variant={dietFilters.veg ? "default" : "outline"}
                    onClick={() => setDietFilters((f) => ({ ...f, veg: !f.veg }))}
                    aria-pressed={dietFilters.veg}
                    className={
                      dietFilters.veg
                        ? "min-h-11 text-primary-foreground"
                        : "min-h-11 bg-background text-muted-foreground hover:text-foreground"
                    }
                  >
                    <Leaf className="mr-1 h-3.5 w-3.5" /> Vegetarian
                  </Button>
                  <Button
                    size="sm"
                    variant={dietFilters.mildOnly ? "default" : "outline"}
                    onClick={() => setDietFilters((f) => ({ ...f, mildOnly: !f.mildOnly }))}
                    aria-pressed={dietFilters.mildOnly}
                    className={
                      dietFilters.mildOnly
                        ? "min-h-11 text-primary-foreground"
                        : "min-h-11 bg-background text-muted-foreground hover:text-foreground"
                    }
                  >
                    <Flame className="mr-1 h-3.5 w-3.5" /> Mild Only
                  </Button>
                  <Button
                    size="sm"
                    variant={dietFilters.popular ? "default" : "outline"}
                    onClick={() => setDietFilters((f) => ({ ...f, popular: !f.popular }))}
                    aria-pressed={dietFilters.popular}
                    className={
                      dietFilters.popular
                        ? "min-h-11 text-primary-foreground"
                        : "min-h-11 bg-background text-muted-foreground hover:text-foreground"
                    }
                  >
                    <Star className="mr-1 h-3.5 w-3.5" /> Popular
                  </Button>
                </div>
              </div>

              {allAllergens.length > 0 && (
                <>
                  <div className="my-3 border-t border-border/60" aria-hidden="true" />
                  {/* Allergen exclusions */}
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
                    <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[11px] font-semibold uppercase tracking-wider text-muted-foreground sm:w-32 sm:justify-end sm:pt-1.5 sm:text-xs">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Allergen-free
                    </span>
                    <div
                      className="flex flex-wrap gap-1.5"
                      role="group"
                      aria-label="Exclude allergens"
                    >
                      {allAllergens.map((allergen) => {
                        const active = excludedAllergens.includes(allergen);
                        return (
                          <button
                            key={allergen}
                            onClick={() => toggleAllergenExclusion(allergen)}
                            aria-pressed={active}
                            className={`inline-flex items-center gap-1 min-h-11 rounded-full border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              active
                                ? "border-destructive bg-destructive text-destructive-foreground"
                                : "border-border bg-background text-muted-foreground hover:border-destructive/50 hover:text-foreground"
                            }`}
                          >
                            {active && <X className="h-3 w-3" />}
                            No {allergen}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}

              {/* Match count + one-tap reset */}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
                <p className="text-xs text-muted-foreground sm:text-sm">
                  {filteredAndSortedItems.length}{" "}
                  {filteredAndSortedItems.length === 1 ? "dish" : "dishes"}
                  {hasActiveFilters
                    ? filteredAndSortedItems.length === 1
                      ? " matches your filters"
                      : " match your filters"
                    : " on the menu"}
                </p>
                {hasActiveFilters && (
                  <button
                    onClick={clearFilters}
                    className="inline-flex min-h-11 items-center gap-1 rounded-full border border-border bg-background px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-destructive/50 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <X className="h-3 w-3" /> Clear filters
                  </button>
                )}
              </div>
            </div>
          </motion.div>

          {/* Category Tabs — sticky filter, synced with ?category= */}
          <motion.div
            ref={resultsRef}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2, duration: 0.6 }}
            className="sticky top-14 scroll-mt-24 sm:top-[3.75rem] z-30 -mx-4 px-4 sm:-mx-6 sm:px-6 py-2 sm:py-2.5 mb-6 sm:mb-8 bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 border-b border-border/50"
          >
            <div
              className="mx-auto flex max-w-3xl gap-2 overflow-x-auto scrollbar-none sm:justify-center sm:gap-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              role="tablist"
              aria-label="Menu categories"
            >
              <button
                ref={(el) => { tabRefs.current["All"] = el; }}
                role="tab"
                aria-selected={activeCategory === "All"}
                onClick={() => handleCategoryChange("All")}
                className={`relative isolate shrink-0 inline-flex min-h-11 items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                  activeCategory === "All"
                    ? "text-primary-foreground"
                    : "bg-card border border-border text-muted-foreground hover:text-foreground hover:border-primary"
                }`}
              >
                {activeCategory === "All" && <GlidePill layoutId="menu-category-pill" />}
                <span className="relative z-10">All</span>
              </button>
              {tabCategories.map((category) => (
                <button
                  key={category.id}
                  ref={(el) => { tabRefs.current[category.name] = el; }}
                  role="tab"
                  aria-selected={activeCategory === category.name}
                  onClick={() => handleCategoryChange(category.name)}
                  className={`relative isolate shrink-0 inline-flex min-h-11 items-center gap-2 px-4 py-2 rounded-full text-sm font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
                    activeCategory === category.name
                      ? "text-primary-foreground"
                      : "bg-card border border-border text-muted-foreground hover:text-foreground hover:border-primary"
                  }`}
                >
                  {activeCategory === category.name && <GlidePill layoutId="menu-category-pill" />}
                  <span className="relative z-10 inline-flex">{category.icon_url && (
                    category.icon_url.startsWith('preset:') ? (
                      (() => {
                        const iconName = category.icon_url.replace('preset:', '');
                        const IconComponent = presetIconMap[iconName] || UtensilsCrossed;
                        return <IconComponent className="w-4 h-4" />;
                      })()
                    ) : (
                      <img
                        src={sanitizeImageUrl(category.icon_url) ?? undefined}
                        alt=""
                        width={16}
                        height={16}
                        className="w-4 h-4 object-cover rounded"
                        loading="lazy"
                        decoding="async"
                      />
                    )
                  )}</span>
                  <span className="relative z-10">{category.name}</span>
                </button>
              ))}
            </div>
          </motion.div>

          {/* Loading State — skeleton grid mirrors final layout */}
          {isLoading && (
            <div
              className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6 lg:gap-8"
              role="status"
              aria-label="Loading menu items"
            >
              {Array.from({ length: 8 }).map((_, i) => (
                <MenuCardSkeleton key={i} />
              ))}
              <span className="sr-only">Loading menu…</span>
            </div>
          )}

          {/* Error State — a failed load is not an empty menu */}
          {!isLoading && isError && (
            <ErrorRetry
              message="We couldn't load our menu right now. Please check your connection and try again."
              onRetry={() => { void refetchCategories(); void refetchItems(); }}
              isRetrying={refetchingCategories || refetchingItems}
            />
          )}

          {/* Empty State */}
          {!isLoading && !isError && filteredAndSortedItems.length === 0 && (
            <div className="text-center py-12" role="status">
              <p className="text-muted-foreground">
                {categoryNotFound
                  ? `We couldn't find a "${categoryFromUrl}" category.`
                  : searchQuery
                    ? `No items found for "${searchQuery}"${activeCategory !== "All" ? ` in ${activeCategory}` : ""}`
                    : activeCategory !== "All"
                      ? `No dishes in ${activeCategory} match your filters right now.`
                      : "No menu items available at the moment."}
              </p>
              <div className="mt-2 flex flex-wrap justify-center gap-2">
                {searchQuery && (
                  <Button variant="link" onClick={() => setSearchQuery("")}>
                    Clear search
                  </Button>
                )}
                {activeCategory !== "All" && (
                  <Button variant="link" onClick={() => handleCategoryChange("All")}>
                    View all categories
                  </Button>
                )}
              </div>
            </div>
          )}

          {/* Results Count (search/filter mode) */}
          {!isLoading && !isError && filteredAndSortedItems.length > 0 && searchQuery && (
            <div className="text-center mb-6">
              <p className="text-sm text-muted-foreground">
                Showing {filteredAndSortedItems.length} {filteredAndSortedItems.length === 1 ? 'item' : 'items'}
                {` for "${searchQuery}"`}
              </p>
            </div>
          )}

          {/* Flat grid while searching */}
          {!isLoading && !isError && searchQuery && filteredAndSortedItems.length > 0 && (
            <>
              <h2 className="sr-only">Search Results</h2>
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6 lg:gap-8">
                {filteredAndSortedItems.map((item, index) => renderMenuCard(item, index))}
              </div>
            </>
          )}

          {/* Grouped menu sections (single section when filtered) */}
          {!isLoading && !isError && !searchQuery && groupedItems.length > 0 && (
            <div className="space-y-14">
              {groupedItems.map(({ category, items }) => (
                <section
                  key={category.id}
                  data-category={category.name}
                  aria-labelledby={`menu-section-${category.id}`}
                  className="scroll-mt-36 sm:scroll-mt-40"
                >
                  <div className="flex items-center gap-3 mb-6">
                    {category.icon_url && (
                      category.icon_url.startsWith('preset:') ? (
                        (() => {
                          const iconName = category.icon_url.replace('preset:', '');
                          const IconComponent = presetIconMap[iconName] || UtensilsCrossed;
                          return (
                            <span className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-secondary/15 text-gold-text">
                              <IconComponent className="w-5 h-5" />
                            </span>
                          );
                        })()
                      ) : (
                        <img
                          src={sanitizeImageUrl(category.icon_url) ?? undefined}
                          alt=""
                          width={36}
                          height={36}
                          className="w-9 h-9 object-cover rounded-full"
                          loading="lazy"
                          decoding="async"
                        />
                      )
                    )}
                    <h2
                      id={`menu-section-${category.id}`}
                      className="font-display text-2xl sm:text-3xl font-bold text-foreground"
                    >
                      {category.name}
                    </h2>
                    <span className="text-sm text-muted-foreground">
                      {items.length} {items.length === 1 ? 'item' : 'items'}
                    </span>
                    <div className="flex-1 h-px bg-border" aria-hidden="true" />
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6 lg:gap-8">
                    {items.map((item, index) => renderMenuCard(item, index))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      </main>

      <Footer />

      {/* Order Dialog (responsive product popup) */}
      <OrderDialog
        item={selectedItem}
        open={isDialogOpen}
        onOpenChange={setIsDialogOpen}
        quantity={quantity}
        onQuantityChange={setQuantity}
        canOrder={canOrder}
        closedReason={closedReason}
        onAddToOrder={handleAddToOrder}
        fallbackImage={selectedItem ? getFallbackImage(selectedItem.name, selectedItem.category) : dishButterChicken}
      />

      {/* Dish Detail Modal (ingredients, spice level, prep time, allergens) */}
      <DishDetailModal
        item={detailItem}
        open={isDetailOpen}
        onOpenChange={(open) => {
          setIsDetailOpen(open);
          if (!open) setDetailItem(null);
        }}
        fallbackImage={detailItem ? getFallbackImage(detailItem.name, detailItem.category) : dishButterChicken}
        onAddToCart={handleDetailAddToCart}
      />

      {/* Image Lightbox */}
      {lightboxItem && (
        <ImageLightbox
          images={getItemImages(lightboxItem)}
          isOpen={isLightboxOpen}
          onClose={() => {
            setIsLightboxOpen(false);
            setLightboxItem(null);
          }}
          alt={lightboxItem.name}
        />
      )}
    </div>
  );
};

export default MenuPage;
