import { Link } from "react-router-dom";
import Seo from "@/components/Seo";
import { ArrowRight, CalendarDays, Loader2, Newspaper } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { usePublishedBlogPosts, type PublishedBlogPost } from "@/hooks/usePublicData";
import { sanitizeImageUrl } from "@/lib/imageUrl";
import { supabaseImageSrcSet } from "@/lib/publicFrontend";
import { ErrorRetry } from "@/components/PublicState";

type BlogPost = PublishedBlogPost;

const formatDate = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "Asia/Dhaka",
      })
    : "";

const BlogGrid = ({ posts }: { posts: BlogPost[] }) => (
<div className="grid gap-5 sm:grid-cols-2 sm:gap-8 lg:grid-cols-3">
  {posts.map((post) => {
    const img = sanitizeImageUrl(post.featured_image);
    const excerpt =
      post.excerpt ||
      (post.content ? `${post.content.replace(/\s+/g, " ").slice(0, 140)}…` : "");
    return (
      <article
        key={post.id}
        className="flex min-w-0 flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-elegant transition-shadow hover:shadow-elegant-lg"
      >
        {img ? (
          <img src={img} srcSet={supabaseImageSrcSet(img)} sizes="(min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw" alt={post.title} width={640} height={360} loading="lazy" decoding="async" className="aspect-[16/9] w-full object-cover" />
        ) : (
          <div className="flex aspect-[16/9] w-full items-center justify-center bg-muted" aria-hidden="true">
            <Newspaper className="h-10 w-10 text-muted-foreground" />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col p-5 sm:p-6">
          <p className="mb-2 flex items-center gap-2 text-sm text-muted-foreground">
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
            {formatDate(post.published_at || post.created_at)}
          </p>
          <h2 className="mb-2 break-words font-display text-xl font-bold text-foreground">{post.title}</h2>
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
);

const Blog = () => {
  // Same shared query as the homepage teasers — one source of posts.
  const { data, isLoading: loading, isError: error, refetch, isRefetching } = usePublishedBlogPosts();
  const posts = data ?? [];

  return (
    <div className="min-h-screen bg-background">
      <Seo title="Blog — Belly Full Restaurant, Kishoreganj" description="Stories, dishes and updates from Belly Full Restaurant in Kishoreganj." path="/blog" ogTitle="Blog — Belly Full Restaurant" />
      <Header />
      <main className="pt-28 pb-[calc(6rem+env(safe-area-inset-bottom))] sm:pb-20">
        <div className="container">
          <div className="mx-auto mb-12 max-w-2xl text-center">
            <span className="mb-4 inline-block rounded-full bg-secondary/20 px-4 py-1.5 text-sm font-medium text-secondary-foreground">
              Our Blog
            </span>
            <h1 className="mb-4 font-display text-3xl font-bold text-foreground sm:text-4xl md:text-5xl">
              Stories from <span className="text-gold-text">Belly Full</span>
            </h1>
            <p className="text-lg text-muted-foreground">
              New dishes, kitchen stories and updates from our restaurant in Kishoreganj.
            </p>
          </div>

          {loading ? (
            <div className="flex justify-center py-16" role="status" aria-label="Loading blog posts">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : error ? (
            <ErrorRetry
              message="We couldn't load our blog posts right now. Please check your connection and try again."
              onRetry={() => void refetch()}
              isRetrying={isRefetching}
            />
          ) : posts.length > 0 && Date.now() - new Date(posts[0].published_at || posts[0].created_at).getTime() > 180 * 24 * 60 * 60 * 1000 ? (
            <>
              <p className="mx-auto mb-8 max-w-2xl rounded-xl border border-border bg-card px-4 py-3 text-center text-sm text-muted-foreground" role="note">
                These stories are from our archive — menu items and prices may have changed since they were published.
              </p>
              <BlogGrid posts={posts} />
            </>
          ) : posts.length === 0 ? (
            <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-10 text-center shadow-elegant">
              <h2 className="mb-2 font-display text-2xl font-bold">Coming soon</h2>
              <p className="text-muted-foreground">
                We're preparing our first stories. Please check back soon!
              </p>
            </div>
          ) : (
            <BlogGrid posts={posts} />
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default Blog;
