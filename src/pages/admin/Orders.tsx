import { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { motion, AnimatePresence } from "framer-motion";
import {
  Package,
  Clock,
  CheckCircle,
  XCircle,
  Copy,
  Phone,
  Mail,
  Eye,
  Search,
  RefreshCw,
  Trash2,
  Download,
  Printer,
  FileSpreadsheet,
  FileText,
  FileJson,
  ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PillButton } from "@/components/ui/animated-pill";
import { ExpandingSearch } from "@/components/ui/expanding-search";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { buildInvoiceHtml, formatDhakaDateTime } from "@/lib/adminRemaining";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { exportOrdersToCSV, exportOrdersToPDF, exportOrdersToJSON } from "@/lib/exportOrders";
import { escapeIlikeTerm } from "@/lib/adminValidation";
import { parseOrderItems } from "@/lib/adminData";
import { nextOrderStatus, type OrderStatus } from "@/lib/orderWorkflow";
import { shortOrderId, formatPrice } from "@/lib/checkout";
import { ToastAction } from "@/components/ui/toast";
import {
  runActiveQuery, softDeleteRow, restoreRow, withDeletedFilter,
  SOFT_DELETE_SQL_HINT, type SoftDeleteClient,
} from "@/lib/softDelete";

const PAGE_SIZE = 25;
const EXPORT_CAP = 1000;

interface OrderItem {
  id: string;
  name: string;
  price: number;
  quantity: number;
  image_url?: string | null;
}

interface Order {
  id: string;
  user_name: string;
  user_phone: string;
  user_email: string | null;
  product_details: OrderItem[];
  total_amount: number;
  payment_method: string;
  transaction_id: string;
  sender_phone: string | null;
  order_status: OrderStatus;
  delivery_type: string;
  delivery_address: string | null;
  delivery_area: string | null;
  rejection_reason: string | null;
  screenshot_url: string | null;
  created_at: string;
  // Checkout A-F columns; optional until the checkout SQL is run.
  order_note?: string | null;
  scheduled_for?: string | null;
  coupon_code?: string | null;
  discount_amount?: number | null;
  payment_verified?: boolean | null;
  payment_verified_at?: string | null;
}

const safeScreenshotUrl = (url: string | null): string | null => {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch { return null; }
};

const nextStatus = (order: Order): OrderStatus | null =>
  nextOrderStatus(order.order_status, order.delivery_type);
const Orders = () => {
  const { toast } = useToast();
  const [page, setPage] = useState(0);
  const [hasNext, setHasNext] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchParams] = useSearchParams();
  const [searchQuery, setSearchQuery] = useState(() => searchParams.get("q") || "");
  const [statusFilter, setStatusFilter] = useState<string>(() => searchParams.get("status") || "all");
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  const [showRejectDialog, setShowRejectDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [orderToDelete, setOrderToDelete] = useState<Order | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const [isUpdating, setIsUpdating] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [totalCount, setTotalCount] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);

  // Search/filter run on the server, so they cover every order — not just
  // the 25 rows on the current page.
  const buildQuery = useCallback(
    (withCount: boolean, deletedMode: "active" | "deleted" | null) => {
      let query = supabase
        .from("orders")
        .select("*", withCount ? { count: "exact" } : undefined)
        .order("created_at", { ascending: false })
        .order("id", { ascending: false });
      if (deletedMode) query = withDeletedFilter(query, deletedMode);
      if (statusFilter === "active") {
        query = query.not("order_status", "in", '("delivered","rejected")');
      } else if (statusFilter !== "all") {
        query = query.eq("order_status", statusFilter as Order["order_status"]);
      }
      const term = escapeIlikeTerm(debouncedSearch);
      if (term) {
        query = query.or(
          `user_name.ilike.%${term}%,user_phone.ilike.%${term}%,transaction_id.ilike.%${term}%`,
        );
      }
      return query;
    },
    [debouncedSearch, statusFilter],
  );

  const fetchOrders = useCallback(async () => {
    setIsLoading(true);
    const [{ data, error, count }, pending] = await Promise.all([
      runActiveQuery((apply) =>
        buildQuery(true, apply ? (showDeleted ? "deleted" : "active") : null)
          .range(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE - 1)),
      runActiveQuery((apply) => {
        const q = supabase.from("orders").select("id", { count: "exact", head: true }).eq("order_status", "pending");
        return apply ? withDeletedFilter(q, "active") : q;
      }),
    ]);

    if (error) {
      toast({ title: "Error", description: "Failed to fetch orders", variant: "destructive" });
    } else {
      // product_details is untrusted JSON shape-wise: parse defensively
      // so a malformed/legacy row can never crash the list or details.
      const typedOrders = (data || []).map((order) => ({
        ...order,
        product_details: parseOrderItems(order.product_details),
      })) as Order[];
      setOrders(typedOrders);
      setTotalCount(count || 0);
      setHasNext((count || 0) > (page + 1) * PAGE_SIZE);
    }
    if (!pending.error) setPendingCount(pending.count || 0);
    setIsLoading(false);
    // toast identity changes every render; including it would refetch in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildQuery, page, showDeleted]);

  // Topbar search / bell land here with ?q= / ?status= — apply them.
  const paramQ = searchParams.get("q");
  const paramStatus = searchParams.get("status");
  useEffect(() => {
    if (paramQ !== null) setSearchQuery(paramQ);
    if (paramStatus !== null) { setStatusFilter(paramStatus); setPage(0); }
  }, [paramQ, paramStatus]);

  // Debounce typing, then search from the first page.
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    void fetchOrders();
  }, [fetchOrders]);

  const fetchOrdersRef = useRef(fetchOrders);
  fetchOrdersRef.current = fetchOrders;
  useEffect(() => {
    const channel = supabase
      .channel("orders-realtime")
      .on("postgres_changes", { event: "*", schema: "public", table: "orders" }, () => {
        void fetchOrdersRef.current();
      })
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, []);

  // Export every order matching the current search/filter (capped), not
  // just the visible page.
  const exportMatching = async (kind: "csv" | "pdf" | "json") => {
    setIsExporting(true);
    const { data, error } = await runActiveQuery((apply) =>
      buildQuery(false, apply ? "active" : null).range(0, EXPORT_CAP - 1));
    setIsExporting(false);
    if (error || !data) {
      toast({ title: "Export failed", description: "Could not load orders for export", variant: "destructive" });
      return;
    }
    const rows = data.map((order) => ({
      ...order,
      product_details: parseOrderItems(order.product_details),
    })) as unknown as Parameters<typeof exportOrdersToCSV>[0];
    try {
      if (kind === "csv") exportOrdersToCSV(rows);
      else if (kind === "pdf") await exportOrdersToPDF(rows);
      else exportOrdersToJSON(rows);
    } catch {
      toast({ title: "Export failed", description: "Could not generate the export file. Check your connection and try again.", variant: "destructive" });
      return;
    }
    toast({
      title: "Exported",
      description:
        totalCount > EXPORT_CAP
          ? `${EXPORT_CAP} of ${totalCount} matching orders exported (cap). Narrow the search/filter for the rest.`
          : `${data.length} matching order(s) exported`,
    });
  };

  const sendNotification = async (order: Order, status: "approved" | "rejected", reason?: string) => {
    try {
      const { error } = await supabase.functions.invoke("send-notification", {
        body: {
          type: "order",
          action: status,
          details: {
            orderId: order.id,
            rejectionReason: reason,
          },
        },
      });
      if (error) throw error;
    } catch (error) {
      toast({
        title: "Status saved, but the customer email failed",
        className: "border-warning bg-warning/15 text-foreground",
      });
    }
  };

  const updateOrderStatus = async (orderId: string, status: Order["order_status"], reason?: string) => {
    const order = orders.find((o) => o.id === orderId) ?? selectedOrder;
    // Payment gate (also enforced by a DB trigger): a bKash/Nagad order
    // cannot move past pending until the exact amount is verified.
    // COD / WhatsApp orders are exempt.
    const gatedStatuses = ["approved", "preparing", "ready_for_pickup", "out_for_delivery", "delivered"];
    if (
      order &&
      (order.payment_method === "bkash" || order.payment_method === "nagad") &&
      !order.payment_verified &&
      gatedStatuses.includes(status)
    ) {
      toast({
        title: "Verify payment first",
        description: `Match the exact amount ${formatPrice(order.total_amount)} in your ${order.payment_method} statement, mark payment verified, then move this order.`,
        variant: "destructive",
      });
      return;
    }
    setIsUpdating(true);

    const { error } = await supabase
      .from("orders")
      .update({
        order_status: status,
        rejection_reason: reason || null,
      })
      .eq("id", orderId);

    if (error) {
      toast({
        title: "Error",
        description: error.message?.includes("payment_not_verified")
          ? "Payment is not verified yet — verify the exact bKash/Nagad amount first."
          : "Failed to update order",
        variant: "destructive",
      });
    } else {
      toast({
        title: "Order status saved",
        description: `Order has been ${status}`,
      });

      // Send email notification
      setOrders((current) =>
        current.map((o) =>
          o.id === orderId ? { ...o, order_status: status, rejection_reason: reason || null } : o,
        ),
      );
      if (order && (status === "approved" || status === "rejected")) {
        void sendNotification(order, status, reason);
      }

      setSelectedOrder(null);
      setShowRejectDialog(false);
      setRejectionReason("");
    }
    setIsUpdating(false);
  };

  // bKash/Nagad exact-amount verification checklist flag. Until the
  // checkout SQL adds payment_verified, the update fails gracefully.
  const togglePaymentVerified = async (order: Order) => {
    const next = !order.payment_verified;
    const { error } = await supabase
      .from("orders")
      .update({
        payment_verified: next,
        payment_verified_at: next ? new Date().toISOString() : null,
      })
      .eq("id", order.id);
    if (error) {
      toast({
        title: "Could not save verification",
        description: error.message?.includes("payment_not_verified")
          ? "This order has already moved past pending, so payment verification cannot be removed."
          : "Run the checkout SQL (20261226170000_checkout_all.sql) first, then try again.",
        variant: "destructive",
      });
      return;
    }
    setOrders((current) =>
      current.map((o) => (o.id === order.id ? { ...o, payment_verified: next } : o)),
    );
    setSelectedOrder((current) =>
      current && current.id === order.id ? { ...current, payment_verified: next } : current,
    );
    toast({
      title: next ? "Payment marked verified" : "Payment verification removed",
      description: next
        ? `Exact amount ${formatPrice(order.total_amount)} matched for order ${shortOrderId(order.id)}.`
        : undefined,
    });
  };

  const printInvoice = (order: Order) => {
    const win = window.open("", "_blank", "width=800,height=900");
    if (!win) {
      toast({ title: "Popup blocked", description: "Allow popups for this site to print the invoice.", variant: "destructive" });
      return;
    }
    win.document.write(buildInvoiceHtml(order));
    win.document.close();
    win.focus();
    win.print();
  };

  const copyToClipboard = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: "Copied!", description: `${label} copied to clipboard` });
  };

  const restoreOrder = async (orderId: string) => {
    const { ok, error } = await restoreRow(supabase as unknown as SoftDeleteClient, "orders", orderId);
    toast(ok
      ? { title: "Order restored" }
      : { title: "Restore failed", description: error?.message, variant: "destructive" });
    if (ok) void fetchOrders();
  };

  const deleteOrder = async (orderId: string) => {
    setIsUpdating(true);
    const outcome = await softDeleteRow(supabase as unknown as SoftDeleteClient, "orders", orderId);
    setIsUpdating(false);
    if (!outcome.ok) {
      toast({ title: "Error", description: `Failed to delete order: ${outcome.error.message || outcome.error.code || "unknown error"}`, variant: "destructive" });
      return;
    }
    setShowDeleteDialog(false);
    setOrderToDelete(null);
    void fetchOrders();
    if (outcome.mode === "soft") {
      toast({
        title: "Order deleted",
        description: "Moved to Deleted — you can restore it anytime.",
        action: (
          <ToastAction altText="Undo delete" onClick={() => void restoreOrder(orderId)}>
            Undo
          </ToastAction>
        ),
      });
    } else {
      toast({ title: "Order permanently deleted", description: SOFT_DELETE_SQL_HINT, variant: "destructive" });
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return (
          <Badge className="bg-warning/15 text-warning hover:bg-warning/25">
            <Clock className="w-3 h-3 mr-1" /> Pending
          </Badge>
        );
      case "approved":
        return (
          <Badge className="bg-success/15 text-success hover:bg-success/25">
            <CheckCircle className="w-3 h-3 mr-1" /> Approved
          </Badge>
        );
      case "rejected":
        return (
          <Badge className="bg-destructive/15 text-destructive hover:bg-destructive/25">
            <XCircle className="w-3 h-3 mr-1" /> Rejected
          </Badge>
        );
      default:
        return <Badge className="bg-info/15 text-info">{status.replace(/_/g, " ")}</Badge>;
    }
  };

  const filteredOrders = orders;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Package className="w-6 h-6" />
            Orders
            <span className="rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">{totalCount}</span>
            {pendingCount > 0 && <Badge className="bg-warning/15 text-warning">{pendingCount} pending</Badge>}
          </h1>
          <p className="text-muted-foreground">Manage customer orders</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant={showDeleted ? "default" : "outline"}
            aria-pressed={showDeleted}
            onClick={() => { setShowDeleted(!showDeleted); setPage(0); }}
          >
            <Trash2 className="w-4 h-4 mr-2" />
            {showDeleted ? "Showing Deleted" : "Deleted"}
          </Button>
          <Button variant="outline" onClick={fetchOrders} disabled={isLoading}>
            <RefreshCw className={`w-4 h-4 mr-2 ${isLoading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={totalCount === 0 || isExporting}>
                <Download className="w-4 h-4 mr-2" />
                Export
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                onClick={() => void exportMatching("csv")}
              >
                <FileSpreadsheet className="w-4 h-4 mr-2" />
                Export as CSV
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => void exportMatching("pdf")}
              >
                <FileText className="w-4 h-4 mr-2" />
                Export as PDF
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => void exportMatching("json")}
              >
                <FileJson className="w-4 h-4 mr-2" />
                Export as JSON
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-4">
        <div className="relative w-full">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Search orders by name, phone, or transaction ID"
            placeholder="Search by name, phone, or transaction ID..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-10 w-full h-11"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {[
            "all",
            "active",
            "pending",
            "approved",
            "preparing",
            "out_for_delivery",
            "ready_for_pickup",
            "delivered",
            "rejected",
          ].map((status) => (
            <PillButton key={status} active={statusFilter === status} layoutId="orders-status-pill" onClick={() => { setStatusFilter(status); setPage(0); }}>
              {status.replace(/_/g, " ")}
            </PillButton>
          ))}
        </div>
      </div>

      {/* Orders List */}
      {isLoading ? (
        <div className="text-center py-12 text-muted-foreground">Loading orders...</div>
      ) : filteredOrders.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground">No orders found</div>
      ) : (
        <div className="grid gap-4">
          <AnimatePresence>
            {filteredOrders.map((order, index) => (
              <motion.div
                key={order.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                transition={{ delay: index * 0.05 }}
                className="bg-card border rounded-xl p-4 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-4">
                    <div
                      className={`w-12 h-12 rounded-full flex items-center justify-center ${
                        order.payment_method === "bkash"
                          ? "bg-pink-100 text-pink-600"
                          : "bg-orange-100 text-orange-600"
                      }`}
                    >
                      <span className="font-bold text-sm">
                        {order.payment_method === "bkash" ? "bK" : "N"}
                      </span>
                    </div>
                    <div>
                      <h3 className="font-semibold">{order.user_name}</h3>
                      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Phone className="w-3 h-3" />
                          {order.user_phone}
                        </span>
                        {order.user_email && (
                          <span className="flex items-center gap-1">
                            <Mail className="w-3 h-3" />
                            {order.user_email}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {getStatusBadge(order.order_status)}
                    <span className="font-bold text-lg">৳{order.total_amount}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-sm">
                  <div className="flex items-center gap-2 bg-muted px-3 py-1.5 rounded-lg">
                    <span className="text-muted-foreground">TXN:</span>
                    <span className="font-mono font-medium">{order.transaction_id}</span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-11 w-11"
                      aria-label="Copy transaction ID"
                      title="Copy transaction ID"
                      onClick={() => copyToClipboard(order.transaction_id, "Transaction ID")}
                    >
                      <Copy className="w-3 h-3" />
                    </Button>
                  </div>
                  {safeScreenshotUrl(order.screenshot_url) && (
                    <a href={safeScreenshotUrl(order.screenshot_url)!} target="_blank" rel="noopener noreferrer"
                       className="inline-flex items-center gap-1 text-primary underline underline-offset-2">
                      <ImageIcon className="w-4 h-4" /> Payment screenshot
                    </a>
                  )}
                  <span className="text-muted-foreground">
                    {formatDhakaDateTime(order.created_at)}
                  </span>
                  <span className="font-mono text-muted-foreground">#{shortOrderId(order.id)}</span>
                  {order.scheduled_for && (
                    <Badge variant="outline">Scheduled: {formatDhakaDateTime(order.scheduled_for)}</Badge>
                  )}
                  {order.coupon_code && (
                    <Badge variant="outline">
                      {order.coupon_code} -{formatPrice(Number(order.discount_amount) || 0)}
                    </Badge>
                  )}
                  {(order.payment_method === "bkash" || order.payment_method === "nagad") && (
                    order.payment_verified
                      ? <Badge className="bg-success/15 text-success">Payment verified</Badge>
                      : <Badge variant="destructive">Verify exact amount {formatPrice(order.total_amount)}</Badge>
                  )}
                </div>
                {order.order_note && (
                  <p className="text-sm bg-muted rounded-lg px-3 py-2">
                    <span className="font-medium">Note:</span> {order.order_note}
                  </p>
                )}

                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={() => setSelectedOrder(order)}>
                    <Eye className="w-4 h-4 mr-1" />
                    View Details
                  </Button>
                  <Button variant="outline" size="sm" aria-label={`Print invoice for ${order.user_name}'s order`}
                    onClick={() => printInvoice(order)}>
                    <Printer className="w-4 h-4 mr-1" />
                    Print Invoice
                  </Button>
                  {nextStatus(order) && order.order_status !== "pending" && (
                    <Button
                      disabled={isUpdating}
                      onClick={() => updateOrderStatus(order.id, nextStatus(order)!)}
                    >
                      Next: {nextStatus(order)!.replace(/_/g, " ")}
                    </Button>
                  )}
                  {order.order_status === "pending" && (
                    <>
                      <Button
                        size="sm"
                        className="bg-success/15 text-success hover:bg-success/25"
                        onClick={() => updateOrderStatus(order.id, "approved")}
                        disabled={isUpdating}
                      >
                        <CheckCircle className="w-4 h-4 mr-1" />
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="destructive"
                        onClick={() => {
                          setSelectedOrder(order);
                          setShowRejectDialog(true);
                        }}
                        disabled={isUpdating}
                      >
                        <XCircle className="w-4 h-4 mr-1" />
                        Reject
                      </Button>
                    </>
                  )}
                  {showDeleted ? (
                    <Button size="sm" variant="outline" disabled={isUpdating}
                      onClick={() => void restoreOrder(order.id)}>
                      Restore
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="text-destructive hover:text-destructive hover:bg-destructive/10"
                      onClick={() => {
                        setOrderToDelete(order);
                        setShowDeleteDialog(true);
                      }}
                      disabled={isUpdating}
                    >
                      <Trash2 className="w-4 h-4 mr-1" />
                      Delete
                    </Button>
                  )}
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      {/* Order Details Dialog */}
      <Dialog open={!!selectedOrder && !showRejectDialog} onOpenChange={() => setSelectedOrder(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Order Details</DialogTitle>
          </DialogHeader>
          {selectedOrder && (
            <div className="space-y-4">
              <div className="flex justify-between items-center">
                <span className="text-muted-foreground">Status</span>
                {getStatusBadge(selectedOrder.order_status)}
              </div>

              <div className="bg-muted rounded-lg p-4 space-y-2">
                <h4 className="font-semibold">Customer</h4>
                <p>{selectedOrder.user_name}</p>
                <p className="text-sm text-muted-foreground">{selectedOrder.user_phone}</p>
                {selectedOrder.user_email && (
                  <p className="text-sm text-muted-foreground">{selectedOrder.user_email}</p>
                )}
              </div>

              <div className="bg-muted rounded-lg p-4 space-y-2">
                <h4 className="font-semibold">Payment</h4>
                <p className="capitalize">
                  {selectedOrder.delivery_type}: {selectedOrder.delivery_address || "Collect at restaurant"}{" "}
                  {selectedOrder.delivery_area}
                </p>
                <p className="capitalize h-10">{selectedOrder.payment_method}</p>
                <div className="flex items-center gap-2">
                  <span className="font-mono">{selectedOrder.transaction_id}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-11 w-11"
                    aria-label="Copy transaction ID"
                    title="Copy transaction ID"
                    onClick={() => copyToClipboard(selectedOrder.transaction_id, "Transaction ID")}
                  >
                    <Copy className="w-3 h-3" />
                  </Button>
                </div>
                {selectedOrder.sender_phone && (
                  <p className="text-sm text-muted-foreground">From: {selectedOrder.sender_phone}</p>
                )}
                {(selectedOrder.payment_method === "bkash" || selectedOrder.payment_method === "nagad") && (
                  <div className="space-y-2 pt-1">
                    <p className="text-sm">
                      {selectedOrder.payment_verified
                        ? "✅ Exact amount verified in wallet statement."
                        : `⚠️ Check wallet statement: exactly ${formatPrice(selectedOrder.total_amount)} from ${selectedOrder.sender_phone || "sender number missing"} with this Transaction ID.`}
                    </p>
                    <Button size="sm" variant={selectedOrder.payment_verified ? "outline" : "default"}
                      onClick={() => void togglePaymentVerified(selectedOrder)}>
                      {selectedOrder.payment_verified ? "Remove verification" : "Mark payment verified"}
                    </Button>
                  </div>
                )}
                {selectedOrder.coupon_code && (
                  <p className="text-sm text-muted-foreground">
                    Coupon {selectedOrder.coupon_code}: -{formatPrice(Number(selectedOrder.discount_amount) || 0)}
                  </p>
                )}
                {selectedOrder.scheduled_for && (
                  <p className="text-sm text-muted-foreground">
                    Scheduled for: {formatDhakaDateTime(selectedOrder.scheduled_for)} (Asia/Dhaka)
                  </p>
                )}
                {selectedOrder.order_note && (
                  <p className="text-sm"><span className="font-medium">Order note:</span> {selectedOrder.order_note}</p>
                )}
                {safeScreenshotUrl(selectedOrder.screenshot_url) ? (
                  <a href={safeScreenshotUrl(selectedOrder.screenshot_url)!} target="_blank" rel="noopener noreferrer" className="block">
                    <img src={safeScreenshotUrl(selectedOrder.screenshot_url)!} alt="Payment screenshot"
                         className="mt-2 max-h-64 w-auto rounded-lg border object-contain" loading="lazy" />
                    <span className="text-sm text-primary underline underline-offset-2">Open full screenshot</span>
                  </a>
                ) : (
                  <p className="text-sm text-muted-foreground">No payment screenshot</p>
                )}
              </div>

              <div className="bg-muted rounded-lg p-4 space-y-2">
                <h4 className="font-semibold">Items</h4>
                {selectedOrder.product_details.map((item, i) => (
                  <div key={i} className="flex justify-between">
                    <span>
                      {item.name} x{item.quantity}
                    </span>
                    <span>৳{item.price * item.quantity}</span>
                  </div>
                ))}
                <div className="border-t pt-2 flex justify-between font-bold">
                  <span>Total</span>
                  <span>৳{selectedOrder.total_amount}</span>
                </div>
              </div>

              {selectedOrder.rejection_reason && (
                <div className="bg-destructive/10 border border-destructive/25 rounded-lg p-4">
                  <h4 className="font-semibold text-destructive">Rejection Reason</h4>
                  <p className="text-sm">{selectedOrder.rejection_reason}</p>
                </div>
              )}

              <p className="text-sm text-muted-foreground">
                Ordered on {formatDhakaDateTime(selectedOrder.created_at)} (Asia/Dhaka)
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Reject Dialog */}
      <Dialog
        open={showRejectDialog}
        onOpenChange={(open) => {
          if (!open) {
            setShowRejectDialog(false);
            setRejectionReason("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Order</DialogTitle>
            <DialogDescription>Please provide a reason for rejecting this order.</DialogDescription>
          </DialogHeader>
          <Textarea
            placeholder="Enter rejection reason..."
            value={rejectionReason}
            onChange={(e) => setRejectionReason(e.target.value)}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowRejectDialog(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() =>
                selectedOrder && updateOrderStatus(selectedOrder.id, "rejected", rejectionReason)
              }
              disabled={isUpdating}
            >
              Reject Order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <div className="flex items-center justify-between gap-3">
        <Button variant="outline" disabled={page === 0 || isLoading} onClick={() => setPage((p) => p - 1)}>
          Prev
        </Button>
        <span className="text-sm text-muted-foreground">
          Page {page + 1} · {totalCount} order(s) match — search, filter and export cover all of them
        </span>
        <Button variant="outline" disabled={!hasNext || isLoading} onClick={() => setPage((p) => p + 1)}>
          Next
        </Button>
      </div>
      <ConfirmDialog
        open={showDeleteDialog}
        onOpenChange={setShowDeleteDialog}
        title={orderToDelete ? `Delete ${orderToDelete.user_name}'s order?` : "Delete order?"}
        description={
          orderToDelete
            ? `This moves the ৳${orderToDelete.total_amount} ${orderToDelete.order_status} order from ${orderToDelete.user_name} (${orderToDelete.user_phone}) to Deleted. It leaves lists, dashboard, customers and exports, and can be restored from the Deleted view.`
            : "This moves the order to Deleted; it can be restored from the Deleted view."
        }
        loading={isUpdating}
        onConfirm={() => { if (orderToDelete) void deleteOrder(orderToDelete.id); }}
      />
    </div>
  );
};

export default Orders;
