import { useState } from "react";
import { sanitizeImageUrl } from "@/lib/imageUrl";
import { supabaseImageSrcSet } from "@/lib/publicFrontend";
import { formatPrice } from "@/lib/checkout";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { ShoppingCart, Plus, Minus, X } from "lucide-react";
import { useCart } from "@/contexts/CartContext";
import { useNavigate, useLocation } from "react-router-dom";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";

const CartSheet = () => {
  const { items, totalItems, totalAmount, updateQuantity, removeItem } = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const { isOpen: isRestaurantOpen, isLoading: hoursLoading, nextOpeningLabel } = useOpeningStatus();
  const canOrder = hoursLoading || isRestaurantOpen;
  const [open, setOpen] = useState(false);

  // Hide the floating cart on the checkout page — the order is already in review there.
  if (location.pathname === "/checkout" || location.pathname.startsWith("/69")) return null;

  const handleCheckout = () => {
    if (!canOrder || items.length === 0) return;
    setOpen(false);
    navigate("/checkout");
  };

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <Button size="lg" className="shadow-lg rounded-full px-6 gap-3"
            aria-label={`Open cart, ${totalItems} items, total ${formatPrice(totalAmount)}`}>
            <ShoppingCart className="w-5 h-5" aria-hidden="true" />
            <span>{totalItems === 0 ? "Cart" : `${totalItems} items`}</span>
            {totalItems > 0 && <span className="font-bold">{formatPrice(totalAmount)}</span>}
          </Button>
        </SheetTrigger>
        <SheetContent side="bottom" className="h-auto max-h-[70vh] rounded-t-3xl">
          <SheetHeader>
            <SheetTitle className="flex items-center gap-2">
              <ShoppingCart className="w-5 h-5" aria-hidden="true" />
              Your Cart ({totalItems} items)
            </SheetTitle>
          </SheetHeader>

          <div className="flex flex-col pt-4">
            {items.length === 0 ? (
              <div className="text-center py-8 space-y-4">
                <p className="text-muted-foreground">Your cart is empty.</p>
                <Button onClick={() => { setOpen(false); navigate("/menu"); }}>
                  Browse the Menu
                </Button>
              </div>
            ) : (
              <>
                <div className="overflow-y-auto space-y-3 pb-4 max-h-[40vh]">
                  {items.map((item) => (
                    <div key={item.id} className="flex gap-3 bg-muted/50 rounded-xl p-3 items-center">
                      {sanitizeImageUrl(item.image_url) && (
                        <img
                          src={sanitizeImageUrl(item.image_url) ?? undefined}
                          srcSet={supabaseImageSrcSet(sanitizeImageUrl(item.image_url), [96, 192])}
                          sizes="48px"
                          width={48}
                          height={48}
                          alt={item.name}
                          className="w-12 h-12 object-cover rounded-lg"
                          loading="lazy"
                          decoding="async"
                          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                        />
                      )}
                      <div className="flex-1 min-w-0">
                        <h4 className="font-medium truncate">{item.name}</h4>
                        <p className="text-sm text-muted-foreground">{formatPrice(item.price)} each</p>
                        <div className="flex items-center gap-1 mt-1">
                          <Button type="button" variant="outline" size="icon" className="h-11 w-11"
                            onClick={() => updateQuantity(item.id, item.quantity - 1)}
                            disabled={item.quantity <= 1}
                            aria-label={item.quantity <= 1
                              ? `Quantity of ${item.name} is 1 — use remove to take it out`
                              : `Decrease quantity of ${item.name}`}>
                            <Minus className="w-3 h-3" />
                          </Button>
                          <span className="w-8 text-center font-medium" role="status"
                            aria-label={`Quantity ${item.quantity}`}>{item.quantity}</span>
                          <Button type="button" variant="outline" size="icon" className="h-11 w-11"
                            onClick={() => updateQuantity(item.id, Math.min(20, item.quantity + 1))}
                            disabled={item.quantity >= 20}
                            aria-label={`Increase quantity of ${item.name}`}>
                            <Plus className="w-3 h-3" />
                          </Button>
                          <Button type="button" variant="ghost" size="icon" className="h-11 w-11 text-destructive"
                            onClick={() => removeItem(item.id)}
                            aria-label={`Remove ${item.name} from cart`}>
                            <X className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="font-semibold text-primary">{formatPrice(item.price * item.quantity)}</p>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="border-t pt-4 space-y-4">
                  <div className="flex justify-between text-lg font-bold">
                    <span>Total</span>
                    <span className="text-primary">{formatPrice(totalAmount)}</span>
                  </div>
                  {!canOrder && (
                    <p className="text-sm text-center text-destructive bg-destructive/10 rounded-lg px-3 py-2">
                      We're closed right now. {nextOpeningLabel || "Ordering reopens with our next service."} Your cart is saved.
                    </p>
                  )}
                  <Button
                    className="w-full"
                    size="lg"
                    onClick={handleCheckout}
                    disabled={!canOrder || items.length === 0}
                  >
                    {canOrder ? "Proceed to Checkout" : "Ordering closed"}
                  </Button>
                </div>
              </>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
};

export default CartSheet;
