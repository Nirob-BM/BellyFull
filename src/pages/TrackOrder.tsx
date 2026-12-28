import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Phone, MessageCircle, Search, CheckCircle, XCircle, RefreshCw } from "lucide-react";
import Header from "@/components/Header";
import Seo from "@/components/Seo";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RESTAURANT_PHONE_DISPLAY, RESTAURANT_PHONE_TEL, WHATSAPP_NUMBER } from "@/lib/siteConfig";
import { supabase } from "@/integrations/supabase/client";
import { callOptionalRpc } from "@/lib/optionalRpc";
import {
  normalizeBdPhone, formatPrice, shortOrderId, isMissingRpcError,
  TRACKING_STEPS, trackingStepIndex,
} from "@/lib/checkout";

interface TrackedOrder {
  order_id: string;
  order_status: string;
  created_at: string;
  scheduled_for?: string | null;
  total_amount: number;
  discount_amount?: number;
  payment_method: string;
  delivery_type: string;
  items: { name: string; price: number; quantity: number }[];
}

const STATUS_LABELS: Record<string, string> = {
  pending: "Order received — waiting for confirmation",
  approved: "Confirmed",
  preparing: "Preparing your food",
  ready_for_pickup: "Ready for pickup",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  rejected: "Cancelled / rejected — please contact us",
};

const TrackOrder = () => {
  const [searchParams] = useSearchParams();
  const [orderId, setOrderId] = useState(searchParams.get("id") || "");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [order, setOrder] = useState<TrackedOrder | null>(null);
  const [notActive, setNotActive] = useState(false);
  const [fieldError, setFieldError] = useState<"orderId" | "phone" | null>(null);
  const [lastChecked, setLastChecked] = useState<Date | null>(null);
  const lookupRef = useRef<() => Promise<void>>(async () => {});

  const lookup = useCallback(async (isRefresh = false) => {
    setError(null);
    setFieldError(null);
    if (!isRefresh) setOrder(null);
    if (!orderId.trim()) {
      setFieldError("orderId");
      setError("Enter your Order ID from the confirmation page.");
      return;
    }
    if (!normalizeBdPhone(phone)) {
      setFieldError("phone");
      setError("Enter the mobile number you ordered with (e.g. 01712345678).");
      return;
    }
    setBusy(true);
    const { data, error: rpcError } = await callOptionalRpc("track_order", {
      _order_id: orderId.trim(),
      _phone: normalizeBdPhone(phone) || phone,
    });
    setBusy(false);
    if (rpcError) {
      if (isMissingRpcError(rpcError)) {
        setNotActive(true);
        setError("Online tracking is not active yet. Call or WhatsApp us with your Order ID and phone number.");
      } else {
        setError("Could not check your order right now. Please try again or contact us.");
      }
      return;
    }
    const result = data as ({ found?: boolean } & Partial<TrackedOrder>) | null;
    if (!result?.found) {
      setError("No order found for that Order ID and phone number. Please check both and try again.");
      return;
    }
    setOrder(result as TrackedOrder);
    setLastChecked(new Date());
  }, [orderId, phone]);

  useEffect(() => {
    lookupRef.current = () => lookup(true);
  }, [lookup]);

  // Auto-refresh a live order every 30s while the tab is visible;
  // terminal states (delivered/rejected) stop polling.
  const orderStatus = order?.order_status;
  useEffect(() => {
    if (!orderStatus || orderStatus === "delivered" || orderStatus === "rejected") return;
    const timer = window.setInterval(() => {
      if (!document.hidden) void lookupRef.current();
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [orderStatus]);

  const stepIndex = order ? trackingStepIndex(order.order_status) : -1;

  return (
    <div className="min-h-screen bg-background">
      <Seo
        title="Track Your Order — Belly Full"
        description="Track your Belly Full order with your Order ID and mobile number."
        path="/track-order"
        noindex
      />
      <Header />
      <main className="container py-28 max-w-2xl">
        <h1 className="font-display text-3xl font-bold mb-4 text-center">Track your order</h1>
        <p className="text-muted-foreground mb-8 text-center">
          Enter the Order ID from your confirmation page and the mobile number
          you ordered with. Delivery within Kishoreganj usually takes 30–45
          minutes after confirmation.
        </p>

        <form
          className="bg-card border rounded-xl p-4 sm:p-6 space-y-4"
          onSubmit={(e) => { e.preventDefault(); void lookup(); }}
        >
          <div>
            <Label htmlFor="trackOrderId">Order ID *</Label>
            <Input id="trackOrderId" value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              placeholder="e.g. A1B2C3D4" autoComplete="off"
              aria-invalid={fieldError === "orderId" ? true : undefined}
              aria-describedby={fieldError === "orderId" ? "track-error" : undefined} />
          </div>
          <div>
            <Label htmlFor="trackPhone">Mobile Number *</Label>
            <Input id="trackPhone" type="tel" value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01XXXXXXXXX" autoComplete="tel" inputMode="tel"
              aria-invalid={fieldError === "phone" ? true : undefined}
              aria-describedby={fieldError === "phone" ? "track-error" : undefined} />
          </div>
          {error && <p id="track-error" role="alert" className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            <Search className="h-4 w-4 mr-2" aria-hidden="true" />
            {busy ? "Checking…" : "Track Order"}
          </Button>
        </form>

        {order && (
          <section aria-live="polite" className="bg-card border rounded-xl p-4 sm:p-6 mt-6 space-y-5">
            <div className="flex flex-wrap justify-between gap-2">
              <div>
                <p className="text-xs text-muted-foreground">Order ID</p>
                <p className="font-mono font-bold text-lg">{shortOrderId(order.order_id)}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-muted-foreground">Total</p>
                <p className="font-bold text-lg text-primary">{formatPrice(Number(order.total_amount))}</p>
              </div>
            </div>
            <p className="font-medium flex items-center gap-2">
              {order.order_status === "rejected"
                ? <XCircle className="w-5 h-5 text-destructive" aria-hidden="true" />
                : <CheckCircle className="w-5 h-5 text-green-600" aria-hidden="true" />}
              {STATUS_LABELS[order.order_status] || order.order_status}
            </p>
            {order.scheduled_for && (
              <p className="text-sm text-muted-foreground">
                Scheduled for {new Date(order.scheduled_for).toLocaleString()}
              </p>
            )}
            {stepIndex >= 0 && (
              <ol className="flex items-start" aria-label="Order progress">
                {TRACKING_STEPS.map((s, i) => (
                  <li key={s.key} className="flex-1 flex flex-col items-center text-center relative"
                    aria-current={i === stepIndex ? "step" : undefined}>
                    {i > 0 && (
                      <span aria-hidden="true"
                        className={`absolute top-3 right-1/2 w-full h-0.5 ${i <= stepIndex ? "bg-primary" : "bg-muted"}`} />
                    )}
                    <span aria-hidden="true"
                      className={`relative z-10 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${
                        i <= stepIndex ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"
                      }`}>{i + 1}</span>
                    <span className={`mt-1 text-[11px] leading-tight ${i === stepIndex ? "font-semibold" : "text-muted-foreground"}`}>
                      {s.label}
                    </span>
                  </li>
                ))}
              </ol>
            )}
            <ul className="space-y-2 border-t pt-4">
              {(order.items || []).map((item, i) => (
                <li key={i} className="flex justify-between text-sm">
                  <span>{item.name} <span className="text-muted-foreground">× {item.quantity}</span></span>
                  <span className="font-medium">{formatPrice(item.price * item.quantity)}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-muted-foreground" role="status">
                {lastChecked
                  ? `Last checked ${lastChecked.toLocaleTimeString("en-GB", { timeZone: "Asia/Dhaka" })}`
                  : ""}
                {order.order_status !== "delivered" && order.order_status !== "rejected"
                  ? " · updates automatically"
                  : ""}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="min-h-11"
                disabled={busy}
                onClick={() => void lookup(true)}
              >
                <RefreshCw className={`mr-2 h-4 w-4 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
                Refresh status
              </Button>
            </div>
            <p className="text-sm text-muted-foreground">
              Ordered on {new Date(order.created_at).toLocaleString("en-GB", { timeZone: "Asia/Dhaka" })} ·{" "}
              {order.delivery_type === "delivery" ? "Home Delivery" : "Pickup"} ·{" "}
              <span className="capitalize">{order.payment_method}</span>
            </p>
          </section>
        )}

        <div className="flex flex-wrap justify-center gap-3 mt-8">
          <Button asChild><a href={`tel:${RESTAURANT_PHONE_TEL}`}><Phone className="h-4 w-4 mr-2" aria-hidden="true" />{RESTAURANT_PHONE_DISPLAY}</a></Button>
          <Button asChild variant="outline">
            <a href={`https://wa.me/${WHATSAPP_NUMBER}?text=${encodeURIComponent(
              `Hello Belly Full! I want an update on my order${orderId.trim() ? ` ${orderId.trim().toUpperCase()}` : ""}.`)}`}
              target="_blank" rel="noopener noreferrer">
              <MessageCircle className="h-4 w-4 mr-2" aria-hidden="true" />WhatsApp us
            </a>
          </Button>
          <Button asChild variant="ghost"><Link to="/menu">Back to menu</Link></Button>
        </div>
        {notActive && (
          <p className="text-center text-sm text-muted-foreground mt-4">
            Online tracking will appear here once it is switched on — your Order ID still works by phone/WhatsApp.
          </p>
        )}
      </main>
      <Footer />
    </div>
  );
};
export default TrackOrder;
