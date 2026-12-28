import { useEffect, useState } from 'react';
import { generateSlug } from '@/lib/slug';
import { slugForTitle, uniqueSlug, formatDhakaDate, dhakaDayKey } from '@/lib/adminRemaining';
import { motion } from 'framer-motion';
import { Plus, Pencil, Trash2, Eye, EyeOff, Search } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import ConfirmDialog from '@/components/admin/ConfirmDialog';

interface BlogPost {
  id: string;
  title: string;
  slug: string;
  content: string | null;
  excerpt: string | null;
  featured_image: string | null;
  is_published: boolean | null;
  published_at: string | null;
  created_at: string;
}

const BlogPosts = () => {
  const [posts, setPosts] = useState<BlogPost[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<BlogPost | null>(null);
  const [formData, setFormData] = useState({
    title: '',
    slug: '',
    content: '',
    excerpt: '',
    featured_image: '',
    is_published: false,
  });
  const { toast } = useToast();

  useEffect(() => {
    fetchPosts();
  }, []);

  const fetchPosts = async () => {
    const { data, error } = await supabase
      .from('blog_posts')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      toast({ title: 'Error', description: 'Failed to fetch posts', variant: 'destructive' });
    } else {
      setPosts(data || []);
    }
    setIsLoading(false);
  };


  const [titleError, setTitleError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const openAddDialog = () => {
    setTitleError('');
    setEditingPost(null);
    setFormData({
      title: '',
      slug: '',
      content: '',
      excerpt: '',
      featured_image: '',
      is_published: false,
    });
    setIsDialogOpen(true);
  };

  const openEditDialog = (post: BlogPost) => {
    setTitleError('');
    setEditingPost(post);
    setFormData({
      title: post.title,
      slug: post.slug,
      content: post.content || '',
      excerpt: post.excerpt || '',
      featured_image: post.featured_image || '',
      is_published: post.is_published || false,
    });
    setIsDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;
    const title = formData.title.trim();
    if (!title) {
      setTitleError('Title is required.');
      return;
    }
    setTitleError('');
    setIsSaving(true);

    // Slug rules: a published post keeps its slug (title edits must not break
    // the live URL); Bangla-only titles fall back to post-<date>; duplicates
    // get -2/-3 suffixes instead of colliding.
    const slugTouched = formData.slug.trim() && formData.slug.trim() !== editingPost?.slug;
    const baseSlug = editingPost?.is_published && !slugTouched
      ? editingPost.slug
      : generateSlug(formData.slug) || slugForTitle(title, dhakaDayKey(new Date()).replace(/-/g, ''));
    const slug = uniqueSlug(
      baseSlug,
      posts.filter((p) => p.id !== editingPost?.id).map((p) => p.slug),
    );
    if (slug !== formData.slug) setFormData((cur) => ({ ...cur, slug }));

    const postData = {
      title,
      slug,
      content: formData.content || null,
      excerpt: formData.excerpt || null,
      featured_image: formData.featured_image || null,
      is_published: formData.is_published,
      published_at: !formData.is_published
        ? null
        : editingPost?.is_published && editingPost.published_at
          ? editingPost.published_at
          : new Date().toISOString(),
    };

    if (editingPost) {
      const { data: updated, error } = await supabase
        .from('blog_posts')
        .update(postData)
        .eq('id', editingPost.id)
        .select('id');

      if (error || !updated || updated.length === 0) {
        toast({ title: 'Error', description: error ? 'Failed to update post' : 'Post not found (already deleted?) — nothing was changed.', variant: 'destructive' });
      } else {
        toast({ title: 'Success', description: 'Post updated successfully' });
        fetchPosts();
        setIsDialogOpen(false);
      }
    } else {
      const { error } = await supabase.from('blog_posts').insert([postData]);

      if (error) {
        toast({ title: 'Error', description: 'Failed to create post', variant: 'destructive' });
      } else {
        toast({ title: 'Success', description: 'Post created successfully' });
        fetchPosts();
        setIsDialogOpen(false);
      }
    }
    setIsSaving(false);
  };

  const deletePost = async () => {
    if (!deleteId) return;
    setIsDeleting(true);
    const { data: deleted, error } = await supabase.from('blog_posts').delete().eq('id', deleteId).select('id');
    setIsDeleting(false);

    if (error || !deleted || deleted.length === 0) {
      toast({ title: 'Error', description: error ? 'Failed to delete post' : 'Post already gone — list refreshed.', variant: 'destructive' });
      if (!error) { setDeleteId(null); fetchPosts(); }
    } else {
      setDeleteId(null);
      toast({ title: 'Success', description: 'Post deleted' });
      fetchPosts();
    }
  };

  const togglePublish = async (post: BlogPost) => {
    const newStatus = !post.is_published;
    const { data: toggled, error } = await supabase
      .from('blog_posts')
      .update({ 
        is_published: newStatus,
        published_at: newStatus ? post.published_at || new Date().toISOString() : post.published_at,
      })
      .eq('id', post.id)
      .select('id');

    if (error || !toggled || toggled.length === 0) {
      toast({ title: 'Error', description: error ? 'Failed to update post' : 'Post not found — nothing was changed.', variant: 'destructive' });
    } else {
      toast({ title: 'Success', description: newStatus ? 'Post published' : 'Post unpublished' });
      fetchPosts();
    }
  };

  const filteredPosts = posts.filter(post =>
    post.title.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-foreground">Blog Posts <span className="ml-2 align-middle rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">{posts.length}</span></h1>
          <p className="text-muted-foreground">Create and manage blog posts</p>
        </div>
        <Button onClick={openAddDialog} className="bg-primary text-primary-foreground">
          <Plus className="h-4 w-4 mr-2" /> New Post
        </Button>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          aria-label="Search blog posts"
            placeholder="Search posts..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="pl-9"
        />
      </div>

      {/* Posts List */}
      {isLoading ? (
        <div className="text-center py-12">Loading...</div>
      ) : filteredPosts.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            No blog posts found
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4">
          {filteredPosts.map((post, index) => (
            <motion.div
              key={post.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: index * 0.05 }}
            >
              <Card>
                <CardContent className="p-6">
                  <div className="flex flex-col lg:flex-row lg:items-center gap-4">
                    {post.featured_image && (
                      <img
                        src={post.featured_image}
                        alt={post.title}
                        className="w-full lg:w-32 h-24 object-cover rounded-lg"
            loading="lazy"
            decoding="async"/>
                    )}
                    <div className="flex-1">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="font-semibold text-lg text-foreground">{post.title}</h3>
                        <Badge className={post.is_published ? 'bg-success/15 text-success' : 'bg-muted text-muted-foreground'}>
                          {post.is_published ? 'Published' : 'Draft'}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground line-clamp-2">{post.excerpt}</p>
                      <p className="text-xs text-muted-foreground mt-2">
                        Created: {formatDhakaDate(post.created_at)}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-2">
                      <Button
                        variant="outline"
                        className="h-10 w-10 p-0"
                        aria-label={post.is_published ? 'Unpublish post' : 'Publish post'}
                        onClick={() => togglePublish(post)}
                      >
                        {post.is_published ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </Button>
                      <Button variant="outline" className="h-10 w-10 p-0" aria-label="Edit post" onClick={() => openEditDialog(post)}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        className="h-10 w-10 p-0 text-destructive"
                        aria-label="Delete post"
                        onClick={() => setDeleteId(post.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </div>
      )}

      {/* Add/Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={(o) => !isSaving && setIsDialogOpen(o)}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingPost ? 'Edit Post' : 'New Post'}</DialogTitle>
          </DialogHeader>
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="title">Title *</Label>
              <Input
                id="title"
                value={formData.title}
                onChange={(e) => {
                  // Only auto-fill the slug for a brand-new post. Editing an
                  // existing (especially published) post must not rewrite its URL.
                  setFormData({
                    ...formData,
                    title: e.target.value,
                    slug: editingPost ? formData.slug : slugForTitle(e.target.value, dhakaDayKey(new Date()).replace(/-/g, '')),
                  });
                  setTitleError('');
                }}
                aria-invalid={Boolean(titleError)}
                aria-describedby={titleError ? 'post-title-error' : undefined}
              />
              {titleError && (
                <p id="post-title-error" role="alert" className="text-sm text-destructive">{titleError}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="slug">URL Slug</Label>
              <Input
                id="slug"
                aria-describedby="slug-hint"
                value={formData.slug}
                onChange={(e) => setFormData({ ...formData, slug: e.target.value })}
              />
              <p id="slug-hint" className="text-xs text-muted-foreground">
                {editingPost?.is_published
                  ? 'This post is published — changing the slug changes its live URL. Leave it as-is unless you mean to.'
                  : 'Auto-filled from the title. Bangla-only titles get a post-date slug. Duplicates get a number suffix.'}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="excerpt">Excerpt</Label>
              <Textarea
                id="excerpt"
                value={formData.excerpt}
                onChange={(e) => setFormData({ ...formData, excerpt: e.target.value })}
                rows={2}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="content">Content</Label>
              <Textarea
                id="content"
                value={formData.content}
                onChange={(e) => setFormData({ ...formData, content: e.target.value })}
                rows={10}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="featured_image">Featured Image URL</Label>
              <Input
                id="featured_image"
                value={formData.featured_image}
                onChange={(e) => setFormData({ ...formData, featured_image: e.target.value })}
              />
            </div>

            <div className="flex items-center justify-between">
              <Label htmlFor="is_published">Publish Now</Label>
              <Switch
                id="is_published"
                checked={formData.is_published}
                onCheckedChange={(checked) => setFormData({ ...formData, is_published: checked })}
              />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setIsDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSaving} className="bg-primary text-primary-foreground">
                {isSaving ? 'Saving…' : `${editingPost ? 'Update' : 'Create'} Post`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title="Delete this post?"
        description="This action cannot be undone."
        loading={isDeleting}
        onConfirm={deletePost}
      />
    </div>
  );
};

export default BlogPosts;
