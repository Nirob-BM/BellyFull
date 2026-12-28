import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, Newspaper } from "lucide-react";
import { usePublishedBlogPosts } from "@/hooks/usePublicData";
import { sanitizeImageUrl } from "@/lib/imageUrl";
import { supabaseImageSrcSet } from "@/lib/publicFrontend";
import { ErrorRetry } from "@/components/PublicState";

/**
 * Homepage blog teasers. Reads the exact same published-posts query as
 * the /blog page (usePublishedBlogPosts), so home and blog can never
 * show different stories. Renders nothing while loading, on error, or
 * when no post is published yet.
 */
const BlogTeasers = () => {
  const { data: posts, isLoading, isError, refetch, isRefetching } = usePublishedBlogPosts();
  if (isLoading || !posts || posts.length === 0) {
    if (!isError) return null;
  }
  if (isError) {
    return (
      <section className="py-8 bg-background">
        <div className="container">
          <ErrorRetry
            message="We couldn't load our latest stories right now."
            onRetry={() => void refetch()}
            isRetrying={isRefetching}
          />
        </div>
      </section>
    );
  }
  if (!posts || posts.length === 0) return null;

  const teasers = posts.slice(0, 3);

  return (
    <section id="blog" className="scroll-mt-24 py-16 md:py-24 sm:scroll-mt-28 bg-background">
      <div className="container">
        <div className="mx-auto mb-10 max-w-2xl text-center md:mb-14">
          <span className="mb-4 inline-block rounded-full bg-secondary/20 px-4 py-1.5 text-sm font-medium text-secondary-foreground">
            Our Blog
          </span>
          <h2 className="mb-4 font-display text-3xl font-bold text-foreground sm:text-4xl md:text-5xl">
            Stories from <span className="text-gold-text">Belly Full</span>
          </h2>
          <p className="text-lg text-muted-foreground">
            New dishes, kitchen stories and updates from our restaurant in Kishoreganj.
          </p>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 sm:gap-8 lg:grid-cols-3">
          {teasers.map((post) => {
            const img = sanitizeImageUrl(post.featured_image);
            const excerpt =
              post.excerpt ||
              (post.content ? `${post.content.replace(/\s+/g, " ").slice(0, 140)}…` : "");
            const date = post.published_at || post.created_at;
            return (
              <article
                key={post.id}
                className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-elegant transition-shadow hover:shadow-elegant-lg"
              >
                {img ? (
                  <img
                    src={img}
                    srcSet={supabaseImageSrcSet(img)}
                    sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
                    alt={post.title}
                    width={640}
                    height={360}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[16/9] w-full object-cover"
                  />
                ) : (
                  <div className="flex aspect-[16/9] w-full items-center justify-center bg-muted" aria-hidden="true">
                    <Newspaper className="h-10 w-10 text-muted-foreground" />
                  </div>
                )}
                <div className="flex min-w-0 flex-1 flex-col p-5 sm:p-6">
                  <p className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
                    <CalendarDays className="h-4 w-4" aria-hidden="true" />
                    {new Date(date).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "long",
                      year: "numeric",
                      timeZone: "Asia/Dhaka",
                    })}
                  </p>
                  <h3 className="mb-2 break-words font-display text-xl font-bold text-foreground">
                    {post.title}
                  </h3>
                  {excerpt && <p className="mb-4 flex-1 text-muted-foreground">{excerpt}</p>}
                  <Link
                    to={`/blog/${post.slug}`}
                    className="mt-auto inline-flex min-h-11 items-center gap-1 font-semibold text-primary hover:text-gold-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                  >
                    Read more <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>

        <div className="mt-10 text-center">
          <Link
            to="/blog"
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-primary hover:text-gold-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
          >
            View all stories <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
};

export default BlogTeasers;
