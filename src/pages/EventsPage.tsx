import { useEffect, useState } from "react";
import { Helmet } from "react-helmet-async";
import { CalendarDays, Clock, Loader2 } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeImageUrl } from "@/lib/imageUrl";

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

  useEffect(() => {
    (async () => {
      const { data, error: err } = await supabase
        .from("events")
        .select("id,title,description,event_date,event_time,image_url")
        .eq("is_active", true);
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
    })();
  }, []);

  const today = todayDhaka();

  return (
    <div className="min-h-screen bg-background">
      <Helmet>
        <title>Events — Belly Full Restaurant, Kishoreganj</title>
        <meta name="description" content="Upcoming events and special occasions at Belly Full Restaurant in Kishoreganj." />
        <link rel="canonical" href="https://bellyfull.lovable.app/events" />
        <meta property="og:title" content="Events — Belly Full Restaurant" />
        <meta property="og:description" content="Upcoming events and special occasions at Belly Full Restaurant in Kishoreganj." />
        <meta property="og:url" content="https://bellyfull.lovable.app/events" />
      </Helmet>
      <Header />
      <main className="pb-20 pt-28">
        <div className="container">
          <div className="mx-auto mb-12 max-w-2xl text-center">
            <span className="mb-4 inline-block rounded-full bg-secondary/20 px-4 py-1.5 text-sm font-medium text-secondary-foreground">
              Events
            </span>
            <h1 className="mb-4 font-display text-4xl font-bold text-foreground md:text-5xl">
              What's On at <span className="text-secondary">Belly Full</span>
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
            <p className="py-16 text-center text-muted-foreground" role="status">
              We couldn't load our events right now. Please try again in a moment.
            </p>
          ) : events.length === 0 ? (
            <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-10 text-center shadow-elegant">
              <h2 className="mb-2 font-display text-2xl font-bold">No events scheduled</h2>
              <p className="text-muted-foreground">
                Nothing on the calendar just yet — please check back soon!
              </p>
            </div>
          ) : (
            <div className="mx-auto grid max-w-5xl gap-8 sm:grid-cols-2">
              {events.map((event) => {
                const img = sanitizeImageUrl(event.image_url);
                const isPast = !!event.event_date && event.event_date < today;
                return (
                  <article
                    key={event.id}
                    className={`flex flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-elegant ${isPast ? "opacity-75" : ""}`}
                  >
                    {img && (
                      <img src={img} alt={event.title} loading="lazy" decoding="async" className="h-52 w-full object-cover" />
                    )}
                    <div className="flex flex-1 flex-col p-6">
                      <div className="mb-2 flex items-center gap-2">
                        <h2 className="font-display text-xl font-bold text-foreground">{event.title}</h2>
                        {isPast && (
                          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
                            Past
                          </span>
                        )}
                      </div>
                      <p className="mb-1 flex items-center gap-2 text-sm text-muted-foreground">
                        <CalendarDays className="h-4 w-4" aria-hidden="true" /> {formatDate(event.event_date)}
                      </p>
                      {event.event_time && (
                        <p className="mb-3 flex items-center gap-2 text-sm text-muted-foreground">
                          <Clock className="h-4 w-4" aria-hidden="true" /> {event.event_time}
                        </p>
                      )}
                      {event.description && <p className="text-muted-foreground">{event.description}</p>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default EventsPage;
