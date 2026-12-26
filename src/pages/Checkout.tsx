import { useState, useEffect } from "react";
import { sanitizeImageUrl } from "@/lib/imageUrl";
import { WHATSAPP_NUMBER } from "@/lib/siteConfig";
import { isCashAvailable, cashShortLabel, cashHint, paymentLabel as paymentLabelFor } from "@/lib/paymentLabel";
import { motion } from "framer-motion";
import { ArrowLeft, CreditCard, CheckCircle, Copy, Plus, Minus, X, MapPin, Truck, Store, ShoppingBag } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useCart } from "@/contexts/CartContext";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";
import { supabase } from "@/integrations/supabase/client";
import { z } from "zod";
import { BkashLogo, NagadLogo, CashOnDeliveryIcon, WhatsAppLogo } from "@/components/PaymentLogos";
import { Helmet } from "react-helmet-async";
import Header from "@/components/Header";
import Footer from "@/components/Footer";

const checkoutSchema = z.object({
  fullName: z.string().trim().min(2, "Name must be at least 2 characters").max(100),
  phone: z.string().trim().min(11, "Enter a valid phone number").max(14),
  email: z.string().trim().max(254).email("Invalid email").optional().or(z.literal("")),
  transactionId: z.string().trim().max(100).optional(),
  senderPhone: z.string().trim().max(20).optional(),
  deliveryAddress: z.string().trim().max(500, "Address is too long").optional(),
});

interface DeliverySettings {
  enabled: boolean;
  delivery_charge: number;
  min_order_amount: number;
  delivery_areas: string[];
}

interface PlacedOrder {
  orderId?: string;
  items: { id: string; name: string; price: number; quantity: number }[];
  subtotal: number;
  deliveryCharge: number;
  total: number;
  deliveryType: 'pickup' | 'delivery';
  address: string;
  area: string;
  customerName: string;
  phone: string;
  paymentMethod: 'bkash' | 'nagad' | 'cod' | 'whatsapp';
}

const defaultDeliverySettings: DeliverySettings = {
  enabled: true,
  delivery_charge: 50,
  min_order_amount: 200,
  delivery_areas: ["Kishoreganj Sadar"]
};

const Checkout = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { items, totalAmount, clearCart, updateQuantity, removeItem, syncItems } = useCart();
  const { isOpen: isRestaurantOpen, isLoading: hoursLoading, nextOpeningLabel } = useOpeningStatus();
  const canOrder = hoursLoading || isRestaurantOpen;
  const closedNotice = nextOpeningLabel || "Ordering reopens with our next service.";
  const [step, setStep] = useState<'details' | 'payment' | 'success'>('details');
  const [paymentMethod, setPaymentMethod] = useState<'bkash' | 'nagad' | 'cod' | 'whatsapp' | null>(null);
  const [deliveryType, setDeliveryType] = useState<'pickup' | 'delivery'>('pickup');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [paymentSettings, setPaymentSettings] = useState({
    bkash_number: "",
    nagad_number: "",
    cod_enabled: false
  });
  const [paymentInfoLoaded, setPaymentInfoLoaded] = useState(false);
  const [deliverySettings, setDeliverySettings] = useState<DeliverySettings>(defaultDeliverySettings);
  const [isEditing, setIsEditing] = useState(false);
  const [orderSummary, setOrderSummary] = useState<PlacedOrder | null>(null);
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null);
  
  const [formData, setFormData] = useState({
    fullName: "",
    phone: "",
    email: "",
    transactionId: "",
    senderPhone: "",
    deliveryAddress: "",
    deliveryArea: "Kishoreganj Sadar",
  });

  const deliveryCharge = deliveryType === 'delivery' ? deliverySettings.delivery_charge : 0;
  const finalTotal = totalAmount + deliveryCharge;

  useEffect(() => {
    const fetchSettings = async () => {
      const { data: paymentData, error: paymentErr } = await supabase.functions.invoke('get-payment-info');
      if (!paymentErr && paymentData) {
        setPaymentSettings(prev => ({ ...prev, ...(paymentData as object) }));
        setPaymentInfoLoaded(true);
      }

      const { data: deliveryData } = await supabase
        .from('site_settings')
        .select('value')
        .eq('key', 'delivery_settings')
        .maybeSingle();
      
      if (deliveryData?.value) {
        setDeliverySettings(prev => ({ ...prev, ...deliveryData.value as object }));
      }
    };
    fetchSettings();
  }, []);

  // Refresh cart name/price from the server once per cart composition so a
  // stale localStorage price can never make the displayed total differ
  // from what create_order charges. Unavailable items are removed.
  const cartSignature = items.map(i => `${i.id}:${i.quantity}`).join('|');
  useEffect(() => {
    if (items.length === 0 || step === 'success') return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('menu_items')
        .select('id,name,price,image_url,is_active')
        .in('id', items.map(i => i.id));
      if (cancelled || error || !data) return;
      const byId = new Map(data.map(m => [m.id, m]));
      let changed = false;
      const next = items.flatMap(i => {
        const fresh = byId.get(i.id);
        if (!fresh || fresh.is_active !== true) { changed = true; return []; }
        if (Number(fresh.price) !== i.price || fresh.name !== i.name) changed = true;
        return [{ ...i, name: fresh.name, price: Number(fresh.price), image_url: fresh.image_url ?? i.image_url }];
      });
      if (changed) {
        syncItems(next);
        toast({
          title: "Cart updated",
          description: "Some prices or items changed since you added them. Please review your order.",
        });
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartSignature]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }));
  };

  const copyNumber = () => {
    const number = paymentMethod === 'bkash' ? paymentSettings.bkash_number : paymentSettings.nagad_number;
    navigator.clipboard.writeText(number);
    toast({ title: "Copied!", description: "Payment number copied to clipboard" });
  };

  
  const buildMessageFromOrder = (order: PlacedOrder) => {
    const orderLines = order.items.map((item, index) => {
      return `${index + 1}. ${item.name} × ${item.quantity} — ৳${(item.price * item.quantity).toFixed(0)}`;
    }).join("\n");

    const orderType = order.deliveryType === 'delivery' ? 'Home Delivery' : 'Pickup';
    const addressBlock = order.deliveryType === 'delivery' && order.address
      ? `\nDelivery Address:\n${order.address} (${order.area})`
      : "";

    return `Hello Belly Full! I'd like to place an order.\n\n` +
      (order.orderId ? `*Order ID:* ${order.orderId}\n` : "") +
      `*Customer:* ${order.customerName}\n` +
      `*Phone:* ${order.phone}\n` +
      `*Order Type:* ${orderType}${addressBlock}\n\n` +
      `*Order Items:*\n${orderLines}\n\n` +
      `*Subtotal:* ৳${order.subtotal.toFixed(0)}\n` +
      `${order.deliveryType === 'delivery' ? `*Delivery Charge:* ৳${order.deliveryCharge.toFixed(0)}\n` : ""}` +
      `*Total:* ৳${order.total.toFixed(0)}\n\n` +
      `Please confirm my order. Thank you!`;
  };

  const makeOrderSnapshot = (orderId?: string, serverTotal?: number): PlacedOrder => ({
    orderId,
    items: items.map(i => ({ id: i.id, name: i.name, price: i.price, quantity: i.quantity })),
    subtotal: totalAmount,
    deliveryCharge,
    total: serverTotal ?? finalTotal,
    deliveryType,
    address: formData.deliveryAddress,
    area: formData.deliveryArea,
    customerName: formData.fullName,
    phone: formData.phone,
    paymentMethod: paymentMethod!,
  });

  const paymentLabel = (m: PlacedOrder['paymentMethod'], dt: PlacedOrder['deliveryType'] = deliveryType) =>
    paymentLabelFor(m, dt);

  const getNextSteps = (order: PlacedOrder): string[] => {
    if (order.paymentMethod === 'whatsapp') {
      return [
        "Your order details are ready in WhatsApp — just press Send so we receive them.",
        "We'll reply on WhatsApp to confirm your order and prep time.",
        order.deliveryType === 'delivery'
          ? "Once confirmed, we'll deliver to your address."
          : "Once confirmed, pick it up at Belly Full, Kishoreganj.",
      ];
    }
    if (order.paymentMethod === 'cod') {
      return [
        `We'll call you at ${order.phone} to confirm your order.`,
        `Keep ৳${order.total.toFixed(0)} in cash ready.`,
        order.deliveryType === 'delivery'
          ? "Pay the delivery person when your food arrives. Enjoy!"
          : "Pay cash at the restaurant when you pick up. Enjoy!",
      ];
    }
    return [
      "We're verifying your transaction ID with our team.",
      "You'll receive a confirmation call once your payment is approved.",
      "Your food goes into preparation right after verification.",
    ];
  };

  const nextSteps = orderSummary ? getNextSteps(orderSummary) : [];

  const sendOrderViaWhatsApp = async () => {
    try {
      if (!canOrder) {
        toast({
          title: "We're closed right now",
          description: closedNotice,
          variant: "destructive",
        });
        return;
      }

      const validation = checkoutSchema.safeParse(formData);
      if (!validation.success) {
        toast({
          title: "Validation Error",
          description: validation.error.issues[0].message,
          variant: "destructive"
        });
        return;
      }

      if (!validateDelivery()) return;

      setIsSubmitting(true);

      // Save order in the dashboard as WhatsApp so staff can track it
      const { data: waData, error } = await supabase.rpc('create_order', {
        _user_name: formData.fullName,
        _user_phone: formData.phone,
        _user_email: formData.email || '',
        _payment_method: 'whatsapp',
        _transaction_id: '',
        _sender_phone: '',
        _delivery_type: deliveryType,
        _delivery_address: deliveryType === 'delivery' ? formData.deliveryAddress : '',
        _delivery_area: deliveryType === 'delivery' ? formData.deliveryArea : '',
        _cart_items: items.map(i => ({ id: i.id, quantity: i.quantity })),
      });

      if (error) {
        const msg = (error.message || '').toLowerCase();
        let description = "Failed to place order. Please try again or contact us.";
        if (msg.includes('item_unavailable')) {
          description = "One of the items in your cart is no longer available.";
        } else if (msg.includes('below_min_order')) {
          description = `Minimum order for delivery is ৳${deliverySettings.min_order_amount}.`;
        } else if (msg.includes('address_required')) {
          description = "Please enter your delivery address.";
        } else if (msg.includes('restaurant_closed')) {
          description = "We're closed right now. Please order during opening hours.";
        } else if (msg.includes('cod_disabled')) {
          description = "Cash payment is currently unavailable. Please choose another payment method.";
        } else if (msg.includes('rate_limited')) {
          description = "Too many orders from this phone number. Please wait a while and try again.";
        }
        toast({ title: "Error", description, variant: "destructive" });
        setIsSubmitting(false);
        return;
      }

      const waResult = waData as { order_id?: string; total_amount?: number } | null;
      const snapshot = makeOrderSnapshot(waResult?.order_id, waResult?.total_amount);
      const message = buildMessageFromOrder(snapshot);
      const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(message)}`;
      setWhatsappUrl(url);
      window.open(url, "_blank");

      setOrderSummary(snapshot);
      setStep('success');
      clearCart();
    } catch (error: any) {
      console.error("WhatsApp order error:", error);
      toast({
        title: "Error",
        description: "Failed to send order. Please try again or contact us.",
        variant: "destructive"
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  const validateDelivery = () => {
    if (deliveryType === 'delivery') {
      if (totalAmount < deliverySettings.min_order_amount) {
        toast({
          title: "Minimum order not met",
          description: `Minimum order for delivery is ৳${deliverySettings.min_order_amount}`,
          variant: "destructive"
        });
        return false;
      }
      if (!formData.deliveryAddress.trim()) {
        toast({
          title: "Address required",
          description: "Please enter your delivery address",
          variant: "destructive"
        });
        return false;
      }
    }
    return true;
  };

  const handleSubmitOrder = async () => {
    try {
      if (!canOrder) {
        toast({
          title: "We're closed right now",
          description: closedNotice,
          variant: "destructive",
        });
        return;
      }

      const validation = checkoutSchema.safeParse(formData);
      if (!validation.success) {
        toast({
          title: "Validation Error",
          description: validation.error.issues[0].message,
          variant: "destructive"
        });
        return;
      }

      if (!validateDelivery()) return;

      // For bKash/Nagad, transaction ID is required
      if ((paymentMethod === 'bkash' || paymentMethod === 'nagad') && !formData.transactionId) {
        toast({
          title: "Transaction ID Required",
          description: "Please enter your transaction ID",
          variant: "destructive"
        });
        return;
      }

      setIsSubmitting(true);

      // Server computes the authoritative total from menu_items prices
      // and enforces a unique transaction_id at the DB level.
      const { data: orderData, error } = await supabase.rpc('create_order', {
        _user_name: formData.fullName,
        _user_phone: formData.phone,
        _user_email: formData.email || '',
        _payment_method: paymentMethod!,
        _transaction_id: paymentMethod === 'cod' ? '' : formData.transactionId.trim().toUpperCase(),
        _sender_phone: formData.senderPhone || '',
        _delivery_type: deliveryType,
        _delivery_address: deliveryType === 'delivery' ? formData.deliveryAddress : '',
        _delivery_area: deliveryType === 'delivery' ? formData.deliveryArea : '',
        _cart_items: items.map(i => ({ id: i.id, quantity: i.quantity })),
      });

      if (error) {
        const msg = (error.message || '').toLowerCase();
        let description = "Failed to place order. Please try again or contact us.";
        if (msg.includes('duplicate_transaction') || msg.includes('orders_transaction_id_unique')) {
          description = "This transaction ID has already been used.";
        } else if (msg.includes('item_unavailable')) {
          description = "One of the items in your cart is no longer available.";
        } else if (msg.includes('below_min_order')) {
          description = `Minimum order for delivery is ৳${deliverySettings.min_order_amount}.`;
        } else if (msg.includes('address_required')) {
          description = "Please enter your delivery address.";
        } else if (msg.includes('restaurant_closed')) {
          description = "We're closed right now. Please order during opening hours.";
        } else if (msg.includes('cod_disabled')) {
          description = "Cash payment is currently unavailable. Please choose another payment method.";
        } else if (msg.includes('rate_limited')) {
          description = "Too many orders from this phone number. Please wait a while and try again.";
        } else if (msg.includes('transaction_id_required')) {
          description = "Please enter your transaction ID.";
        } else if (msg.includes('invalid_transaction_id')) {
          description = "That transaction ID does not look valid. Please check and try again.";
        } else if (msg.includes('invalid_email')) {
          description = "Please enter a valid email address.";
        } else if (msg.includes('invalid_quantity') || msg.includes('cart_too_large')) {
          description = "Your cart is too large. Maximum 20 of one item per order.";
        }
        toast({ title: "Error", description, variant: "destructive" });
        setIsSubmitting(false);
        return;
      }

      const result = orderData as { order_id?: string; total_amount?: number } | null;
      setOrderSummary(makeOrderSnapshot(result?.order_id, result?.total_amount));
      setStep('success');
      clearCart();
    } catch (error: any) {
      console.error("Order submission error:", error);
      toast({
        title: "Error",
        description: "Failed to place order. Please try again or contact us.",
        variant: "destructive"
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (items.length === 0 && step !== 'success') {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <Helmet>
          <title>Your Cart — Belly Full</title>
          <meta name="robots" content="noindex" />
        </Helmet>
        <Header />
        <main className="flex flex-1 items-center justify-center px-4 pb-16 pt-28">
          <div className="text-center">
            <ShoppingBag className="mx-auto mb-4 h-12 w-12 text-muted-foreground" aria-hidden="true" />
            <h1 className="font-display text-2xl font-bold mb-2">Your cart is empty</h1>
            <p className="mb-6 text-muted-foreground">Pick a few dishes from our menu to get started.</p>
            <Button className="h-11" onClick={() => navigate('/menu')}>
              <ArrowLeft className="w-4 h-4 mr-2" />
              Browse the Menu
            </Button>
          </div>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <Helmet>
        <title>{step === 'success' ? 'Order Confirmed — Belly Full' : 'Checkout — Belly Full'}</title>
        <meta name="description" content="Review your order and complete checkout securely with bKash, Nagad or cash on delivery at Belly Full Kishoreganj." />
        <meta name="robots" content="noindex,nofollow" />
        <link rel="canonical" href="https://bellyfull.lovable.app/checkout" />
        <meta property="og:title" content="Checkout — Belly Full" />
        <meta property="og:description" content="Complete your Belly Full order — pickup or delivery in Kishoreganj." />
        <meta property="og:url" content="https://bellyfull.lovable.app/checkout" />
      </Helmet>
      <main className="max-w-2xl mx-auto p-4 py-8" id="checkout-main">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 flex-wrap mb-8">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={() => navigate(-1)} aria-label="Go back">
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <h1 className="text-2xl font-bold">Checkout</h1>
          </div>
          {step !== 'success' && (
            <Button
              onClick={() => navigate('/menu')}
              variant="outline"
              className="gap-2 rounded-full"
              aria-label="Continue shopping"
            >
              <ShoppingBag className="w-4 h-4" />
              <span className="hidden sm:inline">Continue Shopping</span>
              <span className="sm:hidden">Shop More</span>
            </Button>
          )}
        </div>
        <h2 className="sr-only">Your order</h2>

        {/* Progress Steps */}
        <div className="flex items-center justify-center gap-2 mb-8">
          {['details', 'payment', 'success'].map((s, i) => (
            <div key={s} className="flex items-center">
              <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                step === s ? 'bg-primary text-primary-foreground' : 
                ['details', 'payment', 'success'].indexOf(step) > i ? 'bg-primary/20 text-primary' : 'bg-muted text-muted-foreground'
              }`}>
                {i + 1}
              </div>
              {i < 2 && <div className={`w-12 h-0.5 ${['details', 'payment', 'success'].indexOf(step) > i ? 'bg-primary' : 'bg-muted'}`} />}
            </div>
          ))}
        </div>

        {/* Step 1: Order Details */}
        {step === 'details' && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
            {/* Order Summary - Editable */}
            <div className="bg-card rounded-xl p-4 border">
              <div className="flex justify-between items-center mb-4">
                <h2 className="font-semibold">Order Summary</h2>
                <Button variant="ghost" size="sm" onClick={() => setIsEditing(!isEditing)}>
                  {isEditing ? "Done" : "Edit"}
                </Button>
              </div>
              <div className="space-y-3">
                {items.map(item => (
                  <div key={item.id} className="flex justify-between items-center">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      {sanitizeImageUrl(item.image_url) && (
                        <img
                          src={sanitizeImageUrl(item.image_url) ?? undefined}
                          alt={item.name}
                          className="w-12 h-12 object-cover rounded-lg"
                          loading="lazy"
                          decoding="async"
                          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }}
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium truncate">{item.name}</p>
                        <p className="text-sm text-muted-foreground">৳{item.price} each</p>
                      </div>
                    </div>
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-11 w-11 shrink-0"
                          onClick={() => updateQuantity(item.id, item.quantity - 1)}
                          aria-label={`Decrease quantity of ${item.name}`}
                        >
                          <Minus className="w-3 h-3" />
                        </Button>
                        <span className="w-8 text-center font-medium">{item.quantity}</span>
                        <Button
                          variant="outline"
                          size="icon"
                          className="h-11 w-11 shrink-0"
                          onClick={() => updateQuantity(item.id, Math.min(20, item.quantity + 1))}
                          disabled={item.quantity >= 20}
                          aria-label={`Increase quantity of ${item.name}`}
                        >
                          <Plus className="w-3 h-3" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-destructive"
                          onClick={() => removeItem(item.id)}
                          aria-label={`Remove ${item.name} from cart`}
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      <div className="text-right">
                        <p className="font-medium">৳{(item.price * item.quantity).toFixed(0)}</p>
                        <p className="text-sm text-muted-foreground">x{item.quantity}</p>
                      </div>
                    )}
                  </div>
                ))}
                <div className="border-t pt-3 space-y-2">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Subtotal</span>
                    <span>৳{totalAmount.toFixed(0)}</span>
                  </div>
                  {deliveryType === 'delivery' && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>Delivery Charge</span>
                      <span>৳{deliveryCharge}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-lg">
                    <span>Total</span>
                    <span className="text-primary">৳{finalTotal.toFixed(0)}</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Delivery Type Selection */}
            {deliverySettings.enabled && (
              <div className="bg-card rounded-xl p-4 border space-y-4">
                <h2 className="font-semibold">Order Type</h2>
                <div className="grid grid-cols-2 gap-4">
                  <button
                    onClick={() => setDeliveryType('pickup')}
                    className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                      deliveryType === 'pickup' ? 'border-primary bg-primary/5' : 'border-muted hover:border-primary/50'
                    }`}
                  >
                    <Store className="w-8 h-8 text-primary" />
                    <span className="font-medium">Pickup</span>
                    <span className="text-xs text-muted-foreground">Collect from store</span>
                  </button>
                  <button
                    onClick={() => setDeliveryType('delivery')}
                    className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                      deliveryType === 'delivery' ? 'border-primary bg-primary/5' : 'border-muted hover:border-primary/50'
                    }`}
                  >
                    <Truck className="w-8 h-8 text-primary" />
                    <span className="font-medium">Delivery</span>
                    <span className="text-xs text-muted-foreground">+৳{deliverySettings.delivery_charge}</span>
                  </button>
                </div>

                {deliveryType === 'delivery' && (
                  <div className="space-y-4 pt-4 border-t">
                    <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 rounded-lg p-3 text-sm">
                      <p className="text-amber-800 dark:text-amber-200 flex items-center gap-2">
                        <MapPin className="w-4 h-4" />
                        <span>Home delivery available only in <strong>Kishoreganj Sadar</strong></span>
                      </p>
                      <p className="text-amber-700 dark:text-amber-300 text-xs mt-1">
                        Minimum order: ৳{deliverySettings.min_order_amount}
                      </p>
                    </div>
                    <div>
                      <Label htmlFor="deliveryAddress">Delivery Address *</Label>
                      <Textarea
                        id="deliveryAddress"
                        name="deliveryAddress"
                        value={formData.deliveryAddress}
                        onChange={handleChange}
                        placeholder="Enter your full address in Kishoreganj Sadar"
                        rows={3}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* User Details Form */}
            <div className="bg-card rounded-xl p-4 border space-y-4">
              <h2 className="font-semibold">Your Details</h2>
              <div className="space-y-4">
                <div>
                  <Label htmlFor="fullName">Full Name *</Label>
                  <Input
                    id="fullName"
                    name="fullName"
                    value={formData.fullName}
                    onChange={handleChange}
                    placeholder="Enter your full name"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="phone">Mobile Number *</Label>
                  <Input
                    id="phone"
                    name="phone"
                    type="tel"
                    value={formData.phone}
                    onChange={handleChange}
                    placeholder="01XXXXXXXXX"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="email">Email (Optional)</Label>
                  <Input
                    id="email"
                    name="email"
                    type="email"
                    value={formData.email}
                    onChange={handleChange}
                    placeholder="your@email.com"
                  />
                </div>
              </div>
            </div>

            {/* Payment Method Selection */}
            <div className="bg-card rounded-xl p-4 border space-y-4">
              <h2 className="font-semibold">Payment Method</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <button
                  onClick={() => setPaymentMethod('bkash')}
                  disabled={!paymentSettings.bkash_number}
                  className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed ${
                    paymentMethod === 'bkash' ? 'border-pink-500 bg-pink-50 dark:bg-pink-950/30' : 'border-muted hover:border-pink-300'
                  }`}
                >
                  <BkashLogo className="w-12 h-12" />
                  <span className="text-sm font-medium text-pink-600">bKash</span>
                </button>
                <button
                  onClick={() => setPaymentMethod('nagad')}
                  disabled={!paymentSettings.nagad_number}
                  className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed ${
                    paymentMethod === 'nagad' ? 'border-orange-500 bg-orange-50 dark:bg-orange-950/30' : 'border-muted hover:border-orange-300'
                  }`}
                >
                  <NagadLogo className="w-12 h-12" />
                  <span className="text-sm font-medium text-orange-600">Nagad</span>
                </button>
                {isCashAvailable(paymentSettings.cod_enabled, deliveryType) && (
                  <button
                    onClick={() => setPaymentMethod('cod')}
                    className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                      paymentMethod === 'cod' ? 'border-green-500 bg-green-50 dark:bg-green-950/30' : 'border-muted hover:border-green-300'
                    }`}
                  >
                    <CashOnDeliveryIcon className="w-12 h-12" />
                    <span className="text-sm font-medium text-green-600">{cashShortLabel(deliveryType)}</span>
                  </button>
                )}
                <button
                  onClick={() => setPaymentMethod('whatsapp')}
                  className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                    paymentMethod === 'whatsapp' ? 'border-[#25D366] bg-[#25D366]/10 dark:bg-[#25D366]/20' : 'border-muted hover:border-[#25D366]/50'
                  }`}
                >
                  <WhatsAppLogo className="w-12 h-12" />
                  <span className="text-sm font-medium text-[#25D366]">WhatsApp</span>
                </button>
              </div>
              {paymentMethod === 'cod' && (
                <p className="text-sm text-muted-foreground text-center">
                  {cashHint(deliveryType)}
                </p>
              )}
              {!paymentSettings.bkash_number && !paymentSettings.nagad_number && (
                <p className="text-sm text-center text-destructive bg-destructive/10 rounded-lg px-3 py-2">
                  {paymentInfoLoaded
                    ? "bKash/Nagad payment is currently unavailable. Please choose another payment method."
                    : "Loading payment options… if bKash/Nagad stays unavailable, please choose another payment method."}
                </p>
              )}
              {paymentMethod === 'whatsapp' && (
                <p className="text-sm text-muted-foreground text-center">
                  We'll save your order and open WhatsApp so you can send the details directly to us.
                </p>
              )}
            </div>

            {!canOrder && (
              <p className="text-sm text-center text-destructive bg-destructive/10 rounded-lg px-3 py-2">
                We're closed right now. {closedNotice} Your cart is saved for later.
              </p>
            )}

            <Button 
              className="w-full" 
              size="lg"
              disabled={!canOrder || !formData.fullName || !formData.phone || !paymentMethod || isSubmitting}
              onClick={() => {
                if (validateDelivery()) {
                  if (paymentMethod === 'cod') {
                    handleSubmitOrder();
                  } else if (paymentMethod === 'whatsapp') {
                    sendOrderViaWhatsApp();
                  } else {
                    setStep('payment');
                  }
                }
              }}
            >
              {!canOrder
                ? 'Ordering closed'
                : paymentMethod === 'cod'
                ? 'Place Order'
                : paymentMethod === 'whatsapp'
                ? (isSubmitting ? 'Sending...' : 'Send Order via WhatsApp')
                : 'Continue to Payment'}
            </Button>
          </motion.div>
        )}

        {/* Step 2: Payment & Verification (Combined) */}
        {step === 'payment' && paymentMethod && paymentMethod !== 'cod' && paymentMethod !== 'whatsapp' && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
            <div className={`rounded-xl p-6 ${paymentMethod === 'bkash' ? 'bg-pink-50 dark:bg-pink-950/30 border-pink-200' : 'bg-orange-50 dark:bg-orange-950/30 border-orange-200'} border`}>
              <div className="flex items-center gap-3 mb-4">
                {paymentMethod === 'bkash' ? <BkashLogo className="w-10 h-10" /> : <NagadLogo className="w-10 h-10" />}
                <h2 className="text-xl font-bold">
                  {paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} Payment
                </h2>
              </div>
              
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Send Money to</p>
                  <div className="flex items-center gap-2">
                    <span className="text-2xl font-bold font-mono">
                      {paymentMethod === 'bkash' ? paymentSettings.bkash_number : paymentSettings.nagad_number}
                    </span>
                    <Button variant="ghost" size="icon" onClick={copyNumber}>
                      <Copy className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
                
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Amount to Send</p>
                  <p className="text-3xl font-bold text-primary">৳{finalTotal.toFixed(0)}</p>
                </div>

                <div className="bg-background/50 rounded-lg p-4 text-sm">
                  <p className="font-medium mb-2">Instructions:</p>
                  <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
                    <li>Open your {paymentMethod === 'bkash' ? 'bKash' : 'Nagad'} app</li>
                    <li>Go to "Send Money"</li>
                    <li>Enter the number above</li>
                    <li>Enter amount: ৳{finalTotal.toFixed(0)}</li>
                    <li>Complete the payment</li>
                    <li>Enter the Transaction ID below</li>
                  </ol>
                </div>
              </div>
            </div>

            {/* Transaction Verification */}
            <div className="bg-card rounded-xl p-6 border space-y-4">
              <h2 className="text-lg font-semibold">Verify Payment</h2>
              <div className="space-y-4">
                <div>
                  <Label htmlFor="transactionId">Transaction ID *</Label>
                  <Input
                    id="transactionId"
                    name="transactionId"
                    value={formData.transactionId}
                    onChange={handleChange}
                    placeholder="Enter Transaction ID from SMS"
                    required
                  />
                </div>
                <div>
                  <Label htmlFor="senderPhone">Sender Mobile Number</Label>
                  <Input
                    id="senderPhone"
                    name="senderPhone"
                    type="tel"
                    value={formData.senderPhone}
                    onChange={handleChange}
                    placeholder="Number you sent from"
                  />
                </div>
              </div>
            </div>

            <div className="flex gap-4">
              <Button variant="outline" className="flex-1" onClick={() => setStep('details')}>
                Back
              </Button>
              <Button 
                className="flex-1" 
                onClick={handleSubmitOrder}
                disabled={!canOrder || !formData.transactionId || isSubmitting}
              >
                {isSubmitting ? "Submitting..." : "Submit Order"}
              </Button>
            </div>
          </motion.div>
        )}

        {/* Step 3: Confirmation */}
        {step === 'success' && orderSummary && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-6 py-6"
            aria-live="polite"
          >
            <div className="text-center space-y-3">
              <div className="w-20 h-20 bg-green-100 dark:bg-green-950/50 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle className="w-10 h-10 text-green-600" />
              </div>
              <h2 className="text-2xl font-bold">Thank you, {orderSummary.customerName.split(' ')[0]}!</h2>
              <p className="text-muted-foreground max-w-md mx-auto">
                Your order has been saved. Here's a summary and what happens next.
              </p>
            </div>

            {/* Order summary */}
            <div className="bg-card rounded-xl border p-4 sm:p-5 space-y-4">
              <h3 className="font-semibold">Order Summary</h3>
              <ul className="space-y-2">
                {orderSummary.items.map(item => (
                  <li key={item.id} className="flex justify-between gap-3 text-sm">
                    <span className="min-w-0">
                      {item.name} <span className="text-muted-foreground">× {item.quantity}</span>
                    </span>
                    <span className="font-medium shrink-0">৳{(item.price * item.quantity).toFixed(0)}</span>
                  </li>
                ))}
              </ul>
              <div className="border-t pt-3 space-y-2 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span>৳{orderSummary.subtotal.toFixed(0)}</span>
                </div>
                {orderSummary.deliveryType === 'delivery' && (
                  <div className="flex justify-between text-muted-foreground">
                    <span>Delivery Charge</span>
                    <span>৳{orderSummary.deliveryCharge.toFixed(0)}</span>
                  </div>
                )}
                <div className="flex justify-between font-bold text-base">
                  <span>Total</span>
                  <span className="text-primary">৳{orderSummary.total.toFixed(0)}</span>
                </div>
                <div className="flex flex-wrap gap-x-6 gap-y-1 pt-2 text-muted-foreground">
                  <span><span className="font-medium text-foreground">Type:</span> {orderSummary.deliveryType === 'delivery' ? 'Home Delivery' : 'Pickup'}</span>
                  <span><span className="font-medium text-foreground">Payment:</span> {paymentLabel(orderSummary.paymentMethod, orderSummary.deliveryType)}</span>
                </div>
                {orderSummary.deliveryType === 'delivery' && orderSummary.address && (
                  <p className="text-muted-foreground">
                    <span className="font-medium text-foreground">Address:</span> {orderSummary.address} ({orderSummary.area})
                  </p>
                )}
              </div>
            </div>

            {/* Next steps */}
            <div className="bg-card rounded-xl border p-4 sm:p-5">
              <h3 className="font-semibold mb-3">What happens next?</h3>
              <ol className="space-y-3">
                {nextSteps.map((text, i) => (
                  <li key={i} className="flex gap-3 text-sm">
                    <span className="w-6 h-6 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold shrink-0" aria-hidden="true">
                      {i + 1}
                    </span>
                    <span className="text-muted-foreground">{text}</span>
                  </li>
                ))}
              </ol>
              {orderSummary.paymentMethod === 'whatsapp' && whatsappUrl && (
                <Button
                  onClick={() => window.open(whatsappUrl, "_blank")}
                  className="w-full mt-4"
                >
                  Open WhatsApp Again
                </Button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3">
              <Button onClick={() => navigate('/menu')} className="flex-1">
                Continue Shopping
              </Button>
              <Button onClick={() => navigate('/')} variant="outline" className="flex-1">
                Back to Home
              </Button>
            </div>
          </motion.div>
        )}

        {/* Fallback: should not normally happen */}
        {step === 'success' && !orderSummary && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            className="text-center space-y-6 py-12"
          >
            <div className="w-20 h-20 bg-green-100 dark:bg-green-950/50 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle className="w-10 h-10 text-green-600" />
            </div>
            <h2 className="text-2xl font-bold">Order Placed Successfully!</h2>
            <Button onClick={() => navigate('/')}>
              Back to Home
            </Button>
          </motion.div>
        )}
      </main>

    </div>
  );
};

export default Checkout;
