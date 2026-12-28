import { useState, useEffect, useCallback, useRef } from "react";
import { useParams, Link } from "react-router-dom";
import { motion } from "framer-motion";
import { 
  ArrowLeft, 
  Flame, 
  Leaf, 
  Star, 
  Plus, 
  Minus, 
  ShoppingBag, 
  Loader2,
  ChevronLeft,
  ChevronRight,
  User,
  ChefHat,
  AlertTriangle,
  Clock
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { runActiveQuery, withDeletedFilter } from '@/lib/softDelete';
import { useCart } from "@/contexts/CartContext";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import BlurImage from "@/components/ui/blur-image";
import { sanitizeImageUrl } from "@/lib/imageUrl";
import { supabaseImageSrcSet } from "@/lib/publicFrontend";
import { ErrorRetry, LoadingStatus } from "@/components/PublicState";
import Seo from "@/components/Seo";


// Import local dish images as fallbacks
import dishBiryani from "@/assets/dish-biryani.jpg";
import dishButterChicken from "@/assets/dish-butter-chicken.jpg";
import dishFish from "@/assets/dish-fish.jpg";
import dishVegetable from "@/assets/dish-vegetable.jpg";
import dishCoffee from "@/assets/dish-coffee.jpg";
import dishBurger from "@/assets/dish-burger.jpg";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";
import { applyDishConsistency } from "@/lib/dishConsistency";

const getFallbackImage = (name: string, category: string): string => {
  const lowerName = name.toLowerCase();
  const lowerCategory = category.toLowerCase();
  
  if (lowerName.includes('biryani')) return dishBiryani;
  if (lowerName.includes('butter chicken') || lowerName.includes('tikka') || lowerName.includes('paneer')) return dishButterChicken;
  if (lowerName.includes('fish') || lowerName.includes('ilish')) return dishFish;
  if (lowerName.includes('vegetable') || lowerName.includes('veg curry')) return dishVegetable;
  if (lowerName.includes('coffee') || lowerName.includes('cappuccino') || lowerName.includes('lassi')) return dishCoffee;
  if (lowerName.includes('burger')) return dishBurger;
  
  if (lowerCategory.includes('beverage') || lowerCategory.includes('drink')) return dishCoffee;
  if (lowerCategory.includes('main') || lowerCategory.includes('curry')) return dishButterChicken;
  if (lowerCategory.includes('biryani')) return dishBiryani;
  
  return dishButterChicken;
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

interface Review {
  id: string;
  menu_item_id: string;
  user_name: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

const ProductDetails = () => {
  const { id } = useParams<{ id: string }>();
  const [item, setItem] = useState<MenuItem | null>(null);
  const { isOpen: isRestaurantOpen, isLoading: hoursLoading } = useOpeningStatus();
  const canOrder = hoursLoading || isRestaurantOpen;
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewsError, setReviewsError] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const requestSeq = useRef(0);
  const [quantity, setQuantity] = useState(1);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [reviewName, setReviewName] = useState("");
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [isSubmittingReview, setIsSubmittingReview] = useState(false);
  const { toast } = useToast();
  const { addItem } = useCart();

  const fetchReviews = useCallback(async (seq: number) => {
    const { data, error } = await runActiveQuery((apply) => {
      const q = supabase
        .from('reviews')
        .select('id,menu_item_id,user_name,rating,comment,created_at')
        .eq('menu_item_id', id ?? '')
        .eq('is_approved', true)
        .order('created_at', { ascending: false })
        .limit(50);
      return apply ? withDeletedFilter(q, 'active') : q;
    });
    if (seq !== requestSeq.current) return;
    if (error) {
      console.error('Error fetching reviews:', error);
      setReviewsError(true);
    } else {
      setReviewsError(false);
      setReviews(data || []);
    }
  }, [id]);

  const fetchProduct = useCallback(async () => {
    const seq = ++requestSeq.current;
    setIsLoading(true);
    setLoadError(false);
    setItem(null);
    setReviews([]);
    setQuantity(1);
    setActiveImageIndex(0);
    // Only active dishes are public: a deactivated dish must not render
    // with InStock schema / enabled Add (checkout would silently drop it).
    const { data, error } = await supabase
      .from('menu_items')
      .select('*')
      .eq('id', id ?? '')
      .eq('is_active', true)
      .maybeSingle();
    if (seq !== requestSeq.current) return;
    if (error) {
      console.error('Error fetching product:', error);
      setLoadError(true);
    } else {
      setItem(data ? applyDishConsistency(data) : null);
      if (data) void fetchReviews(seq);
    }
    setIsLoading(false);
  }, [id, fetchReviews]);

  useEffect(() => {
    if (id) void fetchProduct();
    else setIsLoading(false);
  }, [id, fetchProduct]);

  const getImages = (): string[] => {
    if (!item) return [];
    
    const candidates = [item.image_url, ...(item.images ?? [])]
      .map((img) => sanitizeImageUrl(img))
      .filter((img): img is string => Boolean(img));
    const unique = [...new Set(candidates)];
    return unique.length > 0 ? unique : [getFallbackImage(item.name, item.category)];
  };

  const handleAddToCart = () => {
    if (item) {
      if (!canOrder) return;
      if (!addItem({
        id: item.id,
        name: item.name,
        price: item.price,
        image_url: item.image_url || undefined
      }, quantity)) {
        toast({ title: "Your cart is full", description: "Remove an item before adding more.", variant: "destructive" });
        return;
      }
      toast({
        title: "Added to Cart! 🎉",
        description: `${quantity}x ${item.name} - ৳${item.price * quantity}`,
      });
    }
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();

    const trimmedName = reviewName.trim();
    const trimmedComment = reviewComment.trim();

    if (trimmedName.length < 2 || trimmedName.length > 100) {
      toast({ title: "Invalid name", description: "Name must be 2-100 characters", variant: "destructive" });
      return;
    }
    if (trimmedComment.length > 1000) {
      toast({ title: "Comment too long", description: "Please keep comments under 1000 characters", variant: "destructive" });
      return;
    }
    if (reviewRating < 1 || reviewRating > 5) {
      toast({ title: "Invalid rating", description: "Rating must be between 1 and 5", variant: "destructive" });
      return;
    }

    setIsSubmittingReview(true);
    const { error } = await supabase
      .from('reviews')
      .insert([{
        menu_item_id: id ?? '',
        user_name: trimmedName,
        rating: reviewRating,
        comment: trimmedComment || null
      }]);

    if (error) {
      toast({ title: "Error", description: "Failed to submit review", variant: "destructive" });
    } else {
      toast({ title: "Thank you!", description: "Your review is pending approval and will appear after admin review." });
      setReviewName("");
      setReviewRating(5);
      setReviewComment("");
      void fetchReviews(requestSeq.current);
    }
    setIsSubmittingReview(false);
  };

  const averageRating = reviews.length > 0 
    ? (reviews.reduce((sum, r) => sum + r.rating, 0) / reviews.length).toFixed(1)
    : null;

  const images = getImages();
  const safeImageIndex = images.length > 0 ? Math.min(activeImageIndex, images.length - 1) : 0;

  const nextImage = () => {
    setActiveImageIndex((prev) => (prev + 1) % images.length);
  };

  const prevImage = () => {
    setActiveImageIndex((prev) => (prev - 1 + images.length) % images.length);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-background">
        <Header />
        <main className="container pt-24">
          <LoadingStatus label="Loading dish" />
        </main>
        <Footer />
      </div>
    );
  }

  if (!item) {
    return (
      <div className="min-h-screen bg-background">
        <Seo
          title={loadError ? "Dish unavailable — Belly Full" : "Dish not found — Belly Full"}
          description="This dish is not available on the Belly Full menu right now."
          path={id ? `/product/${id}` : "/menu"}
          noindex
        />
        <Header />
        <main className="container pt-24 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-16">
          {loadError ? (
            <ErrorRetry
              message="We couldn't load this dish right now. Please check your connection and try again."
              onRetry={() => void fetchProduct()}
            />
          ) : (
            <div className="text-center py-12">
              <h1 className="text-2xl font-bold mb-4">Dish Not Found</h1>
              <p className="text-muted-foreground mb-6">
                This dish may have been removed from our menu.
              </p>
              <Button asChild>
                <Link to="/menu">Back to Menu</Link>
              </Button>
            </div>
          )}
        </main>
        <Footer />
      </div>
    );
  }

  const productSchema = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: item.name,
    description: item.description ?? undefined,
    category: item.category,
    image: images,
    url: `https://bellyfull.lovable.app/product/${item.id}`,
    offers: {
      "@type": "Offer",
      price: item.price,
      priceCurrency: "BDT",
      availability: item.is_active
        ? "https://schema.org/InStock"
        : "https://schema.org/OutOfStock",
    },
    ...(averageRating
      ? { aggregateRating: { "@type": "AggregateRating", ratingValue: averageRating, reviewCount: reviews.length } }
      : {}),
  };

  return (
    <div className="min-h-screen bg-background">
      {(() => {
        const baseDesc = (item.description && item.description.trim().length >= 50)
          ? item.description.trim()
          : `Order ${item.name} from Belly Full restaurant in Kishoreganj — authentic ${item.category} prepared fresh with quality ingredients. Dine in, takeaway or delivery available.`;
        const metaDesc = baseDesc.slice(0, 155);
        return (
          <Seo
            title={`${item.name} — Belly Full`}
            description={metaDesc}
            path={`/product/${item.id}`}
            image={images[0]}
            type="product"
          >
            <script type="application/ld+json">{JSON.stringify(productSchema)}</script>
          </Seo>
        );
      })()}
      <Header />
      
      
      <main className="pt-24 pb-16">
        <div className="container max-w-6xl">
          {/* Back Link */}
          <Link to="/menu" className="inline-flex items-center gap-2 text-muted-foreground hover:text-foreground mb-8 transition-colors">
            <ArrowLeft className="h-4 w-4" />
            Back to Menu
          </Link>

          <div className="grid min-w-0 lg:grid-cols-2 gap-8 lg:gap-12">
            {/* Image Gallery */}
            <motion.div
              initial={{ opacity: 0, x: -30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6 }}
            >
              <div className="relative aspect-square rounded-2xl overflow-hidden bg-muted">
                <BlurImage
                  src={images[safeImageIndex]}
                  srcSet={supabaseImageSrcSet(images[safeImageIndex], [480, 720, 960, 1280])}
                  sizes="(min-width: 1024px) 50vw, 100vw"
                  loading="eager"
                  fallbackSrc={getFallbackImage(item.name, item.category)}
                  labelFallback
                  alt={item.name}
                  wrapperClassName="absolute inset-0 w-full h-full"
                  className="w-full h-full object-cover"
                />
                
                {images.length > 1 && (
                  <>
                    <button
                      onClick={prevImage}
                      aria-label="Previous image"
                      className="absolute left-4 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 backdrop-blur-sm text-foreground hover:bg-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronLeft className="h-5 w-5" />
                    </button>
                    <button
                      onClick={nextImage}
                      aria-label="Next image"
                      className="absolute right-4 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 backdrop-blur-sm text-foreground hover:bg-card transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <ChevronRight className="h-5 w-5" />
                    </button>
                  </>
                )}

                {/* Badges */}
                <div className="absolute top-4 left-4 flex gap-2">
                  {item.is_popular && (
                    <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-secondary text-secondary-foreground text-sm font-medium">
                      <Star className="h-4 w-4 fill-current" />
                      Popular
                    </span>
                  )}
                  {item.is_spicy && (
                    <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-red-700 text-white text-sm font-medium">
                      <Flame className="h-4 w-4" />
                      Spicy
                    </span>
                  )}
                  {item.is_veg && (
                    <span className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-green-700 text-white text-sm font-medium">
                      <Leaf className="h-4 w-4" />
                      Veg
                    </span>
                  )}
                </div>
              </div>

              {/* Thumbnails */}
              {images.length > 1 && (
                <div className="flex gap-3 mt-4 overflow-x-auto pb-2">
                  {images.map((img, index) => (
                    <button
                      key={index}
                      type="button"
                      aria-label={`View image ${index + 1} of ${item.name}`}
                      aria-current={index === safeImageIndex}
                      onClick={() => setActiveImageIndex(index)}
                      className={`flex-shrink-0 w-20 h-20 rounded-lg overflow-hidden border-2 transition-all ${
                        index === safeImageIndex 
                          ? 'border-primary ring-2 ring-primary/20' 
                          : 'border-transparent hover:border-muted-foreground/30'
                      }`}
                    >
                      <BlurImage src={img} alt="" wrapperClassName="block w-full h-full" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </motion.div>

            {/* Product Info */}
            <motion.div
              initial={{ opacity: 0, x: 30 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.6, delay: 0.1 }}
              className="space-y-6"
            >
              <div>
                <span className="inline-block px-3 py-1 rounded-full bg-muted text-muted-foreground text-sm mb-3">
                  {item.category}
                </span>
                <h1 className="break-words font-display text-3xl font-bold text-foreground mb-2 sm:text-4xl">
                  {item.name}
                </h1>
                {averageRating && (
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <div className="flex items-center gap-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <Star 
                          key={star} 
                          className={`h-4 w-4 ${
                            star <= Math.round(Number(averageRating)) 
                              ? 'text-amber-600 fill-amber-600' 
                              : 'text-muted-foreground/30'
                          }`} 
                        />
                      ))}
                    </div>
                    <span>{averageRating}</span>
                    <span>({reviews.length} reviews)</span>
                  </div>
                )}
              </div>

              <p className="text-muted-foreground text-lg leading-relaxed">
                {item.description || "A delicious dish prepared with the finest ingredients."}
              </p>

              {item.prep_time_minutes != null && (
                <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                  <Clock className="h-4 w-4" aria-hidden="true" />
                  Prepared in about {item.prep_time_minutes} minutes
                </p>
              )}

              {item.ingredients && item.ingredients.length > 0 && (
                <div>
                  <h2 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                    <ChefHat className="h-4 w-4 text-gold-text" aria-hidden="true" /> Ingredients
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {item.ingredients.map((ing) => (
                      <span key={ing} className="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                        {ing}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {item.allergens && item.allergens.length > 0 && (
                <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                  <h2 className="mb-1.5 flex items-center gap-1.5 text-sm font-semibold text-destructive">
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" /> Allergen Information
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    Contains: {item.allergens.join(", ")}
                  </p>
                </div>
              )}

              <div className="text-4xl font-display font-bold text-gold-text">
                ৳{item.price}
              </div>

              {/* Quantity & Add to Cart */}
              <div className="flex items-center gap-6">
                <div className="flex items-center gap-4">
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-11 w-11"
                    onClick={() => setQuantity(Math.max(1, quantity - 1))}
                    disabled={quantity <= 1}
                    aria-label="Decrease quantity"
                  >
                    <Minus className="h-4 w-4" />
                  </Button>
                  <span className="font-semibold text-2xl w-12 text-center" aria-live="polite" aria-label={`Quantity ${quantity}`}>{quantity}</span>
                  <Button
                    size="icon"
                    variant="outline"
                    className="h-11 w-11"
                    onClick={() => setQuantity(Math.min(20, quantity + 1))}
                    disabled={quantity >= 20}
                    aria-label="Increase quantity"
                  >
                    <Plus className="h-4 w-4" />
                  </Button>
                </div>
                <Button 
                  size="lg" 
                  onClick={handleAddToCart} disabled={!canOrder}
                  className="flex-1 bg-primary text-primary-foreground"
                >
                  <ShoppingBag className="h-5 w-5 mr-2" />
                  {canOrder ? `Add to Order - ৳${item.price * quantity}` : "Closed — ordering unavailable"}
                </Button>
              </div>
              {quantity >= 20 && (
                <p className="text-sm text-muted-foreground" role="status">
                  Maximum 20 per item. For larger orders, please call us.
                </p>
              )}
            </motion.div>
          </div>

          {/* Reviews Section */}
          <motion.div
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.6, delay: 0.2 }}
            className="mt-16"
          >
            <h2 className="font-display text-2xl font-bold text-foreground mb-8">
              {reviewsError
                ? "Customer Reviews"
                : reviews.length > 0
                  ? `Customer Reviews (${reviews.length})`
                  : "Be the first to review this dish"}
            </h2>

            <div className="grid lg:grid-cols-2 gap-8">
              {/* Review Form */}
              <div className="bg-card rounded-2xl border p-6">
                <h3 className="font-semibold text-lg mb-4">Write a Review</h3>
                <form onSubmit={handleSubmitReview} className="space-y-4">
                  <div>
                    <label htmlFor="review-name" className="text-sm text-muted-foreground block mb-2">Your Name</label>
                    <Input
                      id="review-name"
                      autoComplete="name"
                      maxLength={100}
                      value={reviewName}
                      onChange={(e) => setReviewName(e.target.value)}
                      placeholder="Enter your name"
                      required
                    />
                  </div>
                  <div>
                    <span id="review-rating-label" className="text-sm text-muted-foreground block mb-2">Rating</span>
                    <div className="flex gap-1" role="group" aria-labelledby="review-rating-label">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <button
                          key={star}
                          type="button"
                          onClick={() => setReviewRating(star)}
                          aria-label={`Rate ${star} ${star === 1 ? 'star' : 'stars'}`}
                          aria-pressed={star <= reviewRating}
                          className="flex h-11 w-11 items-center justify-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Star 
                            className={`h-6 w-6 transition-colors ${
                              star <= reviewRating 
                                ? 'text-amber-600 fill-amber-600' 
                                : 'text-muted-foreground/30'
                            }`} 
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                  <div>
                    <label htmlFor="review-comment" className="text-sm text-muted-foreground block mb-2">Comment (optional)</label>
                    <Textarea
                      id="review-comment"
                      maxLength={1000}
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      placeholder="Share your experience..."
                      rows={3}
                    />
                  </div>
                  <Button type="submit" disabled={isSubmittingReview} className="w-full">
                    {isSubmittingReview ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Submitting...
                      </>
                    ) : (
                      'Submit Review'
                    )}
                  </Button>
                </form>
              </div>

              {/* Reviews List */}
              <div className="space-y-4">
                {reviewsError ? (
                  <div className="bg-card rounded-2xl border p-6 text-center">
                    <p className="text-muted-foreground">We couldn't load reviews right now.</p>
                    <Button
                      type="button"
                      variant="outline"
                      className="mt-4 min-h-11"
                      onClick={() => void fetchReviews(requestSeq.current)}
                    >
                      Try again
                    </Button>
                  </div>
                ) : reviews.length === 0 ? (
                  <div className="bg-card rounded-2xl border p-6 text-center text-muted-foreground">
                    No reviews yet. Be the first to review!
                  </div>
                ) : (
                  reviews.map((review) => (
                    <div key={review.id} className="bg-card rounded-2xl border p-6">
                      <div className="flex items-start gap-4">
                        <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center">
                          <User className="h-5 w-5 text-muted-foreground" />
                        </div>
                        <div className="flex-1">
                          <div className="flex items-center justify-between mb-1">
                            <span className="font-semibold">{review.user_name}</span>
                            <div className="flex items-center gap-1">
                              {[1, 2, 3, 4, 5].map((star) => (
                                <Star 
                                  key={star} 
                                  className={`h-3 w-3 ${
                                    star <= review.rating 
                                      ? 'text-amber-600 fill-amber-600' 
                                      : 'text-muted-foreground/30'
                                  }`} 
                                />
                              ))}
                            </div>
                          </div>
                          {review.comment && (
                            <p className="text-muted-foreground text-sm">{review.comment}</p>
                          )}
                          <span className="text-xs text-muted-foreground/60 mt-2 block">
                            {new Date(review.created_at).toLocaleDateString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </motion.div>
        </div>
      </main>

      <Footer />
    </div>
  );
};

export default ProductDetails;
