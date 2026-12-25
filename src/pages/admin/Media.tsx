import { useState, useEffect, useRef } from 'react';
import { Upload, Trash2, Copy, Image, FileText, Film, Loader2, Search, Grid, List } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import ConfirmDialog from '@/components/admin/ConfirmDialog';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const ALLOWED_TYPES: Record<string, number> = {
  'image/jpeg': MAX_IMAGE_BYTES,
  'image/png': MAX_IMAGE_BYTES,
  'image/webp': MAX_IMAGE_BYTES,
  'image/gif': MAX_IMAGE_BYTES,
  'image/avif': MAX_IMAGE_BYTES,
  'image/svg+xml': MAX_IMAGE_BYTES,
  'video/mp4': MAX_VIDEO_BYTES,
  'video/webm': MAX_VIDEO_BYTES,
  'video/quicktime': MAX_VIDEO_BYTES,
  'application/pdf': MAX_IMAGE_BYTES,
  'application/msword': MAX_IMAGE_BYTES,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': MAX_IMAGE_BYTES,
};

const validateUpload = (file: File): string | null => {
  const limit = ALLOWED_TYPES[file.type];
  if (!limit) return `${file.name}: file type not allowed (${file.type || 'unknown'})`;
  if (file.size === 0) return `${file.name}: file is empty`;
  if (file.size > limit) {
    return `${file.name}: too large (max ${Math.round(limit / (1024 * 1024))} MB)`;
  }
  return null;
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
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    fetchMedia();
  }, []);

  const fetchMedia = async () => {
    setIsLoading(true);
    const { data, error } = await supabase
      .from('media_library')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      toast({ title: 'Error fetching media', description: error.message, variant: 'destructive' });
    } else {
      setMedia(data || []);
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
      const validationError = validateUpload(file);
      if (validationError) {
        failures.push(validationError);
        continue;
      }
      const fileExt = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
      const filePath = `uploads/${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;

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

  const handleDelete = async () => {
    const item = media.find(m => m.id === deleteId);
    if (!item) return;
    setIsDeleting(true);

    // Remove the record first so the list never shows a file that no longer exists.
    const { error } = await supabase.from('media_library').delete().eq('id', item.id);
    if (error) {
      setIsDeleting(false);
      toast({ title: 'Error deleting', description: error.message, variant: 'destructive' });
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

  const filteredMedia = media.filter(item =>
    item.name.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold">Media Library</h1>
          <p className="text-muted-foreground">Upload and manage images and files</p>
        </div>
        <div className="flex gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/svg+xml,video/mp4,video/webm,video/quicktime,.pdf,.doc,.docx"
            onChange={handleUpload}
            className="hidden"
          />
          <Button onClick={() => fileInputRef.current?.click()} disabled={isUploading}>
            {isUploading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Upload className="h-4 w-4 mr-2" />}
            {isUploading ? 'Uploading...' : 'Upload Files'}
          </Button>
        </div>
      </div>

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-4 items-center justify-between">
            <div className="relative w-full sm:w-80">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search files..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-10"
              />
            </div>
            <div className="flex gap-2">
              <Button
                variant={viewMode === 'grid' ? 'default' : 'outline'}
                size="icon"
                onClick={() => setViewMode('grid')}
              >
                <Grid className="h-4 w-4" />
              </Button>
              <Button
                variant={viewMode === 'list' ? 'default' : 'outline'}
                size="icon"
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
          {filteredMedia.map((item) => {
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
                    <Button size="icon" variant="secondary" onClick={() => copyToClipboard(item.url)}>
                      <Copy className="h-4 w-4" />
                    </Button>
                    <Button size="icon" variant="destructive" onClick={() => setDeleteId(item.id)}>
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
                {filteredMedia.map((item) => {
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
                        {new Date(item.created_at).toLocaleDateString()}
                      </td>
                      <td className="py-3 px-2 sm:px-4">
                        <div className="flex justify-end gap-1">
                          <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0" aria-label="Copy link" onClick={() => copyToClipboard(item.url)}>
                            <Copy className="h-4 w-4" />
                          </Button>
                          <Button size="icon" variant="ghost" className="h-10 w-10 shrink-0" aria-label="Delete file" onClick={() => setDeleteId(item.id)}>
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

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={!!deleteId}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title="Delete this file?"
        description="This action cannot be undone. The file will be permanently deleted."
        loading={isDeleting}
        onConfirm={handleDelete}
      />
    </div>
  );
};

export default Media;
