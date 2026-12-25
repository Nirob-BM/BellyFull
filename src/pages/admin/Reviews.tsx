import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

interface Review { id: string; user_name: string; rating: number; comment: string | null; is_approved: boolean; created_at: string; }

const Reviews = () => {
  const [reviews, setReviews] = useState<Review[]>([]);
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
  const remove = async (id: string) => {
    const { error } = await supabase.from("reviews").delete().eq("id", id);
    if (error) toast({ title: "Delete failed", variant: "destructive" }); else load();
  };
  return (
    <div className="p-6 space-y-4">
      <h1 className="text-2xl font-bold">Reviews</h1>
      <p className="text-muted-foreground">New reviews stay hidden until you approve them.</p>
      {reviews.length === 0 && <p>No reviews yet.</p>}
      {reviews.map((r) => (
        <div key={r.id} className="border rounded-lg p-4 space-y-2">
          <div className="flex justify-between"><strong>{r.user_name}</strong>
            <span>{r.is_approved ? "Approved" : "Pending"} · {"★".repeat(r.rating)}</span></div>
          {r.comment && <p>{r.comment}</p>}
          <div className="flex gap-2">
            {!r.is_approved && <Button size="sm" onClick={() => setApproved(r.id, true)}>Approve</Button>}
            {r.is_approved && <Button size="sm" variant="outline" onClick={() => setApproved(r.id, false)}>Hide</Button>}
            <Button size="sm" variant="destructive" onClick={() => remove(r.id)}>Delete</Button>
          </div>
        </div>
      ))}
    </div>
  );
};
export default Reviews;
