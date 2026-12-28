import { useState, useRef, useEffect, useMemo } from "react";
import { motion, useInView } from "framer-motion";
import { Flame, Leaf, Star, ShoppingBag, Eye } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import ImageLightbox from "@/components/ImageLightbox";
import DishDetailModal, { type DishDetail } from "@/components/DishDetailModal";
import BlurImage from "@/components/ui/blur-image";
import { Button } from "@/components/ui/button";
import OrderDialog from "@/components/OrderDialog";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { useActiveMenuItems } from "@/hooks/usePublicData";
import { useCart } from "@/contexts/CartContext";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";
import { resolveImageUrl, sanitizeImageUrl } from "@/lib/imageUrl";
import { supabaseImageSrcSet } from "@/lib/publicFrontend";
import { ErrorRetry, LoadingStatus } from "@/components/PublicState";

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
}

const Menu = () => {
  const navigate = useNavigate();
  const [selectedItem, setSelectedItem] = useState<MenuItem | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [lightboxItem, setLightboxItem] = useState<MenuItem | null>(null);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [detailItem, setDetailItem] = useState<MenuItem | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [maxVisible, setMaxVisible] = useState(6);
  const ref = useRef(null);
  const isInView = useInView(ref, { once: true, margin: "-100px" });
  const { toast } = useToast();
  const { addItem } = useCart();
  const { isOpen: isRestaurantOpen, isLoading: hoursLoading, nextOpeningLabel } = useOpeningStatus();
  const canOrder = hoursLoading || isRestaurantOpen;
  const closedReason = nextOpeningLabel
    ? `${nextOpeningLabel}. You can still browse the menu.`
    : "Ordering reopens with our next service.";

  // Shared cache with CategoryShowcase/PopularItems/MenuPage; realtime
  // invalidation (single channel) replaces the old per-component
  // channel + focus/visibility refetch.
  const { data: menuRows, isLoading, isError, refetch, isRefetching } =
    useActiveMenuItems<MenuItem>();
  // Featured = popular dishes first, then the rest in menu order (the old
  // plain slice(0, 12) labelled arbitrary first rows "Signature").
  const menuItems = useMemo(() => {
    const all = applyDishConsistencyList(menuRows ?? []);
    return [...all.filter((i) => i.is_popular), ...all.filter((i) => !i.is_popular)].slice(0, 12);
  }, [menuRows]);

  useEffect(() => {
    const updateMaxVisible = () => {
      const width = window.innerWidth;
      if (width >= 1024) setMaxVisible(8);      // desktop: 4 cols x 2 rows
      else if (width >= 768) setMaxVisible(6);  // tablet: 3 cols x 2 rows
      else setMaxVisible(6);                    // mobile: 2 cols (no 2-row limit)
    };
    updateMaxVisible();
    window.addEventListener('resize', updateMaxVisible);
    return () => window.removeEventListener('resize', updateMaxVisible);
  }, []);

  const filteredItems = menuItems;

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

  const getItemImages = (item: MenuItem): string[] => {
    // Same precedence everywhere: primary image_url first (what cards
    // show), then gallery images, deduped.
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

  return (
    <section id="menu" className="scroll-mt-24 py-16 md:py-24 sm:scroll-mt-28 bg-background" ref={ref}>
      <div className="container">
        {/* Section Header */}
        <motion.div
          initial={{ opacity: 0, y: 30 }}
          animate={isInView ? { opacity: 1, y: 0 } : {}}
          transition={{ duration: 0.6 }}
          className="text-center max-w-2xl mx-auto mb-12"
        >
          <span className="inline-block px-4 py-1.5 rounded-full bg-secondary/20 text-secondary-foreground text-sm font-medium mb-4">
            Featured Items
          </span>
          <h2 className="font-display text-4xl md:text-5xl font-bold text-foreground mb-4">
            Discover Our <span className="text-gold-text">Signature Dishes</span>
          </h2>
          <p className="text-muted-foreground text-lg">
            A taste of our most popular and newly added dishes
          </p>
        </motion.div>


        {/* Loading State */}
        {isLoading && <LoadingStatus label="Loading menu items" />}

        {/* Error State — a failed load is not an empty menu */}
        {!isLoading && isError && (
          <ErrorRetry
            message="We couldn't load our menu right now. Please check your connection and try again."
            onRetry={() => void refetch()}
            isRetrying={isRefetching}
          />
        )}

        {/* Empty State */}
        {!isLoading && !isError && filteredItems.length === 0 && (
          <div className="text-center py-12">
            <p className="text-muted-foreground">No menu items available at the moment.</p>
          </div>
        )}

        {/* Menu Grid */}
        {!isLoading && !isError && filteredItems.length > 0 && (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-6 md:gap-8">
            {filteredItems.slice(0, maxVisible).map((item, index) => (
              <motion.div
                key={item.id}
                initial={{ opacity: 0, y: 30 }}
                animate={isInView ? { opacity: 1, y: 0 } : {}}
                transition={{ delay: 0.1 * index, duration: 0.5 }}
                className="group bg-card rounded-2xl overflow-hidden shadow-elegant border border-border hover:shadow-elegant-lg transition-all duration-300"
              >
                {/* Image - Click to go to product details */}
                <div className="relative aspect-[4/3] overflow-hidden bg-muted">
                  <BlurImage
                    src={resolveImageUrl(item.image_url, getFallbackImage(item.name, item.category))}
                    srcSet={supabaseImageSrcSet(sanitizeImageUrl(item.image_url))}
                    sizes="(min-width: 1024px) 25vw, (min-width: 768px) 33vw, 50vw"
                    fallbackSrc={getFallbackImage(item.name, item.category)}
                    labelFallback
                    alt={item.name}
                    wrapperClassName="absolute inset-0 w-full h-full"
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-primary/60 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                  {/* Sibling click target (not a parent of the eye button) */}
                  <button
                    type="button"
                    onClick={() => handleImageClick(item)}
                    aria-label={`View details of ${item.name}`}
                    className="absolute inset-0 z-[1] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                  />
                  
                  {/* Eye Icon - View Full Image */}
                  <button
                    onClick={(e) => handleViewImage(item, e)}
                    className="absolute top-2 right-2 z-[2] md:top-4 md:right-4 flex h-11 w-11 items-center justify-center rounded-full bg-card/90 backdrop-blur-sm text-foreground hover:bg-secondary hover:text-secondary-foreground transition-all duration-200 opacity-100 md:opacity-0 md:group-hover:opacity-100 focus-visible:opacity-100 shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    title="View full image"
                    aria-label={`View full image of ${item.name}`}
                  >
                    <Eye className="h-5 w-5" aria-hidden="true" />
                  </button>

                  {/* Badges */}
                  <div className="pointer-events-none absolute top-2 left-2 z-[2] md:top-4 md:left-4 flex flex-wrap gap-1 md:gap-2">
                    {item.is_popular && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 md:px-2 md:py-1 rounded-full bg-secondary text-secondary-foreground text-[10px] md:text-xs font-medium">
                        <Star className="h-2.5 w-2.5 md:h-3 md:w-3 fill-current" />
                        Popular
                      </span>
                    )}
                    {item.is_spicy && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 md:px-2 md:py-1 rounded-full bg-red-700 text-white text-[10px] md:text-xs font-medium">
                        <Flame className="h-2.5 w-2.5 md:h-3 md:w-3" />
                        Spicy
                      </span>
                    )}
                    {item.is_veg && (
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 md:px-2 md:py-1 rounded-full bg-green-700 text-white text-[10px] md:text-xs font-medium">
                        <Leaf className="h-2.5 w-2.5 md:h-3 md:w-3" />
                        Veg
                      </span>
                    )}
                  </div>

                  {/* Price Badge */}
                  <div className="pointer-events-none absolute bottom-2 right-2 z-[2] md:bottom-4 md:right-4">
                    <span className="inline-block px-2 py-1 md:px-3 md:py-1.5 rounded-lg bg-card/95 backdrop-blur-sm font-display text-sm md:text-lg font-bold text-gold-text">
                      ৳{item.price}
                    </span>
                  </div>
                </div>

                {/* Content */}
                <div className="min-w-0 p-3 md:p-6">
                  <div className="flex items-start justify-between gap-2 md:gap-4 mb-2">
                    <h3 className="min-w-0 font-display text-sm md:text-xl font-semibold text-foreground group-hover:text-gold-text transition-colors line-clamp-2">
                      <Link to={`/product/${item.id}`} className="break-words focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm">{item.name}</Link>
                    </h3>
                    <span className="hidden md:inline text-xs text-muted-foreground bg-muted px-2 py-1 rounded whitespace-nowrap">
                      {item.category}
                    </span>
                  </div>
                  <p className="text-muted-foreground text-xs md:text-sm leading-relaxed mb-3 md:mb-4 line-clamp-2">
                    {item.description}
                  </p>
                  <Button 
                    onClick={() => handleItemClick(item)} disabled={!canOrder} aria-disabled={!canOrder} title={!canOrder ? closedReason : undefined}
                    size="sm"
                    className="h-auto min-h-11 w-full whitespace-normal py-2 leading-tight bg-primary hover:bg-primary/90 text-primary-foreground text-xs md:text-sm"
                  >
                    <ShoppingBag className="h-3 w-3 md:h-4 md:w-4 mr-1 md:mr-2" />
                    {canOrder ? "Order Now" : "Closed — ordering unavailable"}
                  </Button>
                </div>
              </motion.div>
            ))}
          </div>
        )}

        {/* View Full Menu CTA */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={isInView ? { opacity: 1, y: 0 } : {}}
          transition={{ delay: 0.6, duration: 0.5 }}
          className="text-center mt-12"
        >
          <Button asChild size="lg" variant="outline" className="border-primary text-primary hover:bg-primary hover:text-primary-foreground">
            <Link to="/menu">View Full Menu</Link>
          </Button>
        </motion.div>
      </div>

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
    </section>
  );
};

export default Menu;
