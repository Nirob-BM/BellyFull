import { useCallback, useEffect, useState } from "react";
import Seo from "@/components/Seo";
import { CalendarDays, Clock, Loader2 } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeImageUrl } from "@/lib/imageUrl";
import { supabaseImageSrcSet } from "@/lib/publicFrontend";
import { ErrorRetry } from "@/components/PublicState";

interface EventItem {
  id: string;
  title: string;
  description: string | null;
  event_date: string | null;
  event_time: string | null;
  image_url: string | null;
}

const todayDhaka = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(new Date());

const formatDate = (iso: string | null) =>
  iso
    ? new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "Date to be announced";

const EventsPage = () => {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  const loadEvents = useCallback(async () => {
    setLoading(true);
    setError(false);
    const { data, error: err } = await supabase
      .from("events")
      .select("id,title,description,event_date,event_time,image_url")
      .eq("is_active", true)
      .limit(100);
    if (err) {
      setError(true);
    } else {
        const today = todayDhaka();
        const sorted = [...((data as EventItem[]) || [])].sort((a, b) => {
          const aPast = !!a.event_date && a.event_date < today;
          const bPast = !!b.event_date && b.event_date < today;
          if (aPast !== bPast) return aPast ? 1 : -1;
          const da = a.event_date || "9999-12-31";
          const db = b.event_date || "9999-12-31";
          return aPast ? db.localeCompare(da) : da.localeCompare(db);
        });
      setEvents(sorted);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const today = todayDhaka();

  return (
    <div className="min-h-screen bg-background">
      <Seo title="Events — Belly Full Restaurant, Kishoreganj" description="Upcoming events and special occasions at Belly Full Restaurant in Kishoreganj." path="/events" ogTitle="Events — Belly Full Restaurant">
        {events.some((e) => e.event_date && e.event_date >= today) && (
          <script type="application/ld+json">
            {JSON.stringify({
              "@context": "https://schema.org",
              "@type": "ItemList",
              itemListElement: events
                .filter((e) => e.event_date && e.event_date >= today)
                .map((e, i) => ({
                  "@type": "ListItem",
                  position: i + 1,
                  item: {
                    "@type": "Event",
                    name: e.title,
                    description: e.description ?? undefined,
                    startDate: e.event_time ? `${e.event_date}T${e.event_time}` : e.event_date,
                    eventStatus: "https://schema.org/EventScheduled",
                    location: {
                      "@type": "Restaurant",
                      name: "Belly Full",
                      address: "Rothkhola, Kishoreganj 2300, Bangladesh",
                    },
                    image: sanitizeImageUrl(e.image_url) ?? undefined,
                  },
                })),
            })}
          </script>
        )}
      </Seo>
      <Header />
      <main className="pt-28 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-20">
        <div className="container">
          <div className="mx-auto mb-12 max-w-2xl text-center">
            <span className="mb-4 inline-block rounded-full bg-secondary/20 px-4 py-1.5 text-sm font-medium text-secondary-foreground">
              Events
            </span>
            <h1 className="mb-4 font-display text-3xl font-bold text-foreground sm:text-4xl md:text-5xl">
              What's On at <span className="text-gold-text">Belly Full</span>
            </h1>
            <p className="text-lg text-muted-foreground">
              Special menus, celebrations and gatherings at our restaurant in Kishoreganj.
            </p>
          </div>

          {loading ? (
            <div className="flex justify-center py-16" role="status" aria-label="Loading events">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : error ? (
            <ErrorRetry
              message="We couldn't load our events right now. Please check your connection and try again."
              onRetry={() => void loadEvents()}
              isRetrying={loading}
            />
          ) : (
            <>
              {(() => {
                const upcoming = events.filter((e) => !e.event_date || e.event_date >= today);
                const past = events.filter((e) => !!e.event_date && e.event_date < today);
                const renderCard = (event: EventItem, isPast: boolean) => {
                  const img = sanitizeImageUrl(event.image_url);
                  return (
                    <article key={event.id} className={`flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-elegant ${isPast ? "opacity-75" : ""}`}>
                      {img && <img src={img} srcSet={supabaseImageSrcSet(img)} sizes="(min-width: 640px) 50vw, 100vw" alt={event.title} width={640} height={360} loading="lazy" decoding="async" className="aspect-[16/9] w-full object-cover" />}
                      <div className="flex flex-1 flex-col p-5 sm:p-6">
                        <div className="mb-2 flex flex-wrap items-center gap-2">
                          <h3 className="min-w-0 break-words font-display text-xl font-bold text-foreground">{event.title}</h3>
                          {isPast && <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">Past</span>}
                        </div>
                        <p className="mb-1 flex items-center gap-2 text-sm text-muted-foreground">
                          <CalendarDays className="h-4 w-4 shrink-0" aria-hidden="true" /> {formatDate(event.event_date)}
                        </p>
                        {event.event_time && (
                          <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
                            <Clock className="h-4 w-4 shrink-0" aria-hidden="true" /> {event.event_time}
                          </p>
                        )}
                        {event.description && <p className="break-words text-muted-foreground">{event.description}</p>}
                      </div>
                    </article>
                  );
                };
                return (
                  <>
                    {upcoming.length === 0 ? (
                      <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-8 text-center shadow-elegant sm:p-10">
                        <h2 className="mb-2 font-display text-2xl font-bold">No upcoming events</h2>
                        <p className="text-muted-foreground">Nothing on the calendar just yet — please check back soon!</p>
                      </div>
                    ) : (
                      <section aria-label="Upcoming events">
                        <h2 className="mx-auto mb-6 max-w-5xl font-display text-2xl font-bold text-foreground">Upcoming events</h2>
                        <div className="mx-auto grid max-w-5xl gap-5 sm:grid-cols-2 sm:gap-8">
                          {upcoming.map((e) => renderCard(e, false))}
                        </div>
                      </section>
                    )}
                    {past.length > 0 && (
                      <details className="mx-auto mt-12 max-w-5xl">
                        <summary className="flex min-h-11 cursor-pointer items-center font-display text-xl font-bold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-md px-1">
                          Past events ({past.length})
                        </summary>
                        <div className="mt-5 grid gap-5 sm:grid-cols-2 sm:gap-8">
                          {past.map((e) => renderCard(e, true))}
                        </div>
                      </details>
                    )}
                  </>
                );
              })()}
            </>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default EventsPage;
