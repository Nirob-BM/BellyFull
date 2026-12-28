import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { CalendarDays, Check, X, Clock, Phone, Mail, Users, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PillButton } from '@/components/ui/animated-pill';
import { ExpandingSearch } from '@/components/ui/expanding-search';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { ToastAction } from '@/components/ui/toast';
import { runActiveQuery, softDeleteRow, restoreRow, withDeletedFilter, SOFT_DELETE_SQL_HINT, type SoftDeleteClient } from '@/lib/softDelete';
import { dhakaDayKey, formatDhakaDate, formatTime12, type ReservationTab } from '@/lib/adminRemaining';
import { escapeIlikeTerm } from '@/lib/adminValidation';

interface Reservation {
  id: string;
  name: string;
  email: string;
  phone: string;
  date: string;
  time: string;
  guests: number;
  special_requests: string | null;
  status: string;
  created_at: string;
}

const PAGE_SIZE = 25;

const Reservations = () => {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleted, setShowDeleted] = useState(false);
  const [tab, setTab] = useState<ReservationTab>('today');
  const [tabCounts, setTabCounts] = useState<Record<ReservationTab, number | null>>({ today: null, upcoming: null, past: null });
  const busyIds = useRef(new Set<string>());
  const nextOffset = useRef(0);
  // Sequence guard: only the newest fetch may write state (no dropped
  // fetches, no slow earlier search overwriting a newer one).
  const fetchSeq = useRef(0);
  const { toast } = useToast();

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  useEffect(() => {
    void fetchReservations();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDeleted, tab, debouncedSearch, statusFilter]);

  useEffect(() => {
    void fetchTabCounts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDeleted, tab, debouncedSearch, statusFilter]);

  // Keep list + tab counts fresh when another admin/device changes rows.
  useEffect(() => {
    const channel = supabase
      .channel('reservations-realtime')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reservations' }, () => {
        void fetchReservationsRef.current();
        void fetchTabCountsRef.current();
      })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, []);

  const fetchReservations = async (append = false) => {
    const seq = ++fetchSeq.current;
    if (append) setIsLoadingMore(true);
    else setIsLoading(true);
    const offset = append ? nextOffset.current : 0;
    // Newest dates first so upcoming bookings are always on the first page.
    const todayKey = dhakaDayKey(new Date());
    // Search + status filter run on the server (within the selected
    // Today/Upcoming/Past tab), covering every reservation — not just
    // the 25 rows already loaded.
    const term = escapeIlikeTerm(debouncedSearch);
    const { data, error } = await runActiveQuery((apply) => {
      let q = supabase.from('reservations').select('*');
      // Today/Upcoming/Past by Asia/Dhaka calendar day, filtered server-side.
      if (tab === 'today') q = q.eq('date', todayKey);
      else if (tab === 'upcoming') q = q.gt('date', todayKey);
      else q = q.lt('date', todayKey);
      if (statusFilter !== 'all') q = q.eq('status', statusFilter);
      if (term) {
        q = q.or(`name.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term}%`);
      }
      q = q
        .order('date', { ascending: tab !== 'past' })
        .order('time', { ascending: tab !== 'past' })
        .order('id', { ascending: true });
      return (apply ? withDeletedFilter(q, showDeleted ? 'deleted' : 'active') : q)
        .range(offset, offset + PAGE_SIZE - 1);
    });
    if (seq !== fetchSeq.current) return; // superseded by a newer fetch

    if (error) {
      toast({ title: 'Error', description: 'Failed to fetch reservations', variant: 'destructive' });
    } else {
      const page = data || [];
      setReservations((cur) => (append ? [...cur, ...page.filter((r) => !cur.some((c) => c.id === r.id))] : page));
      nextOffset.current = offset + page.length;
      setHasMore(page.length === PAGE_SIZE);
    }
    setIsLoading(false);
    setIsLoadingMore(false);
  };

  const fetchTabCounts = async () => {
    const todayKey = dhakaDayKey(new Date());
    const countFor = (t: ReservationTab) =>
      runActiveQuery((apply) => {
        let q = supabase.from('reservations').select('id', { count: 'exact', head: true });
        if (t === 'today') q = q.eq('date', todayKey);
        else if (t === 'upcoming') q = q.gt('date', todayKey);
        else q = q.lt('date', todayKey);
        return apply ? withDeletedFilter(q, showDeleted ? 'deleted' : 'active') : q;
      });
    const [today, upcoming, past] = await Promise.all([countFor('today'), countFor('upcoming'), countFor('past')]);
    setTabCounts({
      today: today.error ? null : today.count ?? 0,
      upcoming: upcoming.error ? null : upcoming.count ?? 0,
      past: past.error ? null : past.count ?? 0,
    });
  };

  const fetchReservationsRef = useRef(fetchReservations);
  fetchReservationsRef.current = fetchReservations;
  const fetchTabCountsRef = useRef(fetchTabCounts);
  fetchTabCountsRef.current = fetchTabCounts;

  const sendNotification = async (reservation: Reservation, status: string) => {
    const { error } = await supabase.functions.invoke('send-notification', {
      body: {
        type: 'reservation',
        action: status,
        details: {
          reservationId: reservation.id,
        },
      },
    });
    if (error) throw error;
  };

  const setBusyFor = (id: string, on: boolean) => {
    if (on) busyIds.current.add(id);
    else busyIds.current.delete(id);
    setBusy(new Set(busyIds.current));
  };

  const updateStatus = async (id: string, status: string) => {
    if (busyIds.current.has(id)) return;
    const reservation = reservations.find((r) => r.id === id);
    if (!reservation) return;
    setBusyFor(id, true);
    try {
      const { data: updated, error } = await supabase.from('reservations').update({ status }).eq('id', id).select('id');
      if (error || !updated || updated.length === 0) {
        toast({ title: 'Error', description: error ? 'Failed to update reservation' : 'Reservation not found (already deleted?) — nothing changed, no email sent.', variant: 'destructive' });
        void fetchReservations();
        void fetchTabCounts();
        return;
      }
      void fetchTabCounts();
      setReservations((cur) =>
        statusFilter !== 'all' && statusFilter !== status
          ? cur.filter((r) => r.id !== id)
          : cur.map((r) => (r.id === id ? { ...r, status } : r)),
      );
      setCancelId((cur) => (cur === id ? null : cur));
      toast({ title: 'Success', description: `Reservation ${status}` });

      if (status === 'confirmed' || status === 'cancelled') {
        try {
          await sendNotification(reservation, status);
        } catch {
          toast({
            title: 'Email not sent',
            description: 'Status saved, but the guest email failed.',
            variant: 'destructive',
          });
        }
      }
    } finally {
      setBusyFor(id, false);
    }
  };

  const restoreReservation = async (id: string) => {
    try {
      const { ok, error } = await restoreRow(supabase as unknown as SoftDeleteClient, 'reservations', id);
      toast(ok ? { title: 'Reservation restored' } : { title: 'Restore failed', description: error?.message, variant: 'destructive' });
      if (ok) { void fetchReservations(); void fetchTabCounts(); }
    } catch {
      toast({ title: 'Restore failed', description: 'Check your connection and try again.', variant: 'destructive' });
    }
  };

  const deleteReservation = async () => {
    if (!deleteId) return;
    const id = deleteId;
    setIsDeleting(true);
    let outcome;
    try {
      outcome = await softDeleteRow(supabase as unknown as SoftDeleteClient, 'reservations', id);
    } catch {
      setIsDeleting(false);
      toast({ title: 'Error', description: 'Failed to delete reservation — check your connection.', variant: 'destructive' });
      return;
    }
    setIsDeleting(false);
    void fetchTabCounts();
    if (!outcome.ok) {
      toast({ title: 'Error', description: `Failed to delete reservation: ${outcome.error.message || outcome.error.code || 'unknown error'}`, variant: 'destructive' });
      return;
    }
    setReservations((cur) => cur.filter((r) => r.id !== id));
    nextOffset.current = Math.max(0, nextOffset.current - 1);
    setDeleteId(null);
    if (outcome.mode === 'soft') {
      toast({
        title: 'Reservation deleted',
        description: 'Moved to Deleted — you can restore it anytime.',
        action: (
          <ToastAction altText="Undo delete" onClick={() => void restoreReservation(id)}>
            Undo
          </ToastAction>
        ),
      });
    } else {
      toast({ title: 'Reservation permanently deleted', description: SOFT_DELETE_SQL_HINT, variant: 'destructive' });
    }
  };

  // Already filtered server-side (tab + search + status + deleted view).
  const filteredReservations = reservations;

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'confirmed': return 'bg-success/15 text-success border-success/30';
      case 'cancelled': return 'bg-destructive/15 text-destructive border-destructive/30';
      default: return 'bg-warning/15 text-warning border-warning/30';
    }
  };

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold text-foreground">Reservations <span className="ml-2 align-middle rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">{reservations.length}</span></h1>
        <p className="text-muted-foreground">Manage table reservations</p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Reservation date tabs">
        {([['today', 'Today'], ['upcoming', 'Upcoming'], ['past', 'Past']] as [ReservationTab, string][]).map(([value, label]) => (
          <PillButton key={value} role="tab" aria-selected={tab === value} active={tab === value} layoutId="reservation-tab-pill" onClick={() => setTab(value)}>
            {label}{tabCounts[value] !== null ? ` (${tabCounts[value]})` : ''}
          </PillButton>
        ))}
        <span className="self-center text-sm text-muted-foreground">Dates in Asia/Dhaka</span>
      </div>

      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label="Search reservations by name, email, or phone"
            placeholder="Search by name, email, or phone..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="h-10 pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button className="h-10" variant={showDeleted ? 'default' : 'outline'} aria-pressed={showDeleted}
            onClick={() => setShowDeleted(!showDeleted)}>
            {showDeleted ? 'Showing Deleted' : 'Deleted'}
          </Button>
          {['all', 'pending', 'confirmed', 'cancelled'].map((status) => (
            <Button
              key={status}
              className="h-10"
              variant={statusFilter === status ? 'default' : 'outline'}
              aria-pressed={statusFilter === status}
              onClick={() => setStatusFilter(status)}
            >
              {status.charAt(0).toUpperCase() + status.slice(1)}
            </Button>
          ))}
        </div>
      </div>

      {isLoading ? (
        <div className="text-center py-12">Loading...</div>
      ) : filteredReservations.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">No {tab} reservations found</CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {filteredReservations.map((res, index) => {
            const isBusy = busy.has(res.id);
            return (
              <motion.div
                key={res.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(index, 10) * 0.05 }}
              >
                <Card>
                  <CardContent className="p-4 sm:p-6">
                    <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-3 mb-2">
                          <h3 className="font-semibold text-lg text-foreground break-words">{res.name}</h3>
                          <Badge variant="outline" className={getStatusColor(res.status)}>{res.status}</Badge>
                        </div>

                        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <CalendarDays className="h-4 w-4" />
                            {formatDhakaDate(res.date)}
                          </div>
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <Clock className="h-4 w-4" />
                            {formatTime12(res.time)}
                          </div>
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <Users className="h-4 w-4" />
                            {res.guests} guests
                          </div>
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <Phone className="h-4 w-4" />
                            {res.phone}
                          </div>
                        </div>

                        <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground mt-2">
                          <Mail className="h-4 w-4 shrink-0" />
                          <span className="break-all">{res.email}</span>
                        </div>

                        {res.special_requests && (
                          <p className="text-sm text-muted-foreground mt-2 italic break-words">"{res.special_requests}"</p>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-2">
                        {res.status === 'pending' && (
                          <>
                            <Button
                              disabled={isBusy}
                              className="h-10 bg-success text-success-foreground hover:bg-success/90"
                              onClick={() => updateStatus(res.id, 'confirmed')}
                            >
                              <Check className="h-4 w-4 mr-1" /> Confirm
                            </Button>
                            <Button
                              disabled={isBusy}
                              variant="outline"
                              className="h-10 text-destructive border-destructive/30 hover:bg-destructive/10"
                              onClick={() => setCancelId(res.id)}
                            >
                              <X className="h-4 w-4 mr-1" /> Cancel
                            </Button>
                          </>
                        )}
                        {res.status !== 'pending' && (
                          <Button disabled={isBusy} className="h-10" variant="outline" onClick={() => updateStatus(res.id, 'pending')}>
                            Reset to Pending
                          </Button>
                        )}
                        {showDeleted ? (
                          <Button disabled={isBusy} variant="outline" className="h-10" onClick={() => void restoreReservation(res.id)}>
                            Restore
                          </Button>
                        ) : (
                          <Button disabled={isBusy} variant="ghost" className="h-10 text-destructive" onClick={() => setDeleteId(res.id)}>
                            Delete
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </motion.div>
            );
          })}
        </div>
      )}

      {!isLoading && hasMore && (
        <div className="flex justify-center">
          <Button variant="outline" className="h-10" disabled={isLoadingMore} onClick={() => fetchReservations(true)}>
            {isLoadingMore ? 'Loading…' : 'Load more'}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={cancelId !== null}
        onOpenChange={(o) => !o && setCancelId(null)}
        title={(() => { const r = reservations.find((x) => x.id === cancelId); return r ? `Cancel ${r.name}'s reservation?` : 'Cancel this reservation?'; })()}
        description={(() => { const r = reservations.find((x) => x.id === cancelId); return r ? `${r.name} will be emailed that their ${r.date} booking for ${r.guests} guest(s) is cancelled.` : 'The guest will be emailed that their booking is cancelled.'; })()}
        confirmLabel="Cancel reservation"
        cancelLabel="Keep it"
        loading={cancelId !== null && busy.has(cancelId)}
        onConfirm={() => cancelId ? updateStatus(cancelId, 'cancelled') : undefined}
      />
      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title={(() => { const r = reservations.find((x) => x.id === deleteId); return r ? `Delete ${r.name}'s reservation?` : 'Delete this reservation?'; })()}
        description={(() => { const r = reservations.find((x) => x.id === deleteId); return r ? `This moves ${r.name}'s ${r.date} reservation for ${r.guests} guest(s) (${r.phone}) to Deleted; it can be restored from the Deleted view.` : 'This action cannot be undone.'; })()}
        loading={isDeleting}
        onConfirm={deleteReservation}
      />
    </div>
  );
};

export default Reservations;
