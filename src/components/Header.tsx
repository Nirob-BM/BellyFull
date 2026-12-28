import { useState, useEffect, useRef } from "react";
import { RESTAURANT_PHONE_DISPLAY, RESTAURANT_PHONE_TEL } from "@/lib/siteConfig";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Menu, X, Phone, CalendarDays } from "lucide-react";
import { useNavigate, useLocation, Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useOpeningStatus } from "@/hooks/useOpeningStatus";
import logo from "@/assets/logo.jpg";

type NavLinkDef = { name: string; hash?: string; to?: string };

const navLinks: NavLinkDef[] = [
  { name: "Home", hash: "home" },
  { name: "Menu", to: "/menu" },
  { name: "About", hash: "about" },
  { name: "Reviews", hash: "testimonials" },
  { name: "Location", hash: "location" },
  { name: "FAQ", hash: "faq" },
  { name: "Track Order", to: "/track-order" },
];

const Header = () => {
  const [isScrolled, setIsScrolled] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [activeSection, setActiveSection] = useState("home");
  const navigate = useNavigate();
  const location = useLocation();
  const reduceMotion = useReducedMotion();
  const menuButtonRef = useRef<HTMLButtonElement | null>(null);
  const mobileNavRef = useRef<HTMLElement | null>(null);
  const wasMenuOpen = useRef(false);

  const closeMobileMenu = (returnFocus = false) => {
    setIsMobileMenuOpen(false);
    if (returnFocus) menuButtonRef.current?.focus();
  };

  // Focus first mobile link on open; return focus to the toggle on close.
  useEffect(() => {
    if (isMobileMenuOpen) {
      wasMenuOpen.current = true;
      const t = window.setTimeout(() => {
        mobileNavRef.current
          ?.querySelector<HTMLElement>("a[href], button:not([disabled])")
          ?.focus();
      }, 60);
      return () => window.clearTimeout(t);
    }
    if (wasMenuOpen.current) {
      wasMenuOpen.current = false;
      if (document.activeElement && mobileNavRef.current?.contains(document.activeElement)) {
        menuButtonRef.current?.focus();
      }
    }
  }, [isMobileMenuOpen]);

  // Keep Tab inside the open mobile menu (+ its toggle button).
  const trapMobileTab = (e: React.KeyboardEvent) => {
    if (e.key !== "Tab" || !mobileNavRef.current) return;
    const focusables = [
      ...(menuButtonRef.current ? [menuButtonRef.current] : []),
      ...Array.from(
        mobileNavRef.current.querySelectorAll<HTMLElement>(
          "a[href], button:not([disabled])",
        ),
      ),
    ];
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 50);
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  // Close mobile menu on route change
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [location.pathname]);

  // Sections below the hero mount lazily, so resolve them at scroll time.
  useEffect(() => {
    if (location.pathname !== "/") return;

    const sectionIds = [...navLinks.flatMap((link) => (link.hash ? [link.hash] : [])), "reservation"];
    const hashSection = location.hash.slice(1);
    if (hashSection && sectionIds.includes(hashSection)) setActiveSection(hashSection);
    let frame = 0;
    const updateActive = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const threshold = window.innerHeight * 0.35;
        const current = sectionIds.reduce((matched, id) => {
          const section = document.getElementById(id);
          return section && section.getBoundingClientRect().top <= threshold ? id : matched;
        }, "home");
        setActiveSection(current);
      });
    };
    updateActive();
    window.addEventListener("scroll", updateActive, { passive: true });
    window.addEventListener("resize", updateActive);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", updateActive);
      window.removeEventListener("resize", updateActive);
    };
  }, [location.hash, location.pathname]);

  // Lock body scroll when mobile menu open
  useEffect(() => {
    document.body.style.overflow = isMobileMenuOpen ? "hidden" : "";
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMobileMenu(true);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.body.style.overflow = "";
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [isMobileMenuOpen]);

  const goToHash = (hash: string) => {
    setIsMobileMenuOpen(false);
    setActiveSection(hash);
    if (location.pathname === "/") {
      // Defer until after the menu close re-enables body scroll
      setTimeout(() => {
        const el = document.getElementById(hash);
        if (el) {
          el.scrollIntoView({ behavior: reduceMotion ? "instant" : "smooth", block: "start" });
          history.replaceState(null, "", `#${hash}`);
        }
      }, 50);
    } else {
      navigate(`/#${hash}`);
    }
  };

  // Logo click: always land at the very top of the site.
  const goToTop = () => {
    const onHome = location.pathname === "/";
    setIsMobileMenuOpen(false);
    setActiveSection("home");
    if (onHome) {
      if (location.hash) history.replaceState(null, "", window.location.pathname);
      // Defer so the menu close has re-enabled body scroll first.
      setTimeout(() => {
        window.scrollTo({ top: 0, behavior: reduceMotion ? "instant" : "smooth" });
      }, 50);
    } else {
      navigate("/");
      setTimeout(() => window.scrollTo({ top: 0, behavior: "instant" }), 50);
    }
  };


  const isLinkActive = (link: NavLinkDef) => {
    if (link.to === "/menu") {
      return location.pathname === "/menu" || location.pathname.startsWith("/product/");
    }
    return location.pathname === "/" && link.hash === activeSection;
  };

  const handleNavClick = (link: NavLinkDef) => (e: React.MouseEvent) => {
    if (link.hash) {
      e.preventDefault();
      goToHash(link.hash);
    } else {
      setIsMobileMenuOpen(false);
    }
  };

  // On non-home routes always use solid styling so text is readable.
  // Also stay solid while the closed banner shows — it sits behind the header
  // on a light background where transparent (white) text would be unreadable.
  const { isOpen, isLoading: hoursLoading } = useOpeningStatus();
  const bannerShowing = !hoursLoading && !isOpen;
  const isTransparent =
    location.pathname === "/" && !isScrolled && !isMobileMenuOpen && !bannerShowing;

  return (
    <header
      className={`fixed top-0 left-0 right-0 z-50 transition-all duration-300 ${
        isTransparent
          ? "bg-transparent py-3 sm:py-4"
          : "bg-card/95 backdrop-blur-md shadow-elegant-md py-2"
      }`}
    >
      <div
        className={`container flex items-center justify-between gap-4 ${
          isTransparent ? "drop-shadow-md" : ""
        }`}
      >
        {/* Logo */}
        <Link
          to="/"
          aria-label="Belly Full home"
          className="flex min-h-11 min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary focus-visible:ring-offset-2 focus-visible:ring-offset-transparent sm:gap-3"
          onClick={(e) => {
            e.preventDefault();
            goToTop();
          }}
        >
          <img
            src={logo}
            alt="Belly Full Logo"
            className="h-10 w-10 shrink-0 rounded-md object-cover transition-transform duration-300 hover:scale-105 sm:h-11 sm:w-11"
            loading="eager"
            fetchPriority="high"
            decoding="async"
          />
          <span
            className={`truncate font-display text-lg font-semibold transition-colors duration-300 sm:text-xl ${
              isTransparent ? "text-primary-foreground" : "text-primary"
            }`}
          >
            Belly Full
          </span>
        </Link>

        {/* Desktop Navigation */}
        <nav aria-label="Primary navigation" className="hidden lg:flex items-center gap-0.5 xl:gap-1">
          {navLinks.map((link) => {
            const active = isLinkActive(link);
            const linkClass = `relative inline-flex min-h-10 items-center rounded-md px-2 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary xl:px-3 after:pointer-events-none after:absolute after:bottom-1 after:left-2 after:right-2 after:h-0.5 after:origin-left after:scale-x-0 after:rounded-full after:bg-secondary after:transition-transform after:duration-300 after:ease-out hover:after:scale-x-100 motion-reduce:after:transition-none xl:after:left-3 xl:after:right-3 ${
              isTransparent
                ? active
                  ? "text-primary-foreground after:scale-x-100"
                  : "text-primary-foreground/85 hover:text-primary-foreground"
              : active
                  ? "text-primary after:scale-x-100"
                  : "text-muted-foreground hover:text-primary"
            }`;

            return link.to ? (
              <Link
                key={link.name}
                to={link.to}
                aria-current={active ? "page" : undefined}
                className={linkClass}
              >
                {link.name}
              </Link>
            ) : (
              <a
                key={link.name}
                href={`/#${link.hash}`}
                onClick={handleNavClick(link)}
                aria-current={active ? "location" : undefined}
                className={linkClass}
              >
                {link.name}
              </a>
            );
          })}
        </nav>

        {/* Desktop CTAs */}
        <div className="hidden lg:flex items-center gap-2 xl:gap-3">
          <a
            href={`tel:${RESTAURANT_PHONE_TEL}`}
            aria-label={`Call Belly Full at ${RESTAURANT_PHONE_DISPLAY}`}
            className={`hidden xl:flex items-center gap-2 rounded-md px-2 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-secondary ${
              isTransparent ? "text-primary-foreground/85 hover:text-primary-foreground" : "text-muted-foreground hover:text-primary"
            }`}
          >
            <Phone className="h-4 w-4" />
            {RESTAURANT_PHONE_DISPLAY}
          </a>
          <Button
            variant="default"
            size="default"
            aria-current={location.pathname === "/" && activeSection === "reservation" ? "location" : undefined}
            className={`bg-gradient-gold text-primary font-semibold shadow-elegant hover:opacity-90 ${
              location.pathname === "/" && activeSection === "reservation" ? "ring-2 ring-secondary ring-offset-2 ring-offset-background" : ""
            }`}
            onClick={() => goToHash("reservation")}
          >
            <CalendarDays className="h-4 w-4" />
            Book a Table
          </Button>
        </div>

        {/* Mobile Menu Button */}
        <Button
          ref={menuButtonRef}
          type="button"
          variant="ghost"
          size="icon"
          aria-label={isMobileMenuOpen ? "Close menu" : "Open menu"}
          aria-expanded={isMobileMenuOpen}
          aria-controls="mobile-navigation"
          onClick={() => setIsMobileMenuOpen((v) => !v)}
          className={`lg:hidden -mr-2 h-11 w-11 shrink-0 ${
            isTransparent ? "text-primary-foreground hover:bg-card/15 hover:text-primary-foreground" : "text-primary hover:bg-muted"
          }`}
        >
          {isMobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </Button>
      </div>

      {/* Mobile Menu */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.25 }}
            id="mobile-navigation"
            className="lg:hidden bg-card/98 border-t border-border shadow-elegant-md overflow-hidden [text-shadow:none]"
          >
            <nav ref={mobileNavRef} onKeyDown={trapMobileTab} aria-label="Mobile navigation" className="container py-3 flex flex-col gap-1 max-h-[calc(100dvh-4rem)] overflow-y-auto overscroll-contain">
              <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Explore</p>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
              {navLinks.map((link) => {
                const active = isLinkActive(link);
                const linkClass = `relative flex min-h-11 items-center rounded-md px-3 py-2.5 text-base font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:bg-muted after:pointer-events-none after:absolute after:bottom-1.5 after:left-3 after:h-0.5 after:w-10 after:origin-left after:scale-x-0 after:rounded-full after:bg-secondary after:transition-transform after:duration-300 after:ease-out hover:after:scale-x-100 active:after:scale-x-100 motion-reduce:after:transition-none ${
                  active ? "text-primary font-semibold after:scale-x-100" : "text-foreground hover:text-primary"
                }`;

                return link.to ? (
                  <Link
                    key={link.name}
                    to={link.to}
                    aria-current={active ? "page" : undefined}
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={linkClass}
                  >
                    {link.name}
                  </Link>
                ) : (
                  <a
                    key={link.name}
                    href={`/#${link.hash}`}
                    onClick={handleNavClick(link)}
                    aria-current={active ? "location" : undefined}
                    className={linkClass}
                  >
                    {link.name}
                  </a>
                );
              })}
              </div>
              <div className="mt-2 border-t border-border pt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <a
                  href={`tel:${RESTAURANT_PHONE_TEL}`}
                  className="flex min-h-11 items-center gap-2 rounded-md px-3 py-2 text-muted-foreground hover:bg-muted hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Phone className="h-4 w-4" />
                  {RESTAURANT_PHONE_DISPLAY}
                </a>
                <Button
                  variant="default"
                  className="bg-gradient-gold text-primary font-semibold w-full"
                  onClick={() => goToHash("reservation")}
                >
                  <CalendarDays className="h-4 w-4" />
                  Book a Table
                </Button>
              </div>
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
};

export default Header;
