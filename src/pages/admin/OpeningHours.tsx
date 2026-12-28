import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Clock, Save, Copy, Plus, Trash2, CalendarOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import {
  copyHoursToAll, parseHolidayClosures, addHoliday, formatDhakaDate,
  type HolidayClosure,
} from '@/lib/adminRemaining';

interface OpeningHour {
  id: string;
  day_of_week: number;
  day_name: string;
  open_time: string | null;
  close_time: string | null;
  is_closed: boolean | null;
}

/** Returns an error message for an open day, or '' when valid. Close earlier than open = overnight (allowed). */
export const validateHour = (hour: Pick<OpeningHour, 'is_closed' | 'open_time' | 'close_time'>): string => {
  if (hour.is_closed) return '';
  const open = hour.open_time?.slice(0, 5);
  const close = hour.close_time?.slice(0, 5);
  if (!open || !close) return 'Enter both opening and closing times.';
  if (open === close) return 'Opening and closing times must be different.';
  return '';
};

const OpeningHours = () => {
  const [hours, setHours] = useState<OpeningHour[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [holidays, setHolidays] = useState<HolidayClosure[]>([]);
  const [holidayDate, setHolidayDate] = useState('');
  const [holidayLabel, setHolidayLabel] = useState('');
  const [holidayError, setHolidayError] = useState('');
  const [isSavingHolidays, setIsSavingHolidays] = useState(false);
  // Holidays may only be saved after a successful load: saving from the
  // initial empty list after a failed load would wipe every closure.
  const [holidaysLoaded, setHolidaysLoaded] = useState(false);
  const [hoursLoadFailed, setHoursLoadFailed] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    fetchHours();
    void fetchHolidays();
  }, []);

  const fetchHolidays = async () => {
    const { data, error } = await supabase
      .from('site_settings')
      .select('value')
      .eq('key', 'holiday_closures')
      .maybeSingle();
    if (error) {
      setHolidaysLoaded(false);
      toast({ title: 'Holiday closures did not load', description: 'Adding/removing closures is paused so existing ones are not overwritten. Reload the page to retry.', variant: 'destructive' });
      return false;
    }
    setHolidays(parseHolidayClosures(data?.value));
    setHolidaysLoaded(true);
    return true;
  };

  const saveHolidays = async (list: HolidayClosure[]) => {
    if (!holidaysLoaded) {
      toast({ title: 'Holiday closures did not load', description: 'Reload the page before changing closures, so existing ones are not overwritten.', variant: 'destructive' });
      return false;
    }
    setIsSavingHolidays(true);
    const { data: saved, error } = await supabase
      .from('site_settings')
      .upsert({ key: 'holiday_closures', value: { dates: list.map((h) => ({ date: h.date, label: h.label })) } }, { onConflict: 'key' })
      .select('key');
    setIsSavingHolidays(false);
    if (error || !saved || saved.length === 0) {
      toast({ title: 'Holiday not saved', description: error?.message || 'Nothing was written — please retry.', variant: 'destructive' });
      await fetchHolidays();
      return false;
    }
    setHolidays(list);
    return true;
  };

  const handleAddHoliday = async () => {
    const { list, error } = addHoliday(holidays, holidayDate, holidayLabel);
    if (error) { setHolidayError(error); return; }
    setHolidayError('');
    if (await saveHolidays(list)) {
      setHolidayDate('');
      setHolidayLabel('');
      toast({ title: 'Holiday closure added', description: 'The restaurant will show closed on that date.' });
    }
  };

  const handleRemoveHoliday = async (date: string) => {
    if (await saveHolidays(holidays.filter((h) => h.date !== date))) {
      toast({ title: 'Holiday closure removed' });
    }
  };

  const fetchHours = async () => {
    const { data, error } = await supabase
      .from('opening_hours')
      .select('*')
      .order('day_of_week', { ascending: true });

    if (error) {
      setHoursLoadFailed(true);
      toast({ title: 'Error', description: 'Failed to fetch opening hours', variant: 'destructive' });
    } else {
      setHoursLoadFailed(false);
      setHours(data || []);
    }
    setIsLoading(false);
  };

  const updateHour = (id: string, field: keyof OpeningHour, value: string | boolean) => {
    setHours((cur) => cur.map((h) => (h.id === id ? { ...h, [field]: value } : h)));
  };

  const errors: Record<string, string> = {};
  hours.forEach((h) => {
    const msg = validateHour(h);
    if (msg) errors[h.id] = msg;
  });

  const saveHours = async () => {
    if (hoursLoadFailed || hours.length === 0) {
      toast({ title: 'Opening hours did not load', description: 'There is nothing safe to save. Reload the page and try again.', variant: 'destructive' });
      return;
    }
    if (Object.keys(errors).length) {
      setShowErrors(true);
      toast({ title: 'Check opening hours', description: 'Fix the highlighted days before saving.', variant: 'destructive' });
      return;
    }
    setIsSaving(true);
    // One request for all 7 days so it either all saves or nothing does.
    const { data: saved, error } = await supabase.from('opening_hours').upsert(
      hours.map((h) => ({
        id: h.id,
        day_of_week: h.day_of_week,
        day_name: h.day_name,
        open_time: h.open_time || null,
        close_time: h.close_time || null,
        is_closed: !!h.is_closed,
      })),
      { onConflict: 'id' },
    ).select('id');
    if (error || !saved || saved.length !== hours.length) {
      // Keep the admin's edits on screen so they can retry — refetching
      // here used to silently discard everything they typed.
      toast({ title: 'Nothing was saved', description: error?.message || 'Some days were not written. Your edits are still here — please retry.', variant: 'destructive' });
    } else {
      setShowErrors(false);
      toast({ title: 'Success', description: 'Opening hours updated for all days' });
      await fetchHours();
    }
    setIsSaving(false);
  };

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold text-foreground">Opening Hours</h1>
          <p className="text-muted-foreground">Configure your restaurant's operating hours</p>
        </div>
        <Button onClick={saveHours} disabled={isSaving || isLoading || hoursLoadFailed || hours.length === 0} className="h-10 self-start bg-primary text-primary-foreground sm:self-auto">
          <Save className="h-4 w-4 mr-2" />
          {isSaving ? 'Saving...' : 'Save Changes'}
        </Button>
      </div>

      {isLoading ? (
        <div className="text-center py-12">Loading...</div>
      ) : hours.length === 0 ? (
        <Card><CardContent className="py-12 text-center text-muted-foreground">
          Opening hours could not be loaded. Reload the page before saving anything.
        </CardContent></Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Clock className="h-5 w-5" />
              Weekly Schedule
            </CardTitle>
            <p className="text-sm text-muted-foreground">
              A closing time earlier than the opening time means it closes after midnight.
            </p>
          </CardHeader>
          <CardContent className="space-y-4">
            {hours.map((hour, index) => {
              const err = showErrors ? errors[hour.id] : '';
              return (
                <motion.div
                  key={hour.id}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: index * 0.05 }}
                  className={`flex flex-col gap-3 rounded-lg border p-4 ${err ? 'border-destructive' : ''} ${
                    hour.is_closed ? 'bg-muted/50' : 'bg-background'
                  }`}
                >
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
                    <div className="font-medium text-foreground sm:w-32">{hour.day_name}</div>

                    <label className="flex h-10 cursor-pointer items-center gap-3">
                      <Switch
                        disabled={isSaving}
                        checked={!hour.is_closed}
                        onCheckedChange={(checked) => updateHour(hour.id, 'is_closed', !checked)}
                        aria-label={`${hour.day_name} open`}
                      />
                      <Label className="cursor-pointer text-sm text-muted-foreground">
                        {hour.is_closed ? 'Closed' : 'Open'}
                      </Label>
                    </label>

                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-10"
                      disabled={isSaving}
                      aria-label={`Copy ${hour.day_name} hours to all days`}
                      title="Copy this day's hours to all days"
                      onClick={() => {
                        setHours((cur) => copyHoursToAll(cur, hour.id));
                        toast({ title: 'Copied to all days', description: `${hour.day_name}'s hours now apply to every day. Press Save Changes to keep them.` });
                      }}
                    >
                      <Copy className="h-4 w-4 mr-1" /> Copy to all
                    </Button>

                    {!hour.is_closed && (
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <Input
                          type="time"
                          disabled={isSaving}
                          value={hour.open_time || ''}
                          onChange={(e) => updateHour(hour.id, 'open_time', e.target.value)}
                          aria-label={`${hour.day_name} opening time`}
                          aria-invalid={!!err}
                          className="h-10 min-w-0 flex-1 sm:w-32 sm:flex-none"
                        />
                        <span className="text-muted-foreground">to</span>
                        <Input
                          type="time"
                          disabled={isSaving}
                          value={hour.close_time || ''}
                          onChange={(e) => updateHour(hour.id, 'close_time', e.target.value)}
                          aria-label={`${hour.day_name} closing time`}
                          aria-invalid={!!err}
                          className="h-10 min-w-0 flex-1 sm:w-32 sm:flex-none"
                        />
                      </div>
                    )}
                  </div>
                  {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
                </motion.div>
              );
            })}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CalendarOff className="h-5 w-5" />
            Holiday Closures
          </CardTitle>
          <p className="text-sm text-muted-foreground">
            Special dates (Eid, Puja, maintenance…) when the restaurant stays closed
            even if the weekly schedule says open. Saved immediately, separately
            from the weekly hours above.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="space-y-1">
              <Label htmlFor="holiday-date">Closed date</Label>
              <Input
                id="holiday-date"
                type="date"
                className="h-10"
                value={holidayDate}
                aria-invalid={!!holidayError}
                aria-describedby={holidayError ? 'holiday-error' : undefined}
                onChange={(e) => { setHolidayDate(e.target.value); setHolidayError(''); }}
              />
            </div>
            <div className="min-w-0 flex-1 space-y-1">
              <Label htmlFor="holiday-label">Reason (optional)</Label>
              <Input
                id="holiday-label"
                className="h-10"
                placeholder="e.g. Eid holiday"
                value={holidayLabel}
                onChange={(e) => setHolidayLabel(e.target.value)}
              />
            </div>
            <Button className="h-10" disabled={isSavingHolidays || !holidayDate || !holidaysLoaded} onClick={() => void handleAddHoliday()}>
              <Plus className="h-4 w-4 mr-1" /> Add closure
            </Button>
          </div>
          {holidayError && <p id="holiday-error" role="alert" className="text-sm text-destructive">{holidayError}</p>}
          {!holidaysLoaded ? (
            <p role="alert" className="text-sm text-destructive">Holiday closures could not be loaded, so changes are paused. Reload the page to retry.</p>
          ) : holidays.length === 0 ? (
            <p className="text-sm text-muted-foreground">No holiday closures set.</p>
          ) : (
            <ul className="space-y-2">
              {holidays.map((h) => (
                <li key={h.date} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
                  <span className="min-w-0 break-words">
                    <strong>{formatDhakaDate(h.date)}</strong>
                    {h.label ? <span className="text-muted-foreground"> — {h.label}</span> : null}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-10 text-destructive"
                    disabled={isSavingHolidays || !holidaysLoaded}
                    aria-label={`Remove holiday closure on ${h.date}`}
                    onClick={() => void handleRemoveHoliday(h.date)}
                  >
                    <Trash2 className="h-4 w-4 mr-1" /> Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
};

export default OpeningHours;
