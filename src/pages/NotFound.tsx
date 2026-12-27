import { useLocation } from "react-router-dom";
import { useEffect } from "react";
import Seo from "@/components/Seo";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error("404 Error: User attempted to access non-existent route:", location.pathname);
  }, [location.pathname]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-muted">
      <Seo
        title="Page Not Found — Belly Full"
        description="The page you're looking for doesn't exist. Return to Belly Full to explore our multicuisine menu, reservations and more."
        path="/404"
        ogDescription="This page doesn't exist at Belly Full. Head back to our homepage to keep exploring."
        robots="noindex,follow"
      />
      <main className="text-center">
        <h1 className="mb-4 text-4xl font-bold">404</h1>
        <p className="mb-4 text-xl text-muted-foreground">Oops! Page not found</p>
        <a href="/" className="inline-flex min-h-11 items-center px-3 text-primary underline hover:text-primary/90">
          Return to Home
        </a>
      </main>
    </div>
  );
};

export default NotFound;
