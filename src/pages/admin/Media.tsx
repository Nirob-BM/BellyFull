import { useState, useEffect, useRef } from 'react';
import { Upload, Trash2, Copy, Image, FileText, Film, Loader2, Search, Grid, List } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import { settingsValueReferencesUrl } from '@/lib/adminValidation';
import { mediaTypeGroup, paginate, formatDhakaDate, type MediaTypeFilter } from '@/lib/adminRemaining';
import { isSvgUpload, sniffMediaKind } from './uploadGuard';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, number> = {
  'image/jpeg': MAX_IMAGE_BYTES,
  'image/png': MAX_IMAGE_BYTES,
  'image/webp': MAX_IMAGE_BYTES,
  'image/gif': MAX_IMAGE_BYTES,
  'image/avif': MAX_IMAGE_BYTES,
  'video/mp4': MAX_VIDEO_BYTES,
  'video/webm': MAX_VIDEO_BYTES,
  'video/quicktime': MAX_VIDEO_BYTES,
  'application/pdf': MAX_IMAGE_BYTES,
  'application/msword': MAX_IMAGE_BYTES,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': MAX_IMAGE_BYTES,
};

// Extension is derived from sniffed bytes, never from the file name.
const EXT_FOR: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'image/gif': 'gif', 'image/avif': 'avif', 'video/mp4': 'mp4',
  'video/webm': 'webm', 'video/quicktime': 'mov',
  'application/pdf': 'pdf', 'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};
const validateUpload = async (file: File): Promise<{ error: string } | { ext: string }> => {
  if (isSvgUpload(file)) {
    return { error: `${file.name}: SVG is not allowed (it can carry script)` };
  }
  const limit = ALLOWED_TYPES[file.type];
  if (!limit) return { error: `${file.name}: file type not allowed (${file.type || 'unknown'})` };
  if (file.size === 0) return { error: `${file.name}: file is empty` };
  if (file.size > limit) {
    return { error: `${file.name}: too large (max ${Math.round(limit / (1024 * 1024))} MB)` };
  }
  // Bytes must match the claimed type (docx is a zip container).
  const sniffed = await sniffMediaKind(file);
  const docx = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  const ok = sniffed === file.type
    || (file.type === docx && sniffed === 'application/zip')
    || (file.type === 'video/quicktime' && sniffed === 'video/mp4');
  if (!ok) return { error: `${file.name}: file content does not match its type` };
  return { ext: EXT_FOR[file.type] || 'bin' };
};

interface MediaItem {
  id: string;
  name: string;
  url: string;
  type: string;
  size: number | null;
  created_at: string;
}

const Media = () => {
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [typeFilter, setTypeFilter] = useState<MediaTypeFilter>('all');
  const [page, setPage] = useState(0);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [deleteUsages, setDeleteUsages] = useState<string[] | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    fetchMedia();
  }, []);

  const fetchMedia = async () => {
    setIsLoading(true);
    // One extra row past the cap detects truncation instead of the
    // library silently stopping at Supabase's default row limit.
    const MEDIA_CAP = 1000;
    const { data, error } = await supabase
      .from('media_library')
      .select('*')
      .order('created_at', { ascending: false })
      .range(0, MEDIA_CAP);

    if (error) {
      toast({ title: 'Error fetching media', description: error.message, variant: 'destructive' });
    } else {
      setTruncated((data || []).length > MEDIA_CAP);
      setMedia((data || []).slice(0, MEDIA_CAP));
    }
    setIsLoading(false);
  };

  const handleUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    if (files.length === 0) return;

    setIsUploading(true);
    let uploaded = 0;
    const failures: string[] = [];

    for (const file of files) {
      const check = await validateUpload(file);
      if ('error' in check) {
        failures.push(check.error);
        continue;
      }
      const filePath = `uploads/${Date.now()}-${Math.random().toString(36).substring(7)}.${check.ext}`;

      const { error: uploadError } = await supabase.storage
        .from('media')
        .upload(filePath, file, { cacheControl: '2592000' });
      if (uploadError) {
        failures.push(`${file.name}: ${uploadError.message}`);
        continue;
      }

      const { data: urlData } = supabase.storage.from('media').getPublicUrl(filePath);
      const { error: dbError } = await supabase.from('media_library').insert({
        name: file.name,
        url: urlData.publicUrl,
        type: file.type.split('/')[0] || 'file',
        size: file.size,
      });
      if (dbError) {
        failures.push(`${file.name}: ${dbError.message}`);
        // Don't leave an orphaned file behind.
        await supabase.storage.from('media').remove([filePath]);
        continue;
      }
      uploaded++;
    }

    const failed = failures.length;
    toast({
      title: failed ? `${uploaded} uploaded, ${failed} failed` : 'Upload complete',
      description: failed ? failures.join('\n') : `${uploaded} file(s) uploaded`,
      variant: failed ? 'destructive' : undefined,
    });
    await fetchMedia();
    setIsUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };


  // Where is this file referenced? Deleting an in-use image breaks the live site.
  const findUsages = async (item: MediaItem): Promise<string[]> => {
    const usages: string[] = [];
    const countOf = async (label: string, query: PromiseLike<{ count: number | null; error: unknown }>) => {
      const { count, error } = await query;
      if (error) usages.push(`${label} (could not check — delete blocked for safety)`);
      else if (count) usages.push(`${label} (${count})`);
    };
    await Promise.all([
      countOf('menu item photos', supabase.from('menu_items').select('id', { count: 'exact', head: true }).eq('image_url', item.url)),
      countOf('menu item galleries', supabase.from('menu_items').select('id', { count: 'exact', head: true }).contains('images', [item.url])),
      countOf('category icons', supabase.from('categories').select('id', { count: 'exact', head: true }).eq('icon_url', item.url)),
      countOf('blog post images', supabase.from('blog_posts').select('id', { count: 'exact', head: true }).eq('featured_image', item.url)),
      countOf('event images', supabase.from('events').select('id', { count: 'exact', head: true }).eq('image_url', item.url)),
    ]);
    const { data: settings, error: settingsError } = await supabase.from('site_settings').select('key, value');
    if (settingsError) usages.push('site settings (could not check — delete blocked for safety)');
    else {
      const keys = (settings || []).filter((row) => settingsValueReferencesUrl(row.value, item.url)).map((row) => row.key);
      if (keys.length) usages.push(`site settings (${keys.join(', ')})`);
    }
    return usages;
  };

  const openDeleteDialog = async (item: MediaItem) => {
    setDeleteId(item.id);
    setDeleteUsages(null);
    setDeleteUsages(await findUsages(item));
  };

  const handleDelete = async () => {
    const item = media.find(m => m.id === deleteId);
    if (!item) return;
    setIsDeleting(true);
    const usagesNow = await findUsages(item);
    if (usagesNow.length > 0) {
      setDeleteUsages(usagesNow);
      setIsDeleting(false);
      toast({ title: 'File is in use', description: `"${item.name}" is used by ${usagesNow.join(', ')}. Remove those references first.`, variant: 'destructive' });
      return;
    }

    // Remove the record first so the list never shows a file that no longer exists.
    const { data: deleted, error } = await supabase.from('media_library').delete().eq('id', item.id).select('id');
    if (error || !deleted || deleted.length === 0) {
      setIsDeleting(false);
      toast({ title: 'Error deleting', description: error ? error.message : 'Record already gone — list refreshed; stored file left untouched.', variant: 'destructive' });
      if (!error) { setDeleteId(null); void fetchMedia(); }
      return;
    }
    setMedia(cur => cur.filter(m => m.id !== item.id));
    setDeleteId(null);

    const filePath = decodeURIComponent(item.url.split('/media/').pop() || '');
    const { error: storageError } = filePath
      ? await supabase.storage.from('media').remove([filePath])
      : { error: null };
    setIsDeleting(false);
    if (storageError) {
      toast({ title: 'Removed from library', description: 'The record is gone, but the stored file could not be cleaned up.', variant: 'destructive' });
    } else {
      toast({ title: 'Deleted', description: 'Media file removed successfully' });
    }
  };

  const copyToClipboard = (url: string) => {
    navigator.clipboard.writeText(url);
    toast({ title: 'Copied!', description: 'URL copied to clipboard' });
  };

  const formatFileSize = (bytes: number | null) => {
    if (!bytes) return 'Unknown size';
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  const getIcon = (type: string) => {
    if (type === 'image') return Image;
    if (type === 'video') return Film;
    return FileText;
  };

  const MEDIA_PAGE_SIZE = 24;
  const filteredMedia = media.filter(item =>
    item.name.toLowerCase().includes(searchQuery.toLowerCase()) &&
    (typeFilter === 'all' || mediaTypeGroup(item.type) === typeFilter)
  );
  const { pageItems: pagedMedia, pageCount, safePage } = paginate(filteredMedia, page, MEDIA_PAGE_SIZE);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">Media Library <span className="ml-2 align-middle rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">{media.length}</span></h1>
          <p className="text-muted-foreground">Upload and manage images and files</p>
        </div>
        <div className="flex gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,.pdf,.doc,.docx"
            onChange={handleUpload}
            className="hidden"
          />
          <Button onClick={() => fileInputRef.current?.click()} disabled={isUploading}>
            {isUploading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Upload className="h-4 w-4 mr-2" />}
            {isUploading ? 'Uploading...' : 'Upload Files'}
          </Button>
        </div>
      </div>

      {truncated && (
        <p role="alert" className="text-sm text-warning bg-warning/10 rounded-lg px-3 py-2">
          Showing the newest 1,000 files only — older files are not in this list or search.
        </p>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                aria-label="Search media files"
            placeholder="Search files..."
                value={searchQuery}
                onChange={(e) => { setSearchQuery(e.target.value); setPage(0); }}
                className="pl-10"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {([['all', 'All'], ['image', 'Images'], ['video', 'Videos'], ['document', 'Documents'], ['other', 'Other']] as [MediaTypeFilter, string][]).map(([value, label]) => (
                <Button
                  key={value}
                  size="sm"
                  className="h-10"
                  variant={typeFilter === value ? 'default' : 'outline'}
                  aria-pressed={typeFilter === value}
                  aria-label={`Filter media: ${label}`}
                  onClick={() => { setTypeFilter(value); setPage(0); }}
                >
                  {label}
                </Button>
              ))}
              <Button
                variant={viewMode === 'grid' ? 'default' : 'outline'}
                size="icon"
                aria-label="Grid view"
                aria-pressed={viewMode === 'grid'}
                onClick={() => setViewMode('grid')}
              >
                <Grid className="h-4 w-4" />
              </Button>
              <Button
                variant={viewMode === 'list' ? 'default' : 'outline'}
                size="icon"
                aria-label="List view"
                aria-pressed={viewMode === 'list'}
                onClick={() => setViewMode('list')}
              >
                <List className="h-4 w-4" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Media Grid/List */}
      {isLoading ? (
        <div className="flex justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : filteredMedia.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Image className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <p className="text-muted-foreground">
              {searchQuery ? 'No files match your search' : 'No files uploaded yet'}
            </p>
            {!searchQuery && (
              <Button className="mt-4" onClick={() => fileInputRef.current?.click()}>
                <Upload className="h-4 w-4 mr-2" /> Upload your first file
              </Button>
            )}
          </CardContent>
        </Card>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {pagedMedia.map((item) => {
            const IconComponent = getIcon(item.type);
            return (
              <Card key={item.id} className="group overflow-hidden">
                <div className="aspect-square relative bg-muted flex items-center justify-center">
                  {item.type === 'image' ? (
                    <img
                      src={item.url}
                      alt={item.name}
                      className="w-full h-full object-cover"
                      loading="lazy"
            decoding="async"/>
                  ) : (
                    <IconComponent className="h-12 w-12 text-muted-foreground" />
                  )}
                  <div className="absolute inset-0 bg-background/80 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-2">
                    <Button size="icon" variant="secondary" className="h-11 w-11" aria-label={`Copy link for ${item.name}`} title="Copy link" onClick={() => copyToClipboard(item.url)}>
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="destructive" className="h-11 w-11" aria-label={`Delete ${item.name}`} title="Delete file" onClick={() => void openDeleteDialog(item)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <CardContent className="p-3">
                  <p className="text-sm font-medium truncate" title={item.name}>{item.name}</p>
                  <p className="text-xs text-muted-foreground">{formatFileSize(item.size)}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardContent className="p-0">
            <table className="w-full table-fixed">
              <thead>
                <tr className="border-b border-border">
                  <th className="text-left py-3 px-4 font-medium text-muted-foreground">File</th>
                  <th className="text-left py-3 px-4 font-medium text-muted-foreground hidden sm:table-cell">Type</th>
                  <th className="text-left py-3 px-4 font-medium text-muted-foreground hidden sm:table-cell">Size</th>
                  <th className="text-left py-3 px-4 font-medium text-muted-foreground hidden md:table-cell">Uploaded</th>
                  <th className="w-28 text-right py-3 px-2 sm:px-4 font-medium text-muted-foreground">Actions</th>
                </tr>
              </thead>
              <tbody>
                {pagedMedia.map((item) => {
                  const IconComponent = getIcon(item.type);
                  return (
                    <tr key={item.id} className="border-b border-border/50 hover:bg-muted/50">
                      <td className="py-3 px-2 sm:px-4">
                        <div className="flex min-w-0 items-center gap-3">
                          <div className="h-10 w-10 shrink-0 rounded bg-muted flex items-center justify-center overflow-hidden">
                            {item.type === 'image' ? (
                              <img src={item.url} alt="" className="w-full h-full object-cover"
            loading="lazy"
            decoding="async"/>
                            ) : (
                              <IconComponent className="h-5 w-5 text-muted-foreground" />
                            )}
                          </div>
                          <span className="min-w-0 flex-1 truncate font-medium" title={item.name}>{item.name}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-muted-foreground capitalize hidden sm:table-cell">{item.type}</td>
                      <td className="py-3 px-4 text-muted-foreground hidden sm:table-cell">{formatFileSize(item.size)}</td>
                      <td className="py-3 px-4 text-muted-foreground hidden md:table-cell">
                        {formatDhakaDate(item.created_at)}
                      </td>
                      <td className="py-3 px-2 sm:px-4">
                        <div className="flex justify-end gap-1">
                          <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0" aria-label="Copy link" onClick={() => copyToClipboard(item.url)}>
                            <Copy className="h-4 w-4" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0" aria-label="Delete file" onClick={() => void openDeleteDialog(item)}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}

      {pageCount > 1 && (
        <div className="flex items-center justify-center gap-2">
          <Button variant="outline" className="h-10" disabled={safePage === 0} onClick={() => setPage(safePage - 1)}>
            Previous
          </Button>
          <span className="text-sm text-muted-foreground" role="status">
            Page {safePage + 1} of {pageCount} · {filteredMedia.length} file(s)
          </span>
          <Button variant="outline" className="h-10" disabled={safePage >= pageCount - 1} onClick={() => setPage(safePage + 1)}>
            Next
          </Button>
        </div>
      )}

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => { if (!o) { setDeleteId(null); setDeleteUsages(null); } }}
        title={`Delete "${media.find((m) => m.id === deleteId)?.name ?? 'this file'}"?`}
        description={
          deleteUsages === null
            ? 'Checking whether this file is used on the website…'
            : deleteUsages.length > 0
              ? `This file is still used by ${deleteUsages.join(', ')}. Deleting it would break those images, so delete is blocked. Remove the references first, then delete.`
              : 'This file is not used anywhere we checked (menu items, categories, blog, events, site settings). It will be permanently deleted and cannot be undone.'
        }
        loading={isDeleting}
        confirmDisabled={deleteUsages === null || deleteUsages.length > 0}
        onConfirm={handleDelete}
      />
    </div>
  );
};

export default Media;
