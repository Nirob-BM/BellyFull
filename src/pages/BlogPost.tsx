import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { ArrowLeft, CalendarDays, Loader2 } from "lucide-react";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeImageUrl } from "@/lib/imageUrl";

interface BlogPostData {
  title: string;
  slug: string;
  excerpt: string | null;
  content: string | null;
  featured_image: string | null;
  published_at: string | null;
  created_at: string;
}

const BlogPost = () => {
  const { slug } = useParams<{ slug: string }>();
  const [post, setPost] = useState<BlogPostData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (!slug) {
        setLoading(false);
        return;
      }
      const { data } = await supabase
        .from("blog_posts")
        .select("title,slug,excerpt,content,featured_image,published_at,created_at")
        .eq("slug", slug)
        .eq("is_published", true)
        .maybeSingle();
      setPost((data as BlogPostData) || null);
      setLoading(false);
    })();
  }, [slug]);

  const img = post ? sanitizeImageUrl(post.featured_image) : null;
  const description =
    post?.excerpt ||
    (post?.content ? post.content.replace(/\s+/g, " ").slice(0, 155) : "Belly Full Restaurant blog");
  const paragraphs = (post?.content || "").split(/\n{2,}/).filter(Boolean);

  return (
    <div className="min-h-screen bg-background">
      <Helmet>
        <title>{post ? `${post.title} — Belly Full Blog` : "Blog — Belly Full Restaurant"}</title>
        <meta name="description" content={description} />
        {post && <link rel="canonical" href={`https://bellyfull.lovable.app/blog/${post.slug}`} />}
        {post && <meta property="og:title" content={post.title} />}
        {post && <meta property="og:description" content={description} />}
        {post && <meta property="og:url" content={`https://bellyfull.lovable.app/blog/${post.slug}`} />}
        {img && <meta property="og:image" content={img} />}
      </Helmet>
      <Header />
      <main className="pb-20 pt-28">
        <div className="container">
          {loading ? (
            <div className="flex justify-center py-16" role="status" aria-label="Loading blog post">
              <Loader2 className="h-8 w-8 animate-spin text-primary" />
            </div>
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
              <Link to="/blog" className="mb-6 inline-flex items-center gap-1 font-semibold text-primary hover:text-secondary">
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
              {img && (
                <img src={img} alt={post.title} decoding="async" className="mb-8 max-h-[28rem] w-full rounded-2xl object-cover shadow-elegant" />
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
