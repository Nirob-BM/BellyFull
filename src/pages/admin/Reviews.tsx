import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import ConfirmDialog from "@/components/admin/ConfirmDialog";

interface Review { id: string; user_name: string; rating: number; comment: string | null; is_approved: boolean; created_at: string; }

const Reviews = () => {
  const [reviews, setReviews] = useState<Review[]>([]);
  const [reviewToDelete, setReviewToDelete] = useState<Review | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const { toast } = useToast();
  const load = async () => {
    const { data, error } = await supabase.from("reviews").select("*").order("created_at", { ascending: false });
    if (error) toast({ title: "Could not load reviews", variant: "destructive" });
    else setReviews(data || []);
  };
  useEffect(() => { load(); }, []);
  const setApproved = async (id: string, value: boolean) => {
    const { error } = await supabase.from("reviews").update({ is_approved: value }).eq("id", id);
    if (error) toast({ title: "Update failed", variant: "destructive" }); else load();
  };
  const remove = async () => {
    if (!reviewToDelete) return;
    setIsDeleting(true);
    const { error } = await supabase.from("reviews").delete().eq("id", reviewToDelete.id);
    setIsDeleting(false);
    if (error) toast({ title: "Delete failed", variant: "destructive" });
    else { setReviewToDelete(null); load(); }
  };
  return (
    <div className="p-6 space-y-4">
      <h1 className="text-2xl font-bold">Reviews <span className="ml-2 align-middle rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">{reviews.length}</span></h1>
      <p className="text-muted-foreground">New reviews stay hidden until you approve them.</p>
      {reviews.length === 0 && <p>No reviews yet.</p>}
      {reviews.map((r) => (
        <div key={r.id} className="border rounded-lg p-4 space-y-2">
          <div className="flex justify-between"><strong>{r.user_name}</strong>
            <span>{r.is_approved ? "Approved" : "Pending"} · {"★".repeat(Math.min(5, Math.max(0, Math.round(r.rating) || 0)))}</span></div>
          {r.comment && <p>{r.comment}</p>}
          <div className="flex gap-2">
            {!r.is_approved && <Button size="sm" onClick={() => setApproved(r.id, true)}>Approve</Button>}
            {r.is_approved && <Button size="sm" variant="outline" onClick={() => setApproved(r.id, false)}>Hide</Button>}
            <Button size="sm" variant="destructive" onClick={() => setReviewToDelete(r)}>Delete</Button>
          </div>
        </div>
      ))}
      <ConfirmDialog
        open={reviewToDelete !== null}
        onOpenChange={(o) => !o && setReviewToDelete(null)}
        title={reviewToDelete ? `Delete ${reviewToDelete.user_name}'s review?` : "Delete review?"}
        description={
          reviewToDelete
            ? `This permanently deletes the ${reviewToDelete.rating}-star review by ${reviewToDelete.user_name}${reviewToDelete.comment ? ` ("${reviewToDelete.comment.slice(0, 80)}")` : ""} and cannot be undone. Use Hide instead if you may want it back.`
            : "This action cannot be undone."
        }
        loading={isDeleting}
        onConfirm={remove}
      />
    </div>
  );
};
export default Reviews;
