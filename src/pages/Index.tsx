import { lazy, Suspense } from "react";
import Seo from "@/components/Seo";
import Header from "@/components/Header";
import Hero from "@/components/Hero";
import ComingSoonBanner from "@/components/ComingSoonBanner";
import heroAvifPreload from "@/assets/cover-opt.jpg?w=480;800;1280;1920&format=avif&as=srcset";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";
import { buildOpeningHoursSpecification } from "@/lib/openingHours";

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

const SectionFallback = () => <div className="min-h-[200px]" aria-hidden="true" />;

const faqSchema = {
  "@context": "https://schema.org",
  "@type": "FAQPage",
  mainEntity: [
    { "@type": "Question", name: "Do you accept reservations?", acceptedAnswer: { "@type": "Answer", text: "Yes — book through our website, call 01863-339695, or visit. We confirm reservations as soon as possible during opening hours." } },
    { "@type": "Question", name: "What dietary options do you offer?", acceptedAnswer: { "@type": "Answer", text: "We offer vegetarian and vegan-friendly options and can accommodate most allergies with advance notice." } },
    { "@type": "Question", name: "Is parking available?", acceptedAnswer: { "@type": "Answer", text: "Yes, parking is available near the restaurant and on Rothkhola Road." } },
    { "@type": "Question", name: "Do you offer takeaway and delivery?", acceptedAnswer: { "@type": "Answer", text: "Yes — takeaway and delivery within Kishoreganj city. Minimum order applies for delivery." } },
    { "@type": "Question", name: "Can you accommodate large groups or private events?", acceptedAnswer: { "@type": "Answer", text: "Yes, we host groups of up to 50 people. Contact us in advance for custom arrangements." } },
    { "@type": "Question", name: "What are your payment options?", acceptedAnswer: { "@type": "Answer", text: "We accept cash, bKash and Nagad." } },
  ],
};

const Index = () => {
  // Hash scrolling is owned by App's ScrollToHash (retry + re-scroll).
  // Structured-data hours come from the same shared opening-hours query
  // as the footer/Location, so they can never disagree (the static
  // Restaurant schema in index.html intentionally omits hours).
  const { hours } = useOpeningStatus();
  const restaurantHoursSchema = {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    "@id": "https://bellyfull.lovable.app/#restaurant",
    openingHoursSpecification: buildOpeningHoursSpecification(hours),
  };

  return (
    <div className="min-h-screen">
      <Seo
        title="Belly Full — Multicuisine Restaurant in Kishoreganj"
        description="Belly Full is Kishoreganj's first authentic multicuisine restaurant & cafe — Bengali, Indian and international flavors. Book a table today."
        path="/"
        ogDescription="Kishoreganj's first authentic multicuisine restaurant & cafe."
      >
        <link
          rel="preload"
          as="image"
          type="image/avif"
          imageSrcSet={heroAvifPreload}
          imageSizes="100vw"
          fetchPriority="high"
        />
        <script type="application/ld+json">{JSON.stringify(faqSchema)}</script>
        {hours.length > 0 && (
          <script type="application/ld+json">{JSON.stringify(restaurantHoursSchema)}</script>
        )}      </Seo>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:bg-primary focus:text-primary-foreground focus:px-4 focus:py-2 focus:rounded-md focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-secondary"
      >
        Skip to main content
      </a>
      <Header />
      <ComingSoonBanner />
      <main id="main-content">
        <Hero />
        <Suspense fallback={<SectionFallback />}>
          <About />
          <CategoryShowcase />
          <PopularItems />
          <Menu />
          <Reservation />
          <Testimonials />
          <Location />
          <BlogTeasers />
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