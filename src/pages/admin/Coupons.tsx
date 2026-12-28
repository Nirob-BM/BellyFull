import { useCallback, useEffect, useState } from "react";
import { Tag, Trash2, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { formatPrice } from "@/lib/checkout";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { validateCouponForm } from "@/lib/adminData";

interface Coupon {
  id: string;
  code: string;
  discount_type: string;
  discount_value: number;
  min_subtotal: number;
  max_discount: number | null;
  is_active: boolean;
  expires_at: string | null;
  usage_limit: number | null;
  used_count: number;
}

const emptyForm = {
  code: "", discountType: "percent", discountValue: "10",
  minSubtotal: "0", maxDiscount: "", expiresAt: "", usageLimit: "",
};
// datetime-local value in Asia/Dhaka wall time from a stored instant.
const toDhakaLocalInput = (iso: string) =>
  new Date(new Date(iso).getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 16);

const Coupons = () => {
  const { toast } = useToast();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState<Coupon | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [editing, setEditing] = useState<Coupon | null>(null);

  const fetchCoupons = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase
      .from("coupons").select("*").order("created_at", { ascending: false });
    setLoading(false);
    if (error) {
      setLoadError(
        "Coupons table not found yet. Run the checkout SQL " +
        "(20261226170000_checkout_all.sql) in Lovable, then reload this page.");
      return;
    }
    setLoadError(null);
    setCoupons((data || []) as Coupon[]);
  }, []);

  useEffect(() => { void fetchCoupons(); }, [fetchCoupons]);

  const startEdit = (coupon: Coupon) => {
    setEditing(coupon);
    setForm({
      code: coupon.code,
      discountType: coupon.discount_type,
      discountValue: String(coupon.discount_value),
      minSubtotal: String(coupon.min_subtotal ?? 0),
      maxDiscount: coupon.max_discount ? String(coupon.max_discount) : "",
      expiresAt: coupon.expires_at ? toDhakaLocalInput(coupon.expires_at) : "",
      usageLimit: coupon.usage_limit ? String(coupon.usage_limit) : "",
    });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const cancelEdit = () => { setEditing(null); setForm(emptyForm); };

  const createCoupon = async () => {
    if (saving) return; // double-submit guard
    // Expiry is entered as Asia/Dhaka wall time, wherever the admin is.
    const result = validateCouponForm({
      ...form,
      expiresAt: form.expiresAt ? `${form.expiresAt}:00+06:00` : "",
    });
    if (!result.ok) {
      toast({ title: result.title, description: result.description, variant: "destructive" });
      return;
    }
    if (editing && result.payload.usage_limit !== null
      && result.payload.usage_limit < editing.used_count) {
      toast({ title: "Usage limit too low",
        description: `This coupon was already used ${editing.used_count} time(s); the limit cannot be below that.`,
        variant: "destructive" });
      return;
    }
    setSaving(true);
    // Edit updates in place: used_count and is_active are preserved.
    const { data: saved, error } = editing
      ? await supabase.from("coupons").update(result.payload).eq("id", editing.id).select("id")
      : await supabase.from("coupons").insert(result.payload).select("id");
    setSaving(false);
    if (error || !saved || saved.length === 0) {
      toast({
        title: editing ? "Could not save coupon" : "Could not create coupon",
        description: !error
          ? "Coupon not found (already deleted?) — nothing was changed."
          : error.message.toLowerCase().includes("duplicate")
            ? "That code already exists." : error.message,
        variant: "destructive",
      });
      return;
    }
    toast({ title: editing ? "Coupon updated" : "Coupon created", description: result.payload.code });
    cancelEdit();
    void fetchCoupons();
  };

  const toggleActive = async (coupon: Coupon) => {
    const { data: updated, error } = await supabase.from("coupons")
      .update({ is_active: !coupon.is_active }).eq("id", coupon.id).select("id");
    if (error || !updated || updated.length === 0) {
      toast({ title: "Error", description: "Could not update coupon", variant: "destructive" });
      return;
    }
    setCoupons((cur) => cur.map((c) => c.id === coupon.id ? { ...c, is_active: !c.is_active } : c));
  };

  const deleteCoupon = async () => {
    if (!toDelete) return;
    const { data: deleted, error } = await supabase.from("coupons").delete().eq("id", toDelete.id).select("id");
    if (error || !deleted || deleted.length === 0) {
      toast({ title: "Error", description: "Could not delete coupon", variant: "destructive" });
      return;
    }
    setCoupons((cur) => cur.filter((c) => c.id !== toDelete.id));
    setToDelete(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <Tag className="w-6 h-6" aria-hidden="true" /> Coupons
        </h1>
        <p className="text-sm text-muted-foreground">
          Customers enter the code at checkout. Discount is calculated and
          enforced by the server; a coupon is consumed only when an order succeeds.
        </p>
      </div>

      {loadError && (
        <p role="alert" className="text-sm text-destructive bg-destructive/10 rounded-lg px-3 py-2">
          {loadError}
        </p>
      )}

      <div className="bg-card border rounded-xl p-4 space-y-4">
        <h2 className="font-semibold">{editing ? `Edit coupon ${editing.code} (used ${editing.used_count}× — count is kept)` : "Create coupon"}</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <Label htmlFor="coupon-code">Code *</Label>
            <Input id="coupon-code" value={form.code}
              onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
              placeholder="WELCOME10" className="uppercase" />
          </div>
          <div>
            <Label htmlFor="coupon-type">Discount type</Label>
            <select id="coupon-type" value={form.discountType}
              onChange={(e) => setForm({ ...form, discountType: e.target.value })}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
              <option value="percent">Percent (%)</option>
              <option value="fixed">Fixed amount (৳)</option>
            </select>
          </div>
          <div>
            <Label htmlFor="coupon-value">Discount value *</Label>
            <Input id="coupon-value" type="number" min="1" value={form.discountValue}
              onChange={(e) => setForm({ ...form, discountValue: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="coupon-min">Minimum subtotal (৳)</Label>
            <Input id="coupon-min" type="number" min="0" value={form.minSubtotal}
              onChange={(e) => setForm({ ...form, minSubtotal: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="coupon-max">Max discount cap (৳, optional)</Label>
            <Input id="coupon-max" type="number" min="1" value={form.maxDiscount}
              onChange={(e) => setForm({ ...form, maxDiscount: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="coupon-limit">Usage limit (optional)</Label>
            <Input id="coupon-limit" type="number" min="1" value={form.usageLimit}
              onChange={(e) => setForm({ ...form, usageLimit: e.target.value })} />
          </div>
          <div>
            <Label htmlFor="coupon-expires">Expires at, Asia/Dhaka (optional)</Label>
            <Input id="coupon-expires" type="datetime-local" value={form.expiresAt}
              onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void createCoupon()} disabled={saving || !!loadError}>
            {saving ? "Saving…" : editing ? "Save Changes" : "Create Coupon"}
          </Button>
          {editing && (
            <Button variant="outline" onClick={cancelEdit} disabled={saving}>
              <X className="w-4 h-4 mr-1" /> Cancel edit
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <p className="text-muted-foreground">Loading coupons…</p>
      ) : coupons.length === 0 && !loadError ? (
        <p className="text-muted-foreground">No coupons yet. Create your first one above.</p>
      ) : (
        <div className="grid gap-3">
          {coupons.map((coupon) => (
            <div key={coupon.id} className="bg-card border rounded-xl p-4 flex flex-wrap items-center gap-3">
              <div className="flex-1 min-w-40">
                <p className="font-mono font-bold">{coupon.code}</p>
                <p className="text-sm text-muted-foreground">
                  {coupon.discount_type === "percent"
                    ? `${coupon.discount_value}% off`
                    : `${formatPrice(coupon.discount_value)} off`}
                  {coupon.min_subtotal > 0 && ` · min ${formatPrice(coupon.min_subtotal)}`}
                  {coupon.max_discount && ` · cap ${formatPrice(coupon.max_discount)}`}
                  {` · used ${coupon.used_count}${coupon.usage_limit ? `/${coupon.usage_limit}` : ""}`}
                  {coupon.expires_at && ` · expires ${new Date(coupon.expires_at).toLocaleString("en-BD", { timeZone: "Asia/Dhaka" })} (Dhaka)`}
                </p>
              </div>
              <Badge variant={coupon.is_active ? "default" : "outline"}>
                {coupon.is_active ? "Active" : "Inactive"}
              </Badge>
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={coupon.is_active}
                  onCheckedChange={() => void toggleActive(coupon)}
                  aria-label={`${coupon.is_active ? "Deactivate" : "Activate"} coupon ${coupon.code}`} />
                Active
              </label>
              <Button variant="outline" size="sm" className="min-h-11"
                aria-label={`Edit coupon ${coupon.code}`}
                onClick={() => startEdit(coupon)}>
                <Pencil className="w-4 h-4 mr-1" /> Edit
              </Button>
              <Button variant="ghost" size="icon" className="text-destructive"
                aria-label={`Delete coupon ${coupon.code}`}
                onClick={() => setToDelete(coupon)}>
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        open={!!toDelete}
        onOpenChange={(open) => { if (!open) setToDelete(null); }}
        title={`Delete coupon ${toDelete?.code ?? ""}?`}
        description={`Customers will no longer be able to use this code and its used count (${toDelete?.used_count ?? 0}) is lost. Past orders keep their discount record. To fix a typo, use Edit instead.`}
        confirmLabel="Delete"
        onConfirm={deleteCoupon}
      />
    </div>
  );
};

export default Coupons;
