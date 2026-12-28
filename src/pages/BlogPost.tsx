import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import Seo from "@/components/Seo";
import { ArrowLeft, CalendarDays, Loader2 } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeImageUrl } from "@/lib/imageUrl";
import { supabaseImageSrcSet } from "@/lib/publicFrontend";
import { ErrorRetry } from "@/components/PublicState";

interface BlogPostData {
  title: string;
  slug: string;
  excerpt: string | null;
  content: string | null;
  featured_image: string | null;
  published_at: string | null;
  created_at: string;
}

/** Strip common markdown markers; content is rendered as plain text. */
const stripMarkdown = (text: string): string =>
  text
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/__([^_]+)__/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/_([^_]+)_/g, "$1")
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/^>\s?/gm, "")
    .replace(/^[-*+]\s+/gm, "• ");

const BlogPost = () => {
  const { slug } = useParams<{ slug: string }>();
  const [post, setPost] = useState<BlogPostData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const requestSeq = useRef(0);

  const loadPost = useCallback(async () => {
    const seq = ++requestSeq.current;
    if (!slug) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(false);
    const { data, error } = await supabase
      .from("blog_posts")
      .select("title,slug,excerpt,content,featured_image,published_at,created_at")
      .eq("slug", slug)
      .eq("is_published", true)
      .maybeSingle();
    if (seq !== requestSeq.current) return;
    if (error) {
      setLoadError(true);
      setPost(null);
    } else {
      setPost((data as BlogPostData) || null);
    }
    setLoading(false);
  }, [slug]);

  useEffect(() => {
    void loadPost();
  }, [loadPost]);

  const img = post ? sanitizeImageUrl(post.featured_image) : null;
  const description =
    post?.excerpt ||
    (post?.content ? post.content.replace(/\s+/g, " ").slice(0, 155) : "Belly Full Restaurant blog");
  const paragraphs = stripMarkdown(post?.content || "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

  return (
    <div className="min-h-screen bg-background">
      <Seo
        title={post ? `${post.title} — Belly Full Blog` : "Blog — Belly Full Restaurant"}
        description={stripMarkdown(description)}
        path={post ? `/blog/${post.slug}` : "/blog"}
        ogTitle={post ? post.title : undefined}
        image={img}
        type="article"
        noindex={!loading && !post}
      >
        {post && (
          <script type="application/ld+json">
            {JSON.stringify({
              "@context": "https://schema.org",
              "@type": "BlogPosting",
              headline: post.title,
              description: stripMarkdown(description),
              image: img ?? undefined,
              datePublished: post.published_at || post.created_at,
              author: { "@type": "Organization", name: "Belly Full" },
              publisher: {
                "@type": "Organization",
                name: "Belly Full",
                logo: {
                  "@type": "ImageObject",
                  url: "https://bellyfull.lovable.app/icon-512-maskable.png",
                },
              },
              mainEntityOfPage: `https://bellyfull.lovable.app/blog/${post.slug}`,
            })}
          </script>
        )}
      </Seo>
      <Header />
      <main className="pb-20 pt-28">
        <div className="container">
          {loading ? (
            <div className="flex justify-center py-16" role="status" aria-label="Loading blog post">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
          ) : loadError ? (
            <ErrorRetry
              message="We couldn't load this story right now. Please check your connection and try again."
              onRetry={() => void loadPost()}
              isRetrying={loading}
            />
          ) : !post ? (
            <div className="mx-auto max-w-md rounded-2xl border border-border bg-card p-10 text-center shadow-elegant">
              <h1 className="mb-2 font-display text-2xl font-bold">Post not found</h1>
              <p className="mb-6 text-muted-foreground">This story may have been moved or unpublished.</p>
              <Button asChild>
                <Link to="/blog">Back to blog</Link>
              </Button>
            </div>
          ) : (
            <article className="mx-auto max-w-3xl">
              <Link to="/blog" className="mb-6 inline-flex items-center gap-1 font-semibold text-primary hover:text-gold-text">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to blog
              </Link>
              <h1 className="mb-3 font-display text-4xl font-bold text-foreground md:text-5xl">{post.title}</h1>
              <p className="mb-8 flex items-center gap-2 text-muted-foreground">
                <CalendarDays className="h-4 w-4" aria-hidden="true" />
                {new Date(post.published_at || post.created_at).toLocaleDateString("en-GB", {
                  day: "numeric",
                  month: "long",
                  year: "numeric",
                  timeZone: "Asia/Dhaka",
                })}
              </p>
              {Date.now() - new Date(post.published_at || post.created_at).getTime() >
                180 * 24 * 60 * 60 * 1000 && (
                <p className="mb-8 rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground" role="note">
                  This story is from our archive — menu items and prices may have changed since it was published.
                </p>
              )}
              {img && (
                <img
                  src={img}
                  srcSet={supabaseImageSrcSet(img, [480, 720, 960, 1280])}
                  sizes="(min-width: 768px) 768px, 100vw"
                  alt={post.title}
                  width={1280}
                  height={720}
                  decoding="async"
                  className="mb-8 aspect-[16/9] w-full rounded-2xl object-cover shadow-elegant"
                />
              )}
              <div className="space-y-5 text-lg leading-relaxed text-foreground">
                {paragraphs.length > 0 ? (
                  paragraphs.map((p, i) => <p key={i}>{p}</p>)
                ) : (
                  <p className="text-muted-foreground">{post.excerpt || ""}</p>
                )}
              </div>
            </article>
          )}
        </div>
      </main>
      <Footer />
    </div>
  );
};

export default BlogPost;
