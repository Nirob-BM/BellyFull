import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Mail, Phone, Calendar, Check, Trash2, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { ToastAction } from '@/components/ui/toast';
import { runActiveQuery, softDeleteRow, restoreRow, withDeletedFilter, SOFT_DELETE_SQL_HINT, type SoftDeleteClient } from '@/lib/softDelete';
import { formatDhakaDateTime } from '@/lib/adminRemaining';
import { escapeIlikeTerm } from '@/lib/adminValidation';

interface ContactSubmission {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  message: string;
  is_read: boolean | null;
  created_at: string;
}

const PAGE_SIZE = 25;

const Contacts = () => {
  const [submissions, setSubmissions] = useState<ContactSubmission[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [filterUnread, setFilterUnread] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const nextOffset = useRef(0);
  // Sequence guard: only the newest fetch may write state, so a slow
  // earlier search can never overwrite a newer one (and no fetch is
  // silently dropped while another is in flight).
  const fetchSeq = useRef(0);
  const { toast } = useToast();

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    void fetchSubmissions();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDeleted, debouncedSearch, filterUnread]);

  const fetchSubmissions = async (append = false) => {
    const seq = ++fetchSeq.current;
    if (append) setIsLoadingMore(true);
    else setIsLoading(true);
    const offset = append ? nextOffset.current : 0;
    // Search + unread filter run on the server, so they cover every
    // message — not just the 25 rows already loaded.
    const term = escapeIlikeTerm(debouncedSearch);
    const { data, error } = await runActiveQuery((apply) => {
      let q = supabase
        .from('contact_submissions')
        .select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });
      if (term) {
        q = q.or(
          `name.ilike.%${term}%,email.ilike.%${term}%,message.ilike.%${term}%,phone.ilike.%${term}%`,
        );
      }
      if (filterUnread) q = q.eq('is_read', false);
      return (apply ? withDeletedFilter(q, showDeleted ? 'deleted' : 'active') : q)
        .range(offset, offset + PAGE_SIZE - 1);
    });
    if (seq !== fetchSeq.current) return; // superseded by a newer fetch

    if (error) {
      toast({ title: 'Error', description: 'Failed to fetch submissions', variant: 'destructive' });
    } else {
      const page = data || [];
      setSubmissions((cur) => (append ? [...cur, ...page.filter((r) => !cur.some((c) => c.id === r.id))] : page));
      nextOffset.current = offset + page.length;
      setHasMore(page.length === PAGE_SIZE);
    }
    setIsLoading(false);
    setIsLoadingMore(false);
  };

  const markAsRead = async (id: string) => {
    const { data: updated, error } = await supabase.from('contact_submissions').update({ is_read: true }).eq('id', id).select('id');
    if (error || !updated || updated.length === 0) {
      toast({ title: 'Error', description: error ? 'Failed to update' : 'Message not found — nothing was changed.', variant: 'destructive' });
    } else {
      setSubmissions((cur) =>
        filterUnread
          ? cur.filter((r) => r.id !== id)
          : cur.map((r) => (r.id === id ? { ...r, is_read: true } : r)),
      );
    }
  };

  const restoreSubmission = async (id: string) => {
    const { ok, error } = await restoreRow(supabase as unknown as SoftDeleteClient, 'contact_submissions', id);
    toast(ok ? { title: 'Message restored' } : { title: 'Restore failed', description: error?.message, variant: 'destructive' });
    if (ok) void fetchSubmissions();
  };

  const deleteSubmission = async () => {
    if (!deleteId) return;
    const id = deleteId;
    setIsDeleting(true);
    const outcome = await softDeleteRow(supabase as unknown as SoftDeleteClient, 'contact_submissions', id);
    setIsDeleting(false);
    if (!outcome.ok) {
      toast({ title: 'Error', description: `Failed to delete: ${outcome.error.message || outcome.error.code || 'unknown error'}`, variant: 'destructive' });
      return;
    }
    setSubmissions((cur) => cur.filter((r) => r.id !== id));
    nextOffset.current = Math.max(0, nextOffset.current - 1);
    setDeleteId(null);
    if (outcome.mode === 'soft') {
      toast({
        title: 'Message deleted',
        description: 'Moved to Deleted — you can restore it anytime.',
        action: (
          <ToastAction altText="Undo delete" onClick={() => void restoreSubmission(id)}>
            Undo
          </ToastAction>
        ),
      });
    } else {
      toast({ title: 'Message permanently deleted', description: SOFT_DELETE_SQL_HINT, variant: 'destructive' });
    }
  };

  // Already filtered server-side (search + unread + deleted view).
  const filteredSubmissions = submissions;

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-foreground">Contact Submissions <span className="ml-2 align-middle rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">{submissions.length}</span></h1>
        <p className="text-muted-foreground">View and manage customer inquiries</p>
      </div>

      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label="Search contact messages"
            placeholder="Search messages..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-11 pl-9"
          />
        </div>
        <Button className="h-10" variant={showDeleted ? 'default' : 'outline'} aria-pressed={showDeleted}
          onClick={() => setShowDeleted(!showDeleted)}>
          {showDeleted ? 'Showing Deleted' : 'Deleted'}
        </Button>
        <Button className="h-10" variant={filterUnread ? 'default' : 'outline'} aria-pressed={filterUnread} onClick={() => setFilterUnread(!filterUnread)}>
          {filterUnread ? 'Showing Unread' : 'Show Unread Only'}
        </Button>
      </div>

      {isLoading ? (
        <div className="text-center py-12">Loading...</div>
      ) : filteredSubmissions.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">No messages found</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {filteredSubmissions.map((sub, index) => (
            <motion.div
              key={sub.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(index, 10) * 0.05 }}
            >
              <Card className={!sub.is_read ? 'border-secondary bg-secondary/5' : ''}>
                <CardContent className="p-4 sm:p-6">
                  <div className="flex flex-col lg:flex-row lg:items-start gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-3 mb-2">
                        <h3 className="font-semibold text-lg text-foreground break-words">{sub.name}</h3>
                        {!sub.is_read && <Badge className="bg-secondary text-secondary-foreground">New</Badge>}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground mb-3">
                        <div className="flex min-w-0 items-center gap-1">
                          <Mail className="h-4 w-4 shrink-0" />
                          <a href={`mailto:${sub.email}`} className="break-all hover:text-primary">{sub.email}</a>
                        </div>
                        {sub.phone && (
                          <div className="flex items-center gap-1">
                            <Phone className="h-4 w-4" />
                            <a href={`tel:${sub.phone}`} className="hover:text-primary">{sub.phone}</a>
                          </div>
                        )}
                        <div className="flex items-center gap-1">
                          <Calendar className="h-4 w-4" />
                          {formatDhakaDateTime(sub.created_at)}
                        </div>
                      </div>

                      <p className="text-foreground whitespace-pre-wrap break-words">{sub.message}</p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {!sub.is_read && (
                        <Button className="h-10" variant="outline" onClick={() => markAsRead(sub.id)}>
                          <Check className="h-4 w-4 mr-1" /> Mark Read
                        </Button>
                      )}
                      {showDeleted ? (
                        <Button className="h-10" variant="outline" onClick={() => void restoreSubmission(sub.id)}>
                          Restore
                        </Button>
                      ) : (
                        <Button
                          variant="ghost"
                          className="h-10 w-10 p-0 text-destructive"
                          aria-label="Delete message"
                          onClick={() => setDeleteId(sub.id)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </div>
      )}

      {!isLoading && hasMore && (
        <div className="flex justify-center">
          <Button variant="outline" className="h-10" disabled={isLoadingMore} onClick={() => void fetchSubmissions(true)}>
            {isLoadingMore ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title={(() => { const m = submissions.find((x) => x.id === deleteId); return m ? `Delete ${m.name}'s message?` : 'Delete this message?'; })()}
        description={(() => { const m = submissions.find((x) => x.id === deleteId); return m ? `This moves the message from ${m.name} (${m.email}) to Deleted; it can be restored from the Deleted view.` : 'This action cannot be undone.'; })()}
        loading={isDeleting}
        onConfirm={deleteSubmission}
      />
    </div>
  );
};

export default Contacts;
