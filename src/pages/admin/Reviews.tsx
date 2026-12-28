import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import ConfirmDialog from "@/components/admin/ConfirmDialog";
import { ToastAction } from "@/components/ui/toast";
import { runActiveQuery, softDeleteRow, restoreRow, withDeletedFilter, SOFT_DELETE_SQL_HINT, type SoftDeleteClient } from "@/lib/softDelete";
import { formatDhakaDate } from "@/lib/adminRemaining";

interface Review { id: string; user_name: string; rating: number; comment: string | null; is_approved: boolean; created_at: string; }

const Reviews = () => {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewToDelete, setReviewToDelete] = useState<Review | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const { toast } = useToast();
  const load = async (deleted = showDeleted) => {
    const { data, error } = await runActiveQuery((apply) => {
      const q = supabase.from("reviews").select("*").order("created_at", { ascending: false });
      return apply ? withDeletedFilter(q, deleted ? "deleted" : "active") : q;
    });
    if (error) toast({ title: "Could not load reviews", variant: "destructive" });
    else setReviews(data || []);
  };
  useEffect(() => { load(showDeleted); }, [showDeleted]); // eslint-disable-line react-hooks/exhaustive-deps
  const setApproved = async (id: string, value: boolean) => {
    const { data: updated, error } = await supabase.from("reviews").update({ is_approved: value }).eq("id", id).select("id");
    if (error || !updated || updated.length === 0) toast({ title: "Update failed", description: error ? undefined : "Review not found — nothing was changed.", variant: "destructive" });
    load();
  };
  const restore = async (id: string) => {
    const { ok, error } = await restoreRow(supabase as unknown as SoftDeleteClient, "reviews", id);
    toast(ok ? { title: "Review restored" } : { title: "Restore failed", description: error?.message, variant: "destructive" });
    if (ok) load();
  };
  const remove = async () => {
    if (!reviewToDelete) return;
    const id = reviewToDelete.id;
    setIsDeleting(true);
    const outcome = await softDeleteRow(supabase as unknown as SoftDeleteClient, "reviews", id);
    setIsDeleting(false);
    if (!outcome.ok) { toast({ title: "Delete failed", description: outcome.error.message || outcome.error.code, variant: "destructive" }); return; }
    setReviewToDelete(null);
    load();
    if (outcome.mode === "soft") {
      toast({
        title: "Review deleted",
        description: "Moved to Deleted — you can restore it anytime.",
        action: (
          <ToastAction altText="Undo delete" onClick={() => void restore(id)}>
            Undo
          </ToastAction>
        ),
      });
    } else {
      toast({ title: "Review permanently deleted", description: SOFT_DELETE_SQL_HINT, variant: "destructive" });
    }
  };
  return (
    <div className="p-6 space-y-4">
      <h1 className="text-2xl font-bold">Reviews <span className="ml-2 align-middle rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">{reviews.length}</span></h1>
      <p className="text-muted-foreground">New reviews stay hidden until you approve them.</p>
      <Button variant={showDeleted ? "default" : "outline"} aria-pressed={showDeleted}
        onClick={() => setShowDeleted(!showDeleted)}>
        {showDeleted ? "Showing Deleted" : "Deleted"}
      </Button>
      {reviews.length === 0 && <p>{showDeleted ? "No deleted reviews." : "No reviews yet."}</p>}
      {reviews.map((r) => (
        <div key={r.id} className="border rounded-lg p-4 space-y-2">
          <div className="flex justify-between"><strong>{r.user_name}</strong>
            <span>{r.is_approved ? "Approved" : "Pending"} ·{" "}
              <span role="img" aria-label={`${Math.min(5, Math.max(0, Math.round(r.rating) || 0))} out of 5 stars`}>
                {"★".repeat(Math.min(5, Math.max(0, Math.round(r.rating) || 0)))}
              </span>{" "}· {formatDhakaDate(r.created_at)}</span></div>
          {r.comment && <p>{r.comment}</p>}
          <div className="flex gap-2">
            {showDeleted ? (
              <Button size="sm" variant="outline" onClick={() => void restore(r.id)}>Restore</Button>
            ) : (
              <>
                {!r.is_approved && <Button size="sm" onClick={() => setApproved(r.id, true)}>Approve</Button>}
                {r.is_approved && <Button size="sm" variant="outline" onClick={() => setApproved(r.id, false)}>Hide</Button>}
                <Button size="sm" variant="destructive" onClick={() => setReviewToDelete(r)}>Delete</Button>
              </>
            )}
          </div>
        </div>
      ))}
      <ConfirmDialog
        open={reviewToDelete !== null}
        onOpenChange={(o) => !o && setReviewToDelete(null)}
        title={reviewToDelete ? `Delete ${reviewToDelete.user_name}'s review?` : "Delete review?"}
        description={
          reviewToDelete
            ? `This moves the ${reviewToDelete.rating}-star review by ${reviewToDelete.user_name}${reviewToDelete.comment ? ` ("${reviewToDelete.comment.slice(0, 80)}")` : ""} to Deleted; it can be restored from the Deleted view.`
            : "This action cannot be undone."
        }
        loading={isDeleting}
        onConfirm={remove}
      />
    </div>
  );
};
export default Reviews;
