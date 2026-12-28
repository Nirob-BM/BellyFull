import { Facebook, Instagram, Mail, MapPin, Phone, Smartphone } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import logo from "@/assets/logo.jpg";
import { useSiteSettings, useOpeningHours } from "@/hooks/useSiteSettings";
import AppDownloadModal from "./AppDownloadModal";
import { GOOGLE_REVIEW_URL } from "./GoogleReviewCTA";
import { googleMapsLink, mailtoHref, safeHttpUrl, telHref } from "@/lib/publicFrontend";

const Footer = () => {
  const [appModalOpen, setAppModalOpen] = useState(false);
  const { settings } = useSiteSettings();
  const { hours: openingHours, isLoading: hoursLoading } = useOpeningHours();

  // Group consecutive days with same hours for cleaner display
  const groupedHours = openingHours.reduce<{ days: string; hours: string }[]>((acc, curr, i, arr) => {
    if (i === 0 || curr.hours !== arr[i - 1].hours) {
      acc.push({ days: curr.day, hours: curr.hours });
    } else {
      // Extend the previous group
      const lastGroup = acc[acc.length - 1];
      const firstDay = lastGroup.days.split(" - ")[0];
      lastGroup.days = `${firstDay} - ${curr.day}`;
    }
    return acc;
  }, []);

  const displayHours = groupedHours;
  const facebookUrl = safeHttpUrl(settings.general.facebookUrl);
  const instagramUrl = safeHttpUrl(settings.general.instagramUrl);
  const phoneHref = telHref(settings.general.phone);
  const emailHref = mailtoHref(settings.general.email);
  const mapsHref = googleMapsLink(settings.general.googleMapsUrl, settings.general.address);

  return (
    <footer className="bg-primary text-primary-foreground">
      <div className="container py-12 md:py-16">
        <div className="grid min-w-0 gap-10 sm:grid-cols-2 lg:grid-cols-4 lg:gap-12">
          {/* Brand Column */}
          <div className="lg:col-span-1">
            <a href="/#home" className="mb-6 flex min-h-11 min-w-0 items-center gap-3">
              <img
                src={logo}
                alt={`${settings.general.restaurantName} Logo`}
                className="h-14 w-14 rounded-lg object-cover"
            loading="lazy"
            decoding="async"/>
              <span className="font-display text-2xl font-bold">{settings.general.restaurantName}</span>
            </a>
            <p className="text-primary-foreground/80 leading-relaxed mb-6">
              {settings.general.tagline}
            </p>
            {/* Social Links */}
            <div className="flex gap-4">
              {facebookUrl && (
                <a
                  href={facebookUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${settings.general.restaurantName} on Facebook`}
                  className="h-11 w-11 rounded-full bg-primary-foreground/10 flex items-center justify-center hover:bg-secondary hover:text-secondary-foreground transition-all duration-300"
                >
                  <Facebook className="h-5 w-5" aria-hidden="true" />
                </a>
              )}
              {instagramUrl && (
                <a
                  href={instagramUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${settings.general.restaurantName} on Instagram`}
                  className="h-11 w-11 rounded-full bg-primary-foreground/10 flex items-center justify-center hover:bg-secondary hover:text-secondary-foreground transition-all duration-300"
                >
                  <Instagram className="h-5 w-5" aria-hidden="true" />
                </a>
              )}
              <button
                onClick={() => setAppModalOpen(true)}
                aria-label="Download the Belly Full app"
                className="h-11 w-11 rounded-full bg-primary-foreground/10 flex items-center justify-center hover:bg-secondary hover:text-secondary-foreground transition-all duration-300"
              >
                <Smartphone className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Quick Links */}
          <div>
            <h3 className="font-display text-lg font-semibold mb-6">Quick Links</h3>
            <ul className="space-y-1">
              {[
                { name: "Home", href: "/#home" },
                { name: "About Us", href: "/#about" },
                { name: "Our Menu", href: "/menu" },
                { name: "Reservations", href: "/#reservation" },
                { name: "Reviews", href: "/#testimonials" },
                { name: "FAQ", href: "/#faq" },
              ].map((link) => (
                <li key={link.name}>
                  <a
                    href={link.href}
                    className="inline-flex min-h-11 items-center py-1 text-primary-foreground/80 hover:text-secondary transition-colors"
                  >
                    {link.name}
                  </a>
                </li>
              ))}
              <li><Link to="/track-order" className="inline-flex min-h-11 items-center py-1 text-primary-foreground/80 hover:text-secondary transition-colors">Track Order</Link></li>
              <li>
                <Link to="/blog" className="inline-flex min-h-11 items-center py-1 text-primary-foreground/80 hover:text-secondary transition-colors">
                  Blog
                </Link>
              </li>
              <li>
                <Link to="/events" className="inline-flex min-h-11 items-center py-1 text-primary-foreground/80 hover:text-secondary transition-colors">
                  Events
                </Link>
              </li>
              <li>
                <a
                  href={GOOGLE_REVIEW_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-11 items-center py-1 text-primary-foreground/80 hover:text-secondary transition-colors"
                >
                  Review us on Google
                </a>
              </li>
            </ul>
          </div>

          {/* Opening Hours */}
          <div>
            <h3 className="font-display text-lg font-semibold mb-6">Opening Hours</h3>
            <ul className="space-y-3 text-primary-foreground/70">
              {hoursLoading && <li className="text-primary-foreground/60">Loading hours…</li>}
              {displayHours.map((item, index) => (
                <li key={index} className="flex justify-between">
                  <span>{item.days}</span>
                  <span className="text-secondary">{item.hours}</span>
                </li>
              ))}
            </ul>
            <div className="mt-6 pt-6 border-t border-primary-foreground/10">
              <p className="text-sm text-primary-foreground/75">
                * Kitchen closes 30 minutes before closing time
              </p>
            </div>
          </div>

          {/* Contact Info */}
          <div>
            <h3 className="font-display text-lg font-semibold mb-6">Contact Us</h3>
            <ul className="space-y-4">
              <li>
                <a
                  href={mapsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex min-h-11 items-start gap-3 py-1 text-primary-foreground/80 hover:text-secondary transition-colors"
                >
                  <MapPin className="h-5 w-5 mt-0.5 flex-shrink-0" />
                  <span>
                    {settings.general.address}
                  </span>
                </a>
              </li>
              <li>
                <a
                  href={phoneHref ?? undefined}
                  className="flex min-h-11 items-center gap-3 py-1 text-primary-foreground/80 hover:text-secondary transition-colors break-all"
                >
                  <Phone className="h-5 w-5" />
                  {settings.general.phone}
                </a>
              </li>
              <li>
                <a
                  href={emailHref ?? undefined}
                  className="flex min-h-11 items-center gap-3 py-1 text-primary-foreground/80 hover:text-secondary transition-colors break-all"
                >
                  <Mail className="h-5 w-5" />
                  {settings.general.email}
                </a>
              </li>
            </ul>
          </div>
        </div>
      </div>

      {/* Bottom Bar */}
      <div className="border-t border-primary-foreground/10">
        <div className="container flex flex-col items-center justify-between gap-3 pt-6 pb-[calc(6.5rem+env(safe-area-inset-bottom))] text-center sm:pb-[calc(7.5rem+env(safe-area-inset-bottom))] md:flex-row md:text-left lg:pb-6 lg:pr-24">
          <p className="text-sm text-primary-foreground/75">
            © 
            {new Date().getFullYear()} {settings.general.restaurantName}. All rights reserved.
          </p>
          <p className="text-sm text-primary-foreground/75">
            Made with ❤️ in Kishoreganj, Bangladesh
          </p>
        </div>
      </div>
      <AppDownloadModal open={appModalOpen} onOpenChange={setAppModalOpen} />
    </footer>
  );
};

export default Footer;
