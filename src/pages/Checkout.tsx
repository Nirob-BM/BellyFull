import { useState, useEffect, useRef, useCallback } from "react";
import { sanitizeImageUrl } from "@/lib/imageUrl";
import { WHATSAPP_NUMBER } from "@/lib/siteConfig";
import { isCashAvailable, cashShortLabel, cashHint, paymentLabel as paymentLabelFor } from "@/lib/paymentLabel";
import {
  normalizeBdPhone, formatPrice, shortOrderId, isMissingRpcError,
  validateCheckoutFields, validateScheduledFor,
  sanitizeCheckoutDraft, sanitizeLastOrder,
  CHECKOUT_DRAFT_KEY, LAST_ORDER_KEY,
  type CheckoutErrors, type LastOrderReceipt, type CouponQuote,
} from "@/lib/checkout";
import { motion } from "framer-motion";
import {
  ArrowLeft, CheckCircle, Copy, Plus, Minus, X, MapPin, Truck, Store,
  ShoppingBag, Printer, AlertTriangle, RefreshCw, Tag,
} from "lucide-react";
import { useNavigate, Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { useCart } from "@/contexts/CartContext";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";
import { supabase } from "@/integrations/supabase/client";
import { callOptionalRpc } from "@/lib/optionalRpc";
import { BkashLogo, NagadLogo, CashOnDeliveryIcon, WhatsAppLogo } from "@/components/PaymentLogos";
import Seo from "@/components/Seo";
import Header from "@/components/Header";
import Footer from "@/components/Footer";

interface DeliverySettings {
  enabled: boolean;
  delivery_charge: number;
  min_order_amount: number;
  delivery_areas: string[];
}

type PlacedOrder = LastOrderReceipt;
type PaymentMethod = PlacedOrder["paymentMethod"];
type LoadState = "loading" | "ready" | "error";

const defaultDeliverySettings: DeliverySettings = {
  enabled: true,
  delivery_charge: 50,
  min_order_amount: 200,
  delivery_areas: ["Kishoreganj Sadar"],
};

const readDraft = () => {
  try {
    return sanitizeCheckoutDraft(JSON.parse(window.localStorage.getItem(CHECKOUT_DRAFT_KEY) || "null"));
  } catch { return null; }
};
const readLastOrder = (): PlacedOrder | null => {
  try {
    return sanitizeLastOrder(JSON.parse(window.localStorage.getItem(LAST_ORDER_KEY) || "null"));
  } catch { return null; }
};
const newIdempotencyKey = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `bf-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;

// The idempotency key survives a refresh (sessionStorage, this tab only)
// together with a hash of the exact order payload. A retry of the SAME
// payload after a lost response reuses the key, so the server returns the
// original order instead of creating a duplicate; any payload change
// mints a fresh key. Only the hash is stored — no phone/address/txn PII.
const IDEMPOTENCY_STORAGE_KEY = "bellyfull_idempotency_v1";
const IDEMPOTENCY_TTL_MS = 2 * 60 * 60 * 1000;

const payloadFingerprint = (payload: unknown): string => {
  const text = JSON.stringify(payload);
  // FNV-1a 64-bit: enough to tell "same attempt" from "changed payload".
  let hash = 0xcbf29ce484222325n;
  for (let i = 0; i < text.length; i++) {
    hash ^= BigInt(text.charCodeAt(i));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16);
};

const idempotencyKeyFor = (fingerprint: string): string => {
  try {
    const raw = window.sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw) as { key?: string; fingerprint?: string; at?: number };
      if (
        typeof saved.key === "string" && saved.key &&
        saved.fingerprint === fingerprint &&
        typeof saved.at === "number" && Date.now() - saved.at < IDEMPOTENCY_TTL_MS
      ) {
        return saved.key;
      }
    }
  } catch { /* storage unavailable: fall through to a fresh key */ }
  const key = newIdempotencyKey();
  try {
    window.sessionStorage.setItem(
      IDEMPOTENCY_STORAGE_KEY,
      JSON.stringify({ key, fingerprint, at: Date.now() }),
    );
  } catch { /* storage unavailable: key still works for this submit */ }
  return key;
};

const clearStoredIdempotencyKey = () => {
  try { window.sessionStorage.removeItem(IDEMPOTENCY_STORAGE_KEY); } catch { /* ignore */ }
};

const Checkout = () => {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { items, totalAmount, clearCart, updateQuantity, removeItem, syncItems } = useCart();
  const { isOpen: isRestaurantOpen, isLoading: hoursLoading, nextOpeningLabel } = useOpeningStatus();
  const canOrder = hoursLoading || isRestaurantOpen;
  const closedNotice = nextOpeningLabel || "Ordering reopens with our next service.";
  const [step, setStep] = useState<"details" | "payment" | "success">("details");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  // Idempotency key is resolved per submit from sessionStorage (see
  // idempotencyKeyFor above) so it survives a refresh after a lost
  // response instead of living only in a ref.
  const honeypotRef = useRef("");
  const formStartedAtRef = useRef(Date.now());
  const [paymentSettings, setPaymentSettings] = useState({
    bkash_number: "",
    nagad_number: "",
    cod_enabled: false,
  });
  const [paymentState, setPaymentState] = useState<LoadState>("loading");
  const [deliverySettings, setDeliverySettings] = useState<DeliverySettings>(defaultDeliverySettings);
  const [deliveryState, setDeliveryState] = useState<LoadState>("loading");
  const [isEditing, setIsEditing] = useState(false);
  const [orderSummary, setOrderSummary] = useState<PlacedOrder | null>(null);
  const [lastOrder] = useState<PlacedOrder | null>(() =>
    typeof window === "undefined" ? null : readLastOrder());
  const [whatsappUrl, setWhatsappUrl] = useState<string | null>(null);
  const [errors, setErrors] = useState<CheckoutErrors>({});
  const [couponInput, setCouponInput] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<CouponQuote | null>(null);
  const [couponMessage, setCouponMessage] = useState<string | null>(null);
  const [couponBusy, setCouponBusy] = useState(false);
  const [scheduleLater, setScheduleLater] = useState(false);

  const [draft] = useState(() => (typeof window === "undefined" ? null : readDraft()));
  const [deliveryType, setDeliveryType] = useState<"pickup" | "delivery">(draft?.deliveryType ?? "pickup");
  const [formData, setFormData] = useState({
    fullName: draft?.fullName ?? "",
    phone: draft?.phone ?? "",
    email: draft?.email ?? "",
    transactionId: "",
    senderPhone: "",
    deliveryAddress: draft?.deliveryAddress ?? "",
    deliveryArea: draft?.deliveryArea || "Kishoreganj Sadar",
    orderNote: draft?.orderNote ?? "",
    scheduledFor: "",
  });

  const settingsReady = paymentState === "ready" && deliveryState === "ready";
  const discount = appliedCoupon ? Math.min(appliedCoupon.discount, totalAmount) : 0;
  const deliveryCharge = deliveryType === "delivery" ? deliverySettings.delivery_charge : 0;
  const finalTotal = Math.max(0, totalAmount - discount + deliveryCharge);
  const scheduledValid =
    scheduleLater && !!formData.scheduledFor && !validateScheduledFor(formData.scheduledFor);
  // A future scheduled order may be placed while closed (server enforces
  // the same rule once the checkout SQL is run).
  const canSubmitNow = canOrder || scheduledValid;

  // Persist the form draft (never transaction/sender data) across refresh.
  useEffect(() => {
    try {
      window.localStorage.setItem(CHECKOUT_DRAFT_KEY, JSON.stringify({
        fullName: formData.fullName,
        phone: formData.phone,
        email: formData.email,
        deliveryAddress: formData.deliveryAddress,
        deliveryArea: formData.deliveryArea,
        orderNote: formData.orderNote,
        deliveryType,
      }));
    } catch { /* storage unavailable */ }
  }, [formData.fullName, formData.phone, formData.email, formData.deliveryAddress,
      formData.deliveryArea, formData.orderNote, deliveryType]);

  const fetchSettings = useCallback(async () => {
    setPaymentState("loading");
    setDeliveryState("loading");
    const [paymentRes, deliveryRes] = await Promise.all([
      supabase.functions.invoke("get-payment-info"),
      supabase.from("site_settings").select("value").eq("key", "delivery_settings").maybeSingle(),
    ]);
    if (!paymentRes.error && paymentRes.data) {
      setPaymentSettings((prev) => ({ ...prev, ...(paymentRes.data as object) }));
      setPaymentState("ready");
    } else {
      setPaymentState("error");
    }
    if (!deliveryRes.error) {
      if (deliveryRes.data?.value) {
        const value = deliveryRes.data.value as Partial<DeliverySettings>;
        setDeliverySettings((prev) => ({
          ...prev,
          ...value,
          delivery_areas:
            Array.isArray(value.delivery_areas) && value.delivery_areas.length > 0
              ? value.delivery_areas.filter((a): a is string => typeof a === "string" && !!a.trim())
              : prev.delivery_areas,
        }));
      }
      setDeliveryState("ready");
    } else {
      setDeliveryState("error");
    }
  }, []);

  useEffect(() => { void fetchSettings(); }, [fetchSettings]);

  // Keep the selected area inside the admin-configured list; force
  // pickup when delivery is disabled in settings.
  useEffect(() => {
    if (deliveryState !== "ready") return;
    if (!deliverySettings.enabled && deliveryType === "delivery") setDeliveryType("pickup");
    if (deliverySettings.delivery_areas.length > 0 &&
        !deliverySettings.delivery_areas.includes(formData.deliveryArea)) {
      setFormData((prev) => ({ ...prev, deliveryArea: deliverySettings.delivery_areas[0] }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deliveryState, deliverySettings]);

  // Re-quote an applied coupon when the subtotal changes.
  const couponCode = appliedCoupon?.code;
  useEffect(() => {
    if (!couponCode || step === "success") return;
    let cancelled = false;
    (async () => {
      const { data, error } = await callOptionalRpc("validate_coupon", {
        _code: couponCode, _subtotal: totalAmount,
      });
      if (cancelled) return;
      const quote = data as { valid?: boolean; discount?: number; message?: string } | null;
      if (error || !quote?.valid) {
        setAppliedCoupon(null);
        setCouponMessage(quote?.message || "Coupon removed — it no longer applies to this cart.");
      } else {
        setAppliedCoupon({ code: couponCode, discount: Number(quote.discount) || 0 });
      }
    })();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalAmount]);

  // Refresh cart name/price from the server once per cart composition so a
  // stale localStorage price can never make the displayed total differ
  // from what create_order charges. Unavailable items are removed.
  const cartSignature = items.map((i) => `${i.id}:${i.quantity}`).join("|");
  useEffect(() => {
    if (items.length === 0 || step === "success") return;
    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from("menu_items")
        .select("id,name,price,image_url,is_active")
        .in("id", items.map((i) => i.id));
      if (cancelled || error || !data) return;
      const byId = new Map(data.map((m) => [m.id, m]));
      let changed = false;
      const next = items.flatMap((i) => {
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

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Copied!", description: `${label} copied to clipboard` });
    } catch {
      toast({ title: "Copy failed", description: text, variant: "destructive" });
    }
  };

  const fieldError = (name: keyof CheckoutErrors) =>
    errors[name] ? (
      <p id={`${name}-error`} role="alert" className="text-sm text-destructive mt-1">{errors[name]}</p>
    ) : null;
  const fieldAria = (name: keyof CheckoutErrors) => ({
    "aria-invalid": errors[name] ? true : undefined,
    "aria-describedby": errors[name] ? `${name}-error` : undefined,
  });

  const runValidation = (requirePaymentFields: boolean): boolean => {
    const next = validateCheckoutFields(
      { ...formData, scheduledFor: scheduleLater ? formData.scheduledFor : "" },
      { deliveryType, paymentMethod, requirePaymentFields },
    );
    if (scheduleLater && !formData.scheduledFor)
      next.scheduledFor = "Pick a date and time, or turn off scheduling.";
    if (deliveryType === "delivery" && totalAmount < deliverySettings.min_order_amount)
      next.deliveryAddress = next.deliveryAddress ||
        `Minimum order for delivery is ${formatPrice(deliverySettings.min_order_amount)}.`;
    setErrors(next);
    const first = Object.keys(next)[0];
    if (first) {
      document.getElementById(first)?.focus();
      toast({ title: "Please check the form", description: next[first as keyof CheckoutErrors], variant: "destructive" });
      return false;
    }
    return true;
  };

  const applyCoupon = async () => {
    const code = couponInput.trim().toUpperCase();
    if (!code) { setCouponMessage("Enter a coupon code first."); return; }
    setCouponBusy(true);
    setCouponMessage(null);
    const { data, error } = await callOptionalRpc("validate_coupon", {
      _code: code, _subtotal: totalAmount,
    });
    setCouponBusy(false);
    if (error) {
      setAppliedCoupon(null);
      setCouponMessage(isMissingRpcError(error)
        ? "Coupons are not active yet. You can still place your order without one."
        : "Could not check this coupon. Please try again.");
      return;
    }
    const quote = data as { valid?: boolean; code?: string; discount?: number; message?: string } | null;
    if (!quote?.valid) {
      setAppliedCoupon(null);
      setCouponMessage(quote?.message || "This coupon code is not valid.");
      return;
    }
    setAppliedCoupon({ code: quote.code || code, discount: Number(quote.discount) || 0 });
    setCouponMessage(`Coupon applied — you save ${formatPrice(Number(quote.discount) || 0)}.`);
  };

  const buildMessageFromOrder = (order: PlacedOrder) => {
    const orderLines = order.items.map((item, index) =>
      `${index + 1}. ${item.name} × ${item.quantity} — ${formatPrice(item.price * item.quantity)}`,
    ).join("\n");
    const orderType = order.deliveryType === "delivery" ? "Home Delivery" : "Pickup";
    const addressBlock = order.deliveryType === "delivery" && order.address
      ? `\nDelivery Address:\n${order.address} (${order.area})`
      : "";
    return `Hello Belly Full! I'd like to place an order.\n\n` +
      (order.orderId ? `*Order ID:* ${shortOrderId(order.orderId)}\n` : "") +
      `*Customer:* ${order.customerName}\n` +
      `*Phone:* ${order.phone}\n` +
      `*Order Type:* ${orderType}${addressBlock}\n` +
      (order.scheduledFor ? `*Scheduled for:* ${new Date(order.scheduledFor).toLocaleString()}\n` : "") +
      (order.orderNote ? `*Note:* ${order.orderNote}\n` : "") +
      `\n*Order Items:*\n${orderLines}\n\n` +
      `*Subtotal:* ${formatPrice(order.subtotal)}\n` +
      (order.discount > 0 ? `*Discount (${order.couponCode}):* -${formatPrice(order.discount)}\n` : "") +
      `${order.deliveryType === "delivery" ? `*Delivery Charge:* ${formatPrice(order.deliveryCharge)}\n` : ""}` +
      `*Total:* ${formatPrice(order.total)}\n\n` +
      `Please confirm my order. Thank you!`;
  };

  const makeOrderSnapshot = (
    method: PaymentMethod, orderId?: string, serverTotal?: number, serverDiscount?: number,
  ): PlacedOrder => ({
    orderId,
    items: items.map((i) => ({ id: i.id, name: i.name, price: i.price, quantity: i.quantity })),
    subtotal: totalAmount,
    deliveryCharge,
    discount: serverDiscount ?? discount,
    couponCode: appliedCoupon?.code,
    total: serverTotal ?? finalTotal,
    deliveryType,
    address: formData.deliveryAddress,
    area: formData.deliveryArea,
    customerName: formData.fullName,
    phone: normalizeBdPhone(formData.phone) || formData.phone,
    paymentMethod: method,
    orderNote: formData.orderNote.trim() || undefined,
    scheduledFor: scheduleLater && formData.scheduledFor
      ? new Date(formData.scheduledFor).toISOString() : undefined,
    placedAt: new Date().toISOString(),
  });

  const paymentLabel = (m: PaymentMethod, dt: PlacedOrder["deliveryType"] = deliveryType) =>
    paymentLabelFor(m, dt);

  const getNextSteps = (order: PlacedOrder): string[] => {
    if (order.paymentMethod === "whatsapp") {
      return [
        "Your order details are ready in WhatsApp — just press Send so we receive them.",
        "We'll reply on WhatsApp to confirm your order and prep time.",
        order.deliveryType === "delivery"
          ? "Once confirmed, we'll deliver to your address."
          : "Once confirmed, pick it up at Belly Full, Kishoreganj.",
      ];
    }
    if (order.paymentMethod === "cod") {
      return [
        `We'll call you at ${order.phone} to confirm your order.`,
        `Keep ${formatPrice(order.total)} in cash ready.`,
        order.deliveryType === "delivery"
          ? "Pay the delivery person when your food arrives. Enjoy!"
          : "Pay cash at the restaurant when you pick up. Enjoy!",
      ];
    }
    return [
      "We're verifying your transaction ID and the exact amount with our team.",
      "You'll receive a confirmation call once your payment is approved.",
      "Your food goes into preparation right after verification.",
    ];
  };

  const describeOrderError = (error: { message?: string }): string => {
    const msg = (error.message || "").toLowerCase();
    if (msg.includes("duplicate_transaction") || msg.includes("orders_transaction_id_unique"))
      return "This transaction ID has already been used.";
    if (msg.includes("item_unavailable")) return "One of the items in your cart is no longer available.";
    if (msg.includes("below_min_order"))
      return `Minimum order for delivery is ${formatPrice(deliverySettings.min_order_amount)}.`;
    if (msg.includes("address_required")) return "Please enter your delivery address.";
    if (msg.includes("restaurant_closed"))
      return scheduledValid
        ? "Scheduled orders are not active yet — please order during opening hours or contact us."
        : "We're closed right now. Please order during opening hours.";
    if (msg.includes("cod_disabled")) return "Cash payment is currently unavailable. Please choose another payment method.";
    if (msg.includes("rate_limited")) return "Too many orders from this phone number. Please wait a while and try again.";
    if (msg.includes("idempotency_payload_mismatch"))
      return "This order attempt was already used with different details. Please try placing the order again.";
    if (msg.includes("order_no_longer_active"))
      return "Your previous order attempt is no longer active. Please place the order again.";
    if (msg.includes("delivery_disabled") || msg.includes("delivery_settings_invalid"))
      return "Home delivery is temporarily unavailable. Please choose pickup or contact us.";
    if (msg.includes("restaurant_closed_at_scheduled_time"))
      return "The restaurant is closed at your scheduled time. Pick a time during opening hours.";
    if (msg.includes("delivery_settings_missing"))
      return "Home delivery is temporarily unavailable. Please choose pickup or contact us.";
    if (msg.includes("transaction_id_required")) return "Please enter your transaction ID.";
    if (msg.includes("invalid_transaction_id")) return "That transaction ID does not look valid. Please check and try again.";
    if (msg.includes("sender_phone_required") || msg.includes("invalid_sender_phone"))
      return "Please enter the valid mobile number you sent the money from.";
    if (msg.includes("invalid_phone")) return "Enter a valid Bangladeshi mobile number, e.g. 01712345678.";
    if (msg.includes("invalid_email")) return "Please enter a valid email address.";
    if (msg.includes("invalid_coupon")) return "This coupon is no longer valid. Remove it and try again.";
    if (msg.includes("invalid_area")) return "We do not deliver to that area yet. Please choose a listed area.";
    if (msg.includes("invalid_schedule")) return "Scheduled time must be 15 minutes to 7 days from now.";
    if (msg.includes("invalid_order_note")) return "Order note is too long (max 500 characters).";
    if (msg.includes("invalid_quantity") || msg.includes("cart_too_large"))
      return "Your cart is too large. Maximum 20 of one item per order.";
    return "Failed to place order. Please try again or contact us.";
  };

  /**
   * One submit path for every payment method. Tries the new
   * create_order signature (idempotency/note/schedule/coupon); if the
   * checkout SQL has not been run yet, falls back to the old signature
   * so live ordering never breaks. A coupon is never silently dropped:
   * if it cannot be honoured, the order is not placed.
   */
  const submitOrder = async (method: PaymentMethod) => {
    if (submittingRef.current) return;
    if (!canSubmitNow) {
      toast({ title: "We're closed right now", description: closedNotice, variant: "destructive" });
      return;
    }
    if (!settingsReady) {
      toast({
        title: "Checkout is still loading",
        description: "Please wait for payment and delivery settings, or tap Retry.",
        variant: "destructive",
      });
      return;
    }
    if (!runValidation(method === "bkash" || method === "nagad")) return;
    if (honeypotRef.current || Date.now() - formStartedAtRef.current < 3000) {
      toast({ title: "Please wait a moment", description: "Please review your order and try again.", variant: "destructive" });
      return;
    }

    // Open the WhatsApp tab synchronously so popup blockers allow it;
    // it is navigated (or closed) once the order result is known.
    const waWindow = method === "whatsapp" ? window.open("", "_blank") : null;

    submittingRef.current = true;
    setIsSubmitting(true);
    try {
      const baseArgs = {
        _user_name: formData.fullName.trim(),
        _user_phone: normalizeBdPhone(formData.phone) || formData.phone,
        _user_email: formData.email || "",
        _payment_method: method,
        _transaction_id: method === "bkash" || method === "nagad"
          ? formData.transactionId.trim().toUpperCase() : "",
        _sender_phone: method === "bkash" || method === "nagad"
          ? normalizeBdPhone(formData.senderPhone) || formData.senderPhone : "",
        _delivery_type: deliveryType,
        _delivery_address: deliveryType === "delivery" ? formData.deliveryAddress : "",
        _delivery_area: deliveryType === "delivery" ? formData.deliveryArea : "",
        _cart_items: items.map((i) => ({ id: i.id, quantity: i.quantity })),
      };
      const orderNote = formData.orderNote.trim() || undefined;
      const scheduledFor = scheduleLater && formData.scheduledFor
        ? new Date(formData.scheduledFor).toISOString() : undefined;
      const couponCode = appliedCoupon?.code || undefined;
      // Fingerprint covers every field the server binds to the key, so
      // an identical retry (even after refresh) reuses the stored key
      // and any edit mints a new one instead of a payload mismatch.
      const idempotencyKey = idempotencyKeyFor(payloadFingerprint({
        ...baseArgs,
        _cart_items: [...baseArgs._cart_items].sort((a, b) => a.id.localeCompare(b.id)),
        _order_note: orderNote ?? "",
        _scheduled_for: scheduledFor ?? "",
        _coupon_code: couponCode ?? "",
      }));
      let { data, error } = await supabase.rpc("create_order", {
        ...baseArgs,
        _idempotency_key: idempotencyKey,
        _order_note: orderNote,
        _scheduled_for: scheduledFor,
        _coupon_code: couponCode,
        _honeypot: honeypotRef.current || undefined,
      });
      let usedFallback = false;
      if (error && isMissingRpcError(error)) {
        if (appliedCoupon) {
          waWindow?.close();
          toast({
            title: "Coupon not active yet",
            description: "Coupons are not active yet, so we did not place the order at full price. Remove the coupon to continue.",
            variant: "destructive",
          });
          return;
        }
        usedFallback = true;
        ({ data, error } = await supabase.rpc("create_order", baseArgs));
      }
      if (error) {
        waWindow?.close();
        // A dead/mismatched replay can never succeed with this key:
        // drop it so the next submit starts a genuinely new attempt.
        const errText = (error.message || "").toLowerCase();
        if (errText.includes("order_no_longer_active") ||
            errText.includes("idempotency_payload_mismatch")) {
          clearStoredIdempotencyKey();
        }
        toast({ title: "Error", description: describeOrderError(error), variant: "destructive" });
        return;
      }

      const result = data as {
        order_id?: string; total_amount?: number; discount_amount?: number; duplicate?: boolean;
      } | null;
      const snapshot = makeOrderSnapshot(
        method, result?.order_id, result?.total_amount, result?.discount_amount);
      const url = `https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(buildMessageFromOrder(snapshot))}`;
      setWhatsappUrl(url);
      if (method === "whatsapp") {
        if (waWindow) waWindow.location.href = url;
        else window.open(url, "_blank");
      }
      try {
        window.localStorage.setItem(LAST_ORDER_KEY, JSON.stringify(snapshot));
      } catch { /* storage unavailable */ }
      setOrderSummary(snapshot);
      setStep("success");
      clearCart();
      // Order placed: the next order must get a fresh key, never replay
      // this one (e.g. reordering the identical cart in the same tab).
      clearStoredIdempotencyKey();
      if (usedFallback && (snapshot.orderNote || snapshot.scheduledFor)) {
        toast({
          title: "Order placed",
          description: "Your note/scheduled time is on your receipt — please also tell us on the confirmation call, as it could not be saved yet.",
        });
      }
    } catch (err) {
      waWindow?.close();
      console.error("Order submission error:", err);
      toast({
        title: "Error",
        description: "Failed to place order. Please try again or contact us.",
        variant: "destructive",
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleContinue = () => {
    if (!paymentMethod) return;
    if (!runValidation(false)) return;
    if (paymentMethod === "cod" || paymentMethod === "whatsapp") {
      void submitOrder(paymentMethod);
    } else {
      setStep("payment");
    }
  };

  const goBack = () => {
    if (step === "payment") setStep("details");
    else navigate("/menu");
  };

  const localInputValue = (d: Date) =>
    new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  const scheduleMin = localInputValue(new Date(Date.now() + 15 * 60_000));
  const scheduleMax = localInputValue(new Date(Date.now() + 7 * 24 * 60 * 60_000));

  const receiptCard = (order: PlacedOrder) => (
    <div className="bg-card rounded-xl border p-4 sm:p-5 space-y-4 print:border-0 print:p-0">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="font-semibold">Order Summary</h3>
        {order.orderId && (
          <div className="text-right">
            <p className="text-xs text-muted-foreground">Order ID</p>
            <p className="flex items-center gap-1 font-mono font-bold text-lg">
              {shortOrderId(order.orderId)}
              <Button
                variant="ghost" size="icon" className="h-8 w-8 print:hidden"
                aria-label={`Copy order ID ${shortOrderId(order.orderId)}`}
                onClick={() => void copyText(shortOrderId(order.orderId!), "Order ID")}
              >
                <Copy className="w-4 h-4" />
              </Button>
            </p>
            <p className="text-[11px] text-muted-foreground font-mono break-all">{order.orderId}</p>
          </div>
        )}
      </div>
      <ul className="space-y-2">
        {order.items.map((item) => (
          <li key={item.id} className="flex justify-between gap-3 text-sm">
            <span className="min-w-0">
              {item.name} <span className="text-muted-foreground">× {item.quantity}</span>
            </span>
            <span className="font-medium shrink-0">{formatPrice(item.price * item.quantity)}</span>
          </li>
        ))}
      </ul>
      <div className="border-t pt-3 space-y-2 text-sm">
        <div className="flex justify-between text-muted-foreground">
          <span>Subtotal</span><span>{formatPrice(order.subtotal)}</span>
        </div>
        {order.discount > 0 && (
          <div className="flex justify-between text-green-600">
            <span>Discount{order.couponCode ? ` (${order.couponCode})` : ""}</span>
            <span>-{formatPrice(order.discount)}</span>
          </div>
        )}
        {order.deliveryType === "delivery" && (
          <div className="flex justify-between text-muted-foreground">
            <span>Delivery Charge</span><span>{formatPrice(order.deliveryCharge)}</span>
          </div>
        )}
        <div className="flex justify-between font-bold text-base">
          <span>Total</span><span className="text-primary">{formatPrice(order.total)}</span>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 pt-2 text-muted-foreground">
          <span><span className="font-medium text-foreground">Type:</span> {order.deliveryType === "delivery" ? "Home Delivery" : "Pickup"}</span>
          <span><span className="font-medium text-foreground">Payment:</span> {paymentLabel(order.paymentMethod, order.deliveryType)}</span>
          <span><span className="font-medium text-foreground">Phone:</span> {order.phone}</span>
        </div>
        {order.deliveryType === "delivery" && order.address && (
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">Address:</span> {order.address} ({order.area})
          </p>
        )}
        {order.scheduledFor && (
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">Scheduled for:</span>{" "}
            {new Date(order.scheduledFor).toLocaleString()}
          </p>
        )}
        {order.orderNote && (
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">Note:</span> {order.orderNote}
          </p>
        )}
      </div>
    </div>
  );

  // Empty cart: show the persisted last-order receipt (refresh-safe)
  // instead of a dead end, when one exists.
  if (items.length === 0 && step !== "success") {
    return (
      <div className="min-h-screen bg-background flex flex-col">
        <Seo
          title="Your Cart — Belly Full"
          description="Your Belly Full cart — review your dishes and complete checkout for pickup or delivery in Kishoreganj."
          path="/checkout"
          noindex
        />
        <div className="print:hidden"><Header /></div>
        <main className="flex flex-1 items-start justify-center px-4 pb-16 pt-28">
          <div className="w-full max-w-2xl space-y-6">
            <div className="text-center">
              <ShoppingBag className="mx-auto mb-4 h-12 w-12 text-muted-foreground" aria-hidden="true" />
              <h1 className="font-display text-2xl font-bold mb-2">Your cart is empty</h1>
              <p className="mb-6 text-muted-foreground">Pick a few dishes from our menu to get started.</p>
              <Button className="h-11" onClick={() => navigate("/menu")}>
                <ArrowLeft className="w-4 h-4 mr-2" />
                Browse the Menu
              </Button>
            </div>
            {lastOrder && (
              <section aria-label="Your last order" className="space-y-3">
                <h2 className="font-semibold text-center">Your last order</h2>
                {receiptCard(lastOrder)}
                <div className="flex flex-col sm:flex-row gap-3 print:hidden">
                  {lastOrder.orderId && (
                    <Button asChild className="flex-1">
                      <Link to={`/track-order?id=${shortOrderId(lastOrder.orderId)}`}>Track this order</Link>
                    </Button>
                  )}
                  <Button variant="outline" className="flex-1" onClick={() => window.print()}>
                    <Printer className="w-4 h-4 mr-2" /> Print receipt
                  </Button>
                </div>
              </section>
            )}
          </div>
        </main>
        <div className="print:hidden"><Footer /></div>
      </div>
    );
  }

  const steps = [
    { key: "details", label: "Details" },
    { key: "payment", label: "Payment" },
    { key: "success", label: "Confirmed" },
  ] as const;
  const stepIndex = steps.findIndex((s) => s.key === step);
  const nextSteps = orderSummary ? getNextSteps(orderSummary) : [];

  return (
    <div className="min-h-screen bg-background">
      <Seo
        title={step === "success" ? "Order Confirmed — Belly Full" : "Checkout — Belly Full"}
        description="Review your order and complete checkout securely with bKash, Nagad or cash on delivery at Belly Full Kishoreganj."
        path="/checkout"
        ogTitle="Checkout — Belly Full"
        ogDescription="Complete your Belly Full order — pickup or delivery in Kishoreganj."
        noindex
      />
      <main className="max-w-2xl mx-auto p-4 py-8" id="checkout-main">
        <div className="flex items-center justify-between gap-3 flex-wrap mb-8 print:hidden">
          <div className="flex items-center gap-4">
            <Button variant="ghost" size="icon" onClick={goBack}
              aria-label={step === "payment" ? "Back to order details" : "Back to menu"}>
              <ArrowLeft className="w-5 h-5" />
            </Button>
            <h1 className="text-2xl font-bold">Checkout</h1>
          </div>
          {step !== "success" && (
            <Button onClick={() => navigate("/menu")} variant="outline"
              className="gap-2 rounded-full" aria-label="Continue shopping">
              <ShoppingBag className="w-4 h-4" />
              <span className="hidden sm:inline">Continue Shopping</span>
              <span className="sm:hidden">Shop More</span>
            </Button>
          )}
        </div>
        <h2 className="sr-only">Your order</h2>

        <ol className="flex items-center justify-center gap-2 mb-8 print:hidden" aria-label="Checkout progress">
          {steps.map((s, i) => (
            <li key={s.key} className="flex items-center"
              aria-current={step === s.key ? "step" : undefined}>
              <span className="flex flex-col items-center gap-1">
                <span aria-hidden="true" className={`w-8 h-8 rounded-full flex items-center justify-center text-sm font-medium ${
                  step === s.key ? "bg-primary text-primary-foreground"
                  : stepIndex > i ? "bg-primary/20 text-primary" : "bg-muted text-muted-foreground"
                }`}>{i + 1}</span>
                <span className={`text-xs ${step === s.key ? "font-semibold" : "text-muted-foreground"}`}>
                  {s.label}
                </span>
              </span>
              {i < 2 && <span aria-hidden="true" className={`w-12 h-0.5 mx-1 mb-5 ${stepIndex > i ? "bg-primary" : "bg-muted"}`} />}
            </li>
          ))}
        </ol>

        {step === "details" && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
            {(paymentState !== "ready" || deliveryState !== "ready") && (
              <div className="rounded-xl border p-4 text-sm space-y-2" role="status">
                {paymentState === "loading" || deliveryState === "loading" ? (
                  <p className="text-muted-foreground">Loading payment and delivery settings…</p>
                ) : (
                  <>
                    <p className="text-destructive flex items-center gap-2">
                      <AlertTriangle className="w-4 h-4" />
                      Could not load {paymentState === "error" ? "payment options" : "delivery settings"}.
                      Ordering is paused so you are not charged the wrong amount.
                    </p>
                    <Button variant="outline" size="sm" onClick={() => void fetchSettings()}>
                      <RefreshCw className="w-4 h-4 mr-2" /> Retry
                    </Button>
                  </>
                )}
              </div>
            )}

            <div className="bg-card rounded-xl p-4 border">
              <div className="flex justify-between items-center mb-4">
                <h2 className="font-semibold">Order Summary</h2>
                <Button variant="ghost" size="sm" onClick={() => setIsEditing(!isEditing)}
                  aria-pressed={isEditing}>
                  {isEditing ? "Done" : "Edit"}
                </Button>
              </div>
              <div className="space-y-3">
                {items.map((item) => (
                  <div key={item.id} className="flex justify-between items-center">
                    <div className="flex items-center gap-3 flex-1 min-w-0">
                      {sanitizeImageUrl(item.image_url) && (
                        <img
                          src={sanitizeImageUrl(item.image_url) ?? undefined}
                          alt={item.name}
                          className="w-12 h-12 object-cover rounded-lg"
                          loading="lazy" decoding="async"
                          onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }}
                        />
                      )}
                      <div className="min-w-0">
                        <p className="font-medium truncate">{item.name}</p>
                        <p className="text-sm text-muted-foreground">{formatPrice(item.price)} each</p>
                      </div>
                    </div>
                    {isEditing ? (
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="icon" className="h-11 w-11 shrink-0"
                          onClick={() => updateQuantity(item.id, item.quantity - 1)}
                          aria-label={`Decrease quantity of ${item.name}`}>
                          <Minus className="w-3 h-3" />
                        </Button>
                        <span className="w-8 text-center font-medium" aria-label={`Quantity ${item.quantity}`}>
                          {item.quantity}
                        </span>
                        <Button variant="outline" size="icon" className="h-11 w-11 shrink-0"
                          onClick={() => updateQuantity(item.id, Math.min(20, item.quantity + 1))}
                          disabled={item.quantity >= 20}
                          aria-label={`Increase quantity of ${item.name}`}>
                          <Plus className="w-3 h-3" />
                        </Button>
                        <Button variant="ghost" size="icon" className="h-11 w-11 text-destructive"
                          onClick={() => removeItem(item.id)}
                          aria-label={`Remove ${item.name} from cart`}>
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                    ) : (
                      <div className="text-right">
                        <p className="font-medium">{formatPrice(item.price * item.quantity)}</p>
                        <p className="text-sm text-muted-foreground">x{item.quantity}</p>
                      </div>
                    )}
                  </div>
                ))}

                <div className="border-t pt-3">
                  <Label htmlFor="couponCode" className="flex items-center gap-2 mb-2">
                    <Tag className="w-4 h-4" /> Coupon code (optional)
                  </Label>
                  <div className="flex gap-2">
                    <Input id="couponCode" value={couponInput}
                      onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
                      placeholder="e.g. WELCOME10" autoComplete="off"
                      disabled={!!appliedCoupon} className="uppercase" />
                    {appliedCoupon ? (
                      <Button type="button" variant="outline"
                        onClick={() => { setAppliedCoupon(null); setCouponInput(""); setCouponMessage(null); }}>
                        Remove
                      </Button>
                    ) : (
                      <Button type="button" variant="outline" onClick={() => void applyCoupon()}
                        disabled={couponBusy}>
                        {couponBusy ? "Checking…" : "Apply"}
                      </Button>
                    )}
                  </div>
                  {couponMessage && (
                    <p role="status" className={`text-sm mt-2 ${appliedCoupon ? "text-green-600" : "text-muted-foreground"}`}>
                      {couponMessage}
                    </p>
                  )}
                </div>

                <div className="border-t pt-3 space-y-2">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Subtotal</span><span>{formatPrice(totalAmount)}</span>
                  </div>
                  {discount > 0 && (
                    <div className="flex justify-between text-green-600">
                      <span>Discount ({appliedCoupon?.code})</span><span>-{formatPrice(discount)}</span>
                    </div>
                  )}
                  {deliveryType === "delivery" && (
                    <div className="flex justify-between text-muted-foreground">
                      <span>Delivery Charge</span><span>{formatPrice(deliveryCharge)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-lg">
                    <span>Total</span><span className="text-primary">{formatPrice(finalTotal)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-card rounded-xl p-4 border space-y-4">
              <h2 className="font-semibold" id="order-type-label">Order Type</h2>
              {!deliverySettings.enabled && deliveryState === "ready" && (
                <p className="text-sm text-amber-800 dark:text-amber-200 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 rounded-lg px-3 py-2">
                  Home delivery is currently unavailable — pickup only.
                </p>
              )}
              <div className="grid grid-cols-2 gap-4" role="radiogroup" aria-labelledby="order-type-label">
                <button type="button" role="radio" aria-checked={deliveryType === "pickup"}
                  onClick={() => setDeliveryType("pickup")}
                  className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                    deliveryType === "pickup" ? "border-primary bg-primary/5" : "border-muted hover:border-primary/50"
                  }`}>
                  <Store className="w-8 h-8 text-primary" aria-hidden="true" />
                  <span className="font-medium">Pickup</span>
                  <span className="text-xs text-muted-foreground">Collect from store</span>
                </button>
                <button type="button" role="radio" aria-checked={deliveryType === "delivery"}
                  onClick={() => setDeliveryType("delivery")}
                  disabled={!deliverySettings.enabled}
                  className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed ${
                    deliveryType === "delivery" ? "border-primary bg-primary/5" : "border-muted hover:border-primary/50"
                  }`}>
                  <Truck className="w-8 h-8 text-primary" aria-hidden="true" />
                  <span className="font-medium">Delivery</span>
                  <span className="text-xs text-muted-foreground">+{formatPrice(deliverySettings.delivery_charge)}</span>
                </button>
              </div>

              {deliveryType === "delivery" && (
                <div className="space-y-4 pt-4 border-t">
                  <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 rounded-lg p-3 text-sm">
                    <p className="text-amber-800 dark:text-amber-200 flex items-center gap-2">
                      <MapPin className="w-4 h-4" aria-hidden="true" />
                      <span>Home delivery available in <strong>{deliverySettings.delivery_areas.join(", ")}</strong></span>
                    </p>
                    <p className="text-amber-700 dark:text-amber-300 text-xs mt-1">
                      Minimum order: {formatPrice(deliverySettings.min_order_amount)}
                    </p>
                  </div>
                  <div>
                    <Label htmlFor="deliveryArea">Delivery Area *</Label>
                    <select id="deliveryArea" name="deliveryArea" value={formData.deliveryArea}
                      onChange={handleChange} {...fieldAria("deliveryArea")}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-base md:text-sm">
                      {deliverySettings.delivery_areas.map((area) => (
                        <option key={area} value={area}>{area}</option>
                      ))}
                    </select>
                    {fieldError("deliveryArea")}
                  </div>
                  <div>
                    <Label htmlFor="deliveryAddress">Delivery Address *</Label>
                    <Textarea id="deliveryAddress" name="deliveryAddress"
                      value={formData.deliveryAddress} onChange={handleChange}
                      placeholder={`Enter your full address in ${formData.deliveryArea}`}
                      rows={3} autoComplete="street-address" {...fieldAria("deliveryAddress")} />
                    {fieldError("deliveryAddress")}
                  </div>
                </div>
              )}

              <div className="space-y-3 pt-2">
                <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
                  <input type="checkbox" checked={scheduleLater}
                    onChange={(e) => setScheduleLater(e.target.checked)}
                    className="h-4 w-4" />
                  Schedule this order for later (preorder)
                </label>
                {scheduleLater && (
                  <div>
                    <Label htmlFor="scheduledFor">Date &amp; time *</Label>
                    <Input id="scheduledFor" name="scheduledFor" type="datetime-local"
                      value={formData.scheduledFor} onChange={handleChange}
                      min={scheduleMin} max={scheduleMax} {...fieldAria("scheduledFor")} />
                    {fieldError("scheduledFor")}
                    <p className="text-xs text-muted-foreground mt-1">
                      At least 15 minutes from now, up to 7 days ahead. We will confirm by phone.
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-card rounded-xl p-4 border space-y-4">
              <h2 className="font-semibold">Your Details</h2>
              <div className="space-y-4">
                <div>
                  <input type="text" name="company_website" tabIndex={-1} autoComplete="off" aria-hidden="true"
                    className="absolute -left-[9999px] h-px w-px opacity-0"
                    onChange={(e) => { honeypotRef.current = e.target.value; }} />
                  <Label htmlFor="fullName">Full Name *</Label>
                  <Input id="fullName" name="fullName" value={formData.fullName}
                    onChange={handleChange} placeholder="Enter your full name"
                    autoComplete="name" required {...fieldAria("fullName")} />
                  {fieldError("fullName")}
                </div>
                <div>
                  <Label htmlFor="phone">Mobile Number *</Label>
                  <Input id="phone" name="phone" type="tel" value={formData.phone}
                    onChange={handleChange} placeholder="01XXXXXXXXX"
                    autoComplete="tel" inputMode="tel" required {...fieldAria("phone")} />
                  {fieldError("phone")}
                </div>
                <div>
                  <Label htmlFor="email">Email (Optional)</Label>
                  <Input id="email" name="email" type="email" value={formData.email}
                    onChange={handleChange} placeholder="your@email.com"
                    autoComplete="email" inputMode="email" {...fieldAria("email")} />
                  {fieldError("email")}
                </div>
                <div>
                  <Label htmlFor="orderNote">Order Note / Cooking Instruction (Optional)</Label>
                  <Textarea id="orderNote" name="orderNote" value={formData.orderNote}
                    onChange={handleChange} rows={2} maxLength={500}
                    placeholder="e.g. Less spicy, no onion, extra sauce…" {...fieldAria("orderNote")} />
                  {fieldError("orderNote")}
                </div>
              </div>
            </div>

            <div className="bg-card rounded-xl p-4 border space-y-4">
              <h2 className="font-semibold" id="payment-method-label">Payment Method</h2>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" role="radiogroup"
                aria-labelledby="payment-method-label">
                <button type="button" role="radio" aria-checked={paymentMethod === "bkash"}
                  onClick={() => setPaymentMethod("bkash")}
                  disabled={paymentState !== "ready" || !paymentSettings.bkash_number}
                  className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed ${
                    paymentMethod === "bkash" ? "border-pink-500 bg-pink-50 dark:bg-pink-950/30" : "border-muted hover:border-pink-300"
                  }`}>
                  <BkashLogo className="w-12 h-12" />
                  <span className="text-sm font-medium text-pink-600">bKash</span>
                </button>
                <button type="button" role="radio" aria-checked={paymentMethod === "nagad"}
                  onClick={() => setPaymentMethod("nagad")}
                  disabled={paymentState !== "ready" || !paymentSettings.nagad_number}
                  className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed ${
                    paymentMethod === "nagad" ? "border-orange-500 bg-orange-50 dark:bg-orange-950/30" : "border-muted hover:border-orange-300"
                  }`}>
                  <NagadLogo className="w-12 h-12" />
                  <span className="text-sm font-medium text-orange-600">Nagad</span>
                </button>
                {paymentState === "ready" && isCashAvailable(paymentSettings.cod_enabled, deliveryType) && (
                  <button type="button" role="radio" aria-checked={paymentMethod === "cod"}
                    onClick={() => setPaymentMethod("cod")}
                    className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                      paymentMethod === "cod" ? "border-green-500 bg-green-50 dark:bg-green-950/30" : "border-muted hover:border-green-300"
                    }`}>
                    <CashOnDeliveryIcon className="w-12 h-12" />
                    <span className="text-sm font-medium text-green-600">{cashShortLabel(deliveryType)}</span>
                  </button>
                )}
                <button type="button" role="radio" aria-checked={paymentMethod === "whatsapp"}
                  onClick={() => setPaymentMethod("whatsapp")}
                  className={`p-4 rounded-xl border-2 transition-all flex flex-col items-center gap-2 ${
                    paymentMethod === "whatsapp" ? "border-[#25D366] bg-[#25D366]/10 dark:bg-[#25D366]/20" : "border-muted hover:border-[#25D366]/50"
                  }`}>
                  <WhatsAppLogo className="w-12 h-12" />
                  <span className="text-sm font-medium text-[#25D366]">WhatsApp</span>
                </button>
              </div>
              {paymentMethod === "cod" && (
                <p className="text-sm text-muted-foreground text-center">{cashHint(deliveryType)}</p>
              )}
              {paymentState === "ready" && !paymentSettings.bkash_number && !paymentSettings.nagad_number && (
                <p className="text-sm text-center text-destructive bg-destructive/10 rounded-lg px-3 py-2">
                  bKash/Nagad payment is currently unavailable. Please choose another payment method.
                </p>
              )}
              {paymentMethod === "whatsapp" && (
                <p className="text-sm text-muted-foreground text-center">
                  We'll save your order and open WhatsApp so you can send the details directly to us.
                </p>
              )}
            </div>

            {!canSubmitNow && (
              <p className="text-sm text-center text-destructive bg-destructive/10 rounded-lg px-3 py-2">
                We're closed right now. {closedNotice} Your cart is saved for later —
                or schedule this order for a future time above.
              </p>
            )}
            {scheduledValid && !canOrder && (
              <p className="text-sm text-center text-muted-foreground bg-muted rounded-lg px-3 py-2">
                We're closed now, but this scheduled order will be saved for{" "}
                {new Date(formData.scheduledFor).toLocaleString()}.
              </p>
            )}

            <Button className="w-full" size="lg"
              disabled={!canSubmitNow || !settingsReady || !paymentMethod || isSubmitting}
              onClick={handleContinue}>
              {!settingsReady
                ? "Loading checkout…"
                : !canSubmitNow
                ? "Ordering closed"
                : paymentMethod === "cod"
                ? (isSubmitting ? "Placing order…" : "Place Order")
                : paymentMethod === "whatsapp"
                ? (isSubmitting ? "Sending…" : "Send Order via WhatsApp")
                : "Continue to Payment"}
            </Button>
          </motion.div>
        )}

        {step === "payment" && paymentMethod && paymentMethod !== "cod" && paymentMethod !== "whatsapp" && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
            <div className={`rounded-xl p-6 ${paymentMethod === "bkash" ? "bg-pink-50 dark:bg-pink-950/30 border-pink-200" : "bg-orange-50 dark:bg-orange-950/30 border-orange-200"} border`}>
              <div className="flex items-center gap-3 mb-4">
                {paymentMethod === "bkash" ? <BkashLogo className="w-10 h-10" /> : <NagadLogo className="w-10 h-10" />}
                <h2 className="text-xl font-bold">
                  {paymentMethod === "bkash" ? "bKash" : "Nagad"} Payment
                </h2>
              </div>
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Send Money to</p>
                  <div className="flex items-center gap-2">
                    <span className="text-2xl font-bold font-mono">
                      {paymentMethod === "bkash" ? paymentSettings.bkash_number : paymentSettings.nagad_number}
                    </span>
                    <Button variant="ghost" size="icon" className="h-11 w-11"
                      aria-label={`Copy ${paymentMethod === "bkash" ? "bKash" : "Nagad"} payment number`}
                      onClick={() => void copyText(
                        paymentMethod === "bkash" ? paymentSettings.bkash_number : paymentSettings.nagad_number,
                        "Payment number")}>
                      <Copy className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
                <div>
                  <p className="text-sm text-muted-foreground mb-1">Amount to Send</p>
                  <p className="flex items-center gap-2 text-3xl font-bold text-primary">
                    {formatPrice(finalTotal)}
                    <Button variant="ghost" size="icon" className="h-11 w-11"
                      aria-label={`Copy exact amount ${formatPrice(finalTotal)}`}
                      onClick={() => void copyText(String(finalTotal), "Amount")}>
                      <Copy className="w-4 h-4" />
                    </Button>
                  </p>
                </div>
                <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 rounded-lg p-3 text-sm" role="alert">
                  <p className="text-amber-900 dark:text-amber-100 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                    <span>
                      Send <strong>exactly {formatPrice(finalTotal)}</strong>. If you send a
                      different amount, we cannot verify your payment automatically and your
                      order may be delayed or cancelled.
                    </span>
                  </p>
                </div>
                <div className="bg-background/50 rounded-lg p-4 text-sm">
                  <p className="font-medium mb-2">Instructions:</p>
                  <ol className="list-decimal list-inside space-y-1 text-muted-foreground">
                    <li>Open your {paymentMethod === "bkash" ? "bKash" : "Nagad"} app</li>
                    <li>Go to "Send Money"</li>
                    <li>Enter the number above</li>
                    <li>Enter amount: {formatPrice(finalTotal)} (exact)</li>
                    <li>Complete the payment</li>
                    <li>Enter the Transaction ID and your sender number below</li>
                  </ol>
                </div>
              </div>
            </div>

            <div className="bg-card rounded-xl p-6 border space-y-4">
              <h2 className="text-lg font-semibold">Verify Payment</h2>
              <div className="space-y-4">
                <div>
                  <Label htmlFor="transactionId">Transaction ID *</Label>
                  <Input id="transactionId" name="transactionId" value={formData.transactionId}
                    onChange={handleChange} placeholder="Enter Transaction ID from SMS"
                    autoComplete="off" required {...fieldAria("transactionId")} />
                  {fieldError("transactionId")}
                </div>
                <div>
                  <Label htmlFor="senderPhone">Sender Mobile Number *</Label>
                  <Input id="senderPhone" name="senderPhone" type="tel" value={formData.senderPhone}
                    onChange={handleChange} placeholder="Number you sent from (01XXXXXXXXX)"
                    autoComplete="tel" inputMode="tel" required {...fieldAria("senderPhone")} />
                  {fieldError("senderPhone")}
                  <p className="text-xs text-muted-foreground mt-1">
                    Required so we can match your exact-amount payment.
                  </p>
                </div>
              </div>
            </div>

            <div className="flex gap-4">
              <Button variant="outline" className="flex-1" onClick={() => setStep("details")}>
                Back
              </Button>
              <Button className="flex-1" onClick={() => void submitOrder(paymentMethod)}
                disabled={!canSubmitNow || !settingsReady || isSubmitting}>
                {isSubmitting ? "Submitting…" : "Submit Order"}
              </Button>
            </div>
          </motion.div>
        )}

        {step === "success" && orderSummary && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            className="space-y-6 py-6" aria-live="polite">
            <div className="text-center space-y-3">
              <div className="w-20 h-20 bg-green-100 dark:bg-green-950/50 rounded-full flex items-center justify-center mx-auto">
                <CheckCircle className="w-10 h-10 text-green-600" aria-hidden="true" />
              </div>
              <h2 className="text-2xl font-bold">Thank you, {orderSummary.customerName.split(" ")[0]}!</h2>
              <p className="text-muted-foreground max-w-md mx-auto">
                Your order has been saved. Keep your Order ID for tracking and any questions.
              </p>
            </div>

            {receiptCard(orderSummary)}

            <div className="bg-card rounded-xl border p-4 sm:p-5 print:hidden">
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
              {whatsappUrl && (
                <Button onClick={() => window.open(whatsappUrl, "_blank")} className="w-full mt-4" variant="outline">
                  {orderSummary.paymentMethod === "whatsapp"
                    ? "Open WhatsApp Again"
                    : "Send order details on WhatsApp"}
                </Button>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-3 print:hidden">
              {orderSummary.orderId && (
                <Button asChild className="flex-1">
                  <Link to={`/track-order?id=${shortOrderId(orderSummary.orderId)}`}>Track Order</Link>
                </Button>
              )}
              <Button variant="outline" className="flex-1" onClick={() => window.print()}>
                <Printer className="w-4 h-4 mr-2" /> Print Receipt
              </Button>
              <Button onClick={() => navigate("/menu")} variant="outline" className="flex-1">
                Continue Shopping
              </Button>
            </div>
          </motion.div>
        )}

        {step === "success" && !orderSummary && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }}
            className="text-center space-y-6 py-12">
            <div className="w-20 h-20 bg-green-100 dark:bg-green-950/50 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle className="w-10 h-10 text-green-600" aria-hidden="true" />
            </div>
            <h2 className="text-2xl font-bold">Order Placed Successfully!</h2>
            <Button onClick={() => navigate("/")}>Back to Home</Button>
          </motion.div>
        )}
      </main>
    </div>
  );
};

export default Checkout;
