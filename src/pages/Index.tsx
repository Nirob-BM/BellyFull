import { lazy, Suspense } from "react";
import Seo from "@/components/Seo";
import Header from "@/components/Header";
import Hero from "@/components/Hero";
import ComingSoonBanner from "@/components/ComingSoonBanner";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";
import { buildOpeningHoursSpecification } from "@/lib/openingHours";
import { useSiteSettings } from "@/hooks/useSiteSettings";
import { safeHttpUrl, telHref } from "@/lib/publicFrontend";

// Defer non-critical below-the-fold sections so the hero paints first.
const About = lazy(() => import("@/components/About"));
const CategoryShowcase = lazy(() => import("@/components/CategoryShowcase"));
const PopularItems = lazy(() => import("@/components/PopularItems"));
const Menu = lazy(() => import("@/components/Menu"));
const Reservation = lazy(() => import("@/components/Reservation"));
const Testimonials = lazy(() => import("@/components/Testimonials"));
const Location = lazy(() => import("@/components/Location"));
const FAQ = lazy(() => import("@/components/FAQ"));
const BlogTeasers = lazy(() => import("@/components/BlogTeasers"));
const Footer = lazy(() => import("@/components/Footer"));
const WhatsAppButton = lazy(() => import("@/components/WhatsAppButton"));

const SectionFallback = ({ minHeight = "min-h-[320px]" }: { minHeight?: string }) => (
  <div className={`${minHeight} animate-pulse bg-muted/30`} aria-hidden="true" />
);

const buildFaqSchema = (phoneDisplay: string) => ({
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    { "@type": "Question", name: "Do you accept reservations?", acceptedAnswer: { "@type": "Answer", text: `Yes — book through our website, call ${phoneDisplay}, or visit. We confirm reservations as soon as possible during opening hours.` } },
    { "@type": "Question", name: "What dietary options do you offer?", acceptedAnswer: { "@type": "Answer", text: "We offer vegetarian and vegan-friendly options and can accommodate most allergies with advance notice." } },
    { "@type": "Question", name: "Is parking available?", acceptedAnswer: { "@type": "Answer", text: "Yes, parking is available near the restaurant and on Rothkhola Road." } },
    { "@type": "Question", name: "Do you offer takeaway and delivery?", acceptedAnswer: { "@type": "Answer", text: "Yes — takeaway and delivery within Kishoreganj city. Minimum order applies for delivery." } },
    { "@type": "Question", name: "Can you accommodate large groups or private events?", acceptedAnswer: { "@type": "Answer", text: "Yes, we host groups of up to 50 people. Contact us in advance for custom arrangements." } },
    { "@type": "Question", name: "What are your payment options?", acceptedAnswer: { "@type": "Answer", text: "We accept cash, bKash and Nagad." } },
  ],
});

const Index = () => {
  // Hash scrolling is owned by App's ScrollToHash (retry + re-scroll).
  // Structured-data hours come from the same shared opening-hours query
  // as the footer/Location, so they can never disagree (the static
  // Restaurant schema in index.html intentionally omits hours).
  const { hours } = useOpeningStatus();
  const { settings } = useSiteSettings();
  // Structured data derives from the same admin settings as the footer,
  // so phone/address/socials can never drift from what visitors see.
  const restaurantSchema = {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    "@id": "https://bellyfull.lovable.app/#restaurant",
    name: settings.general.restaurantName,
    telephone: telHref(settings.general.phone)?.replace("tel:", "") ?? undefined,
    email: settings.general.email || undefined,
    address: {
      "@type": "PostalAddress",
      streetAddress: settings.general.address,
      addressLocality: "Kishoreganj",
      addressCountry: "BD",
    },
    sameAs: [settings.general.facebookUrl, settings.general.instagramUrl]
      .map((u) => safeHttpUrl(u))
      .filter(Boolean),
    ...(hours.length > 0
      ? { openingHoursSpecification: buildOpeningHoursSpecification(hours) }
      : {}),
  };
  const faqSchema = buildFaqSchema(settings.general.phone);

  return (
    <div className="min-h-screen">
      <Seo
        title="Belly Full — Multicuisine Restaurant in Kishoreganj"
        description="Belly Full is Kishoreganj's first authentic multicuisine restaurant & cafe — Bengali, Indian and international flavors. Book a table today."
        path="/"
        ogDescription="Kishoreganj's first authentic multicuisine restaurant & cafe."
      >
        <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>
        <script type="application/ld+json">{JSON.stringify(restaurantSchema)}</script>
      </Seo>
      <Header />
      <ComingSoonBanner />
      <main id="main-content">
        <Hero />
        <Suspense fallback={<SectionFallback minHeight="min-h-[560px]" />}>
          <About />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeight="min-h-[480px]" />}>
          <CategoryShowcase />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeight="min-h-[360px]" />}>
          <PopularItems />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeight="min-h-[720px]" />}>
          <Menu />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeight="min-h-[640px]" />}>
          <Reservation />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeight="min-h-[480px]" />}>
          <Testimonials />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeight="min-h-[720px]" />}>
          <Location />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeight="min-h-[420px]" />}>
          <BlogTeasers />
        </Suspense>
        <Suspense fallback={<SectionFallback minHeight="min-h-[480px]" />}>
          <FAQ />
        </Suspense>
      </main>
      <Suspense fallback={null}>
        <Footer />
        <WhatsAppButton />
      </Suspense>
    </div>
  );
};

export default Index;