import { useEffect, useState, useRef } from 'react';
import { motion } from 'framer-motion';
import { Plus, Pencil, Trash2, Star, Flame, Leaf, Search, Upload, X, Loader2, GripVertical, Copy, Image as ImageIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent } from '@/components/ui/card';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import ConfirmDialog from '@/components/admin/ConfirmDialog';
import MenuThumb from '@/components/admin/MenuThumb';
import { sanitizeImageUrl } from '@/lib/imageUrl';
import { duplicateMenuItemPayload } from '@/lib/adminRemaining';
import { validateImageUpload } from './uploadGuard';

interface MenuItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  category: string;
  image_url: string | null;
  images: string[] | null;
  is_popular: boolean | null;
  is_spicy: boolean | null;
  is_veg: boolean | null;
  is_active: boolean | null;
  sort_order: number | null;
  ingredients: string[] | null;
  allergens: string[] | null;
  spice_level: number | null;
  prep_time_minutes: number | null;
}

interface Category {
  id: string;
  name: string;
  icon_url: string | null;
  is_visible: boolean;
  sort_order: number;
}

const toList = (value: string): string[] | null => {
  const items = value.split(',').map((v) => v.trim()).filter(Boolean);
  return items.length > 0 ? items : null;
};

const MenuManager = () => {
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    price: '',
    category: '',
    image_url: '',
    images: [] as string[],
    is_popular: false,
    is_spicy: false,
    is_veg: false,
    is_active: true,
    ingredients: '',
    allergens: '',
    spice_level: '0',
    prep_time_minutes: '',
  });
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const savingRef = useRef(false);
  const [fieldErrors, setFieldErrors] = useState<{ name?: string; price?: string; category?: string }>({});
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [draggedImageIndex, setDraggedImageIndex] = useState<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const multiFileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  const handleImageUpload = async (event: React.ChangeEvent<HTMLInputElement>, isMultiple: boolean = false) => {
    const files = event.target.files;
    if (!files || files.length === 0 || isUploading) return;

    setIsUploading(true);

    try {
      const uploadedUrls: string[] = [];

      // Gallery cap is enforced here too, not just by disabling the
      // button: selecting 10 files at once must not add 10 images.
      const room = isMultiple ? Math.max(0, 4 - formData.images.length) : 1;
      const selected = Array.from(files).slice(0, room);
      if (selected.length < files.length) {
        toast({ title: 'Gallery limit', description: `Only ${room} more image(s) fit (max 4). Extra files were skipped.`, variant: 'destructive' });
      }
      for (const file of selected) {
        // Magic-byte check; SVG rejected (script-carrying XML).
        const check = await validateImageUpload(file, 5 * 1024 * 1024);
        if ('error' in check) {
          toast({ title: 'Invalid file', description: check.error, variant: 'destructive' });
          continue;
        }
        const fileName = `menu-${Date.now()}-${Math.random().toString(36).substring(7)}.${check.ext}`;
        const filePath = `menu-items/${fileName}`;

        // Upload to Supabase storage
        const { error: uploadError } = await supabase.storage
          .from('media')
          .upload(filePath, file, { cacheControl: '2592000' });

        if (uploadError) {
          toast({ title: 'Upload failed', description: uploadError.message, variant: 'destructive' });
          continue;
        }

        // Get public URL
        const { data: urlData } = supabase.storage.from('media').getPublicUrl(filePath);
        uploadedUrls.push(urlData.publicUrl);
      }

      if (uploadedUrls.length > 0) {
        // Functional update: keeps anything typed while the upload was running.
        setFormData((prev) =>
          isMultiple
            ? { ...prev, images: [...prev.images, ...uploadedUrls].slice(0, 4), image_url: prev.image_url || uploadedUrls[0] }
            : { ...prev, image_url: uploadedUrls[0] },
        );
        toast({ title: 'Uploaded', description: `${uploadedUrls.length} image(s) uploaded successfully` });
      }
    } catch (error) {
      toast({ title: 'Upload failed', description: error instanceof Error ? error.message : 'Upload failed', variant: 'destructive' });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
      if (multiFileInputRef.current) multiFileInputRef.current.value = '';
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const fetchData = async () => {
    // Fetch categories and menu items in parallel
    const [categoriesResult, menuResult] = await Promise.all([
      supabase
        .from('categories')
        .select('*')
        .order('sort_order', { ascending: true }),
      supabase
        .from('menu_items')
        .select('*')
        .order('sort_order', { ascending: true })
    ]);
    
    if (categoriesResult.error) {
      toast({ title: 'Error', description: 'Failed to fetch categories', variant: 'destructive' });
    } else {
      setCategories(categoriesResult.data || []);
      // Set default category for new items
      if (categoriesResult.data && categoriesResult.data.length > 0 && !formData.category) {
        setFormData(prev => ({ ...prev, category: categoriesResult.data[0].name }));
      }
    }
    
    if (menuResult.error) {
      toast({ title: 'Error', description: 'Failed to fetch menu items', variant: 'destructive' });
    } else {
      setMenuItems(menuResult.data || []);
    }
    setIsLoading(false);
  };

  const fetchMenuItems = async () => {
    const { data, error } = await supabase
      .from('menu_items')
      .select('*')
      .order('sort_order', { ascending: true });
    
    if (error) {
      toast({ title: 'Error', description: 'Failed to fetch menu items', variant: 'destructive' });
    } else {
      setMenuItems(data || []);
    }
  };

  const openAddDialog = () => {
    setFieldErrors({});
    setEditingItem(null);
    setFormData({
      name: '',
      description: '',
      price: '',
      category: categories.length > 0 ? categories[0].name : '',
      image_url: '',
      images: [],
      is_popular: false,
      is_spicy: false,
      is_veg: false,
      is_active: true,
      ingredients: '',
      allergens: '',
      spice_level: '0',
      prep_time_minutes: '',
    });
    setIsDialogOpen(true);
  };

  const openEditDialog = (item: MenuItem) => {
    setFieldErrors({});
    setEditingItem(item);
    setFormData({
      name: item.name,
      description: item.description || '',
      price: item.price.toString(),
      category: item.category,
      image_url: item.image_url || '',
      images: item.images || [],
      is_popular: item.is_popular || false,
      is_spicy: item.is_spicy || false,
      is_veg: item.is_veg || false,
      is_active: item.is_active ?? true,
      ingredients: (item.ingredients || []).join(', '),
      allergens: (item.allergens || []).join(', '),
      spice_level: String(item.spice_level ?? 0),
      prep_time_minutes: item.prep_time_minutes != null ? String(item.prep_time_minutes) : '',
    });
    setIsDialogOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingRef.current || isUploading) return;

    const name = formData.name.trim();
    const price = Number(formData.price);
    const errors: typeof fieldErrors = {};
    if (!name) errors.name = 'Enter a dish name.';
    if (!formData.price.trim() || !Number.isFinite(price) || price <= 0) errors.price = 'Enter a price above ৳0.';
    if (!formData.category || !categories.some((c) => c.name === formData.category)) errors.category = 'Choose a category.';
    setFieldErrors(errors);
    if (Object.keys(errors).length) return;

    savingRef.current = true;
    setIsSaving(true);

    const itemData = {
      name,
      description: formData.description.trim() || null,
      price,
      category: formData.category,
      image_url: sanitizeImageUrl(formData.image_url.trim()) || null,
      images: formData.images.length > 0 ? formData.images.slice(0, 4) : null,
      is_popular: formData.is_popular,
      is_spicy: formData.is_spicy,
      is_veg: formData.is_veg,
      is_active: formData.is_active,
      ingredients: toList(formData.ingredients),
      allergens: toList(formData.allergens),
      spice_level: Math.min(3, Math.max(0, parseInt(formData.spice_level || '0', 10) || 0)),
      prep_time_minutes: formData.prep_time_minutes ? Math.max(0, parseInt(formData.prep_time_minutes, 10) || 0) : null,
    };

    if (editingItem) {
      const { data: updated, error } = await supabase
        .from('menu_items')
        .update(itemData)
        .eq('id', editingItem.id)
        .select('id');

      if (error || !updated || updated.length === 0) {
        toast({ title: 'Error', description: error ? 'Failed to update menu item' : 'Item not found (already deleted?) — nothing was changed.', variant: 'destructive' });
      } else {
        toast({ title: 'Success', description: 'Menu item updated successfully' });
        fetchMenuItems();
        setIsDialogOpen(false);
      }
    } else {
      const { error } = await supabase
        .from('menu_items')
        .insert([{ ...itemData, sort_order: Math.max(0, ...menuItems.map((m) => m.sort_order || 0)) + 1 }]);

      if (error) {
        toast({ title: 'Error', description: 'Failed to add menu item', variant: 'destructive' });
      } else {
        toast({ title: 'Success', description: 'Menu item added successfully' });
        fetchMenuItems();
        setIsDialogOpen(false);
      }
    }
    savingRef.current = false;
    setIsSaving(false);
  };

  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const handleDuplicate = async (item: MenuItem) => {
    if (duplicatingId) return;
    setDuplicatingId(item.id);
    const payload = duplicateMenuItemPayload(
      item,
      menuItems.map((m) => m.name),
      Math.max(0, ...menuItems.map((m) => m.sort_order || 0)) + 1,
    );
    const { error } = await supabase.from('menu_items').insert([payload]);
    setDuplicatingId(null);
    if (error) {
      toast({ title: 'Error', description: 'Failed to duplicate menu item', variant: 'destructive' });
    } else {
      toast({
        title: 'Duplicated',
        description: `"${payload.name}" created inactive — edit it, then set it active when ready.`,
      });
      fetchMenuItems();
    }
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    setIsDeleting(true);
    const { data: deleted, error } = await supabase.from('menu_items').delete().eq('id', deleteId).select('id');
    setIsDeleting(false);

    if (error || !deleted || deleted.length === 0) {
      toast({ title: 'Error', description: error ? 'Failed to delete menu item' : 'Item already gone — list refreshed.', variant: 'destructive' });
      if (!error) { setDeleteId(null); fetchMenuItems(); }
    } else {
      setDeleteId(null);
      toast({ title: 'Success', description: 'Menu item deleted successfully' });
      fetchMenuItems();
    }
  };

  const removeImage = (index: number) => {
    setFormData((prev) => {
      const removed = prev.images[index];
      const images = prev.images.filter((_, i) => i !== index);
      // If the main photo was removed, fall back to the next gallery photo (or none).
      const image_url = prev.image_url === removed ? images[0] || '' : prev.image_url;
      return { ...prev, images, image_url };
    });
  };

  const handleDragStart = (index: number) => {
    setDraggedImageIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedImageIndex === null || draggedImageIndex === index) return;

    const newImages = [...formData.images];
    const draggedImage = newImages[draggedImageIndex];
    newImages.splice(draggedImageIndex, 1);
    newImages.splice(index, 0, draggedImage);

    setFormData((prev) => ({ ...prev, images: newImages }));
    setDraggedImageIndex(index);
  };

  const handleDragEnd = () => {
    setDraggedImageIndex(null);
  };

  const setAsPrimaryImage = (url: string) => {
    setFormData((prev) => ({ ...prev, image_url: url }));
    toast({ title: 'Primary image set', description: 'This image will be shown as the main product image' });
  };

  const filteredItems = menuItems.filter((item) => {
    const matchesSearch = item.name.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = selectedCategory === 'All' || item.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-foreground">Menu Manager <span className="ml-2 align-middle rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">{menuItems.length}</span></h1>
          <p className="text-muted-foreground">Manage your restaurant menu items</p>
        </div>
        <Button onClick={openAddDialog} className="bg-primary text-primary-foreground">
          <Plus className="h-4 w-4 mr-2" /> Add Item
        </Button>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            aria-label="Search menu items"
            placeholder="Search menu items..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="flex gap-2 flex-wrap">
          <Button
            variant={selectedCategory === 'All' ? 'default' : 'outline'}
            aria-pressed={selectedCategory === 'All'}
            size="sm"
            onClick={() => setSelectedCategory('All')}
          >
            All
          </Button>
          {categories.map((cat) => (
            <Button
              key={cat.id}
              variant={selectedCategory === cat.name ? 'default' : 'outline'}
              aria-pressed={selectedCategory === cat.name}
              size="sm"
              onClick={() => setSelectedCategory(cat.name)}
            >
              {cat.name}
            </Button>
          ))}
        </div>
      </div>

      {/* Menu Items Grid */}
      {isLoading ? (
        <div className="text-center py-12">Loading...</div>
      ) : filteredItems.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            No menu items found
          </CardContent>
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((item, index) => (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(index, 8) * 0.05 }}
            >
              <Card className={!item.is_active ? 'opacity-60' : ''}>
                <CardContent className="p-4">
                  <div className="flex gap-4">
                    <div className="relative">
                        <MenuThumb
                          urls={[item.image_url, ...(item.images ?? [])]}
                          name={item.name}
                          showCaption
                          className="w-20 h-20"
                        />
                        {item.images && item.images.length > 1 && (
                          <span className="absolute -top-1 -right-1 bg-primary text-primary-foreground text-xs px-1.5 py-0.5 rounded-full">
                            +{item.images.length - 1}
                          </span>
                        )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-semibold text-foreground truncate">{item.name}</h3>
                        <span className="font-bold text-gold-text whitespace-nowrap">৳{item.price}</span>
                      </div>
                      <p className="text-sm text-muted-foreground line-clamp-2 mt-1">{item.description}</p>
                      <div className="flex items-center gap-2 mt-2">
                        <span className="text-xs bg-muted px-2 py-0.5 rounded">{item.category}</span>
                        {item.is_popular && <Star className="h-4 w-4 text-gold-text fill-gold-text" />}
                        {item.is_spicy && <Flame className="h-4 w-4 text-destructive" />}
                        {item.is_veg && <Leaf className="h-4 w-4 text-success" />}
                      </div>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-4">
                    <Button variant="outline" className="h-10 flex-1" onClick={() => openEditDialog(item)}>
                      <Pencil className="h-4 w-4 mr-1" /> Edit
                    </Button>
                    <Button
                      variant="outline"
                      className="h-10"
                      aria-label={`Duplicate ${item.name}`}
                      title="Duplicate (created inactive)"
                      disabled={duplicatingId === item.id}
                      onClick={() => void handleDuplicate(item)}
                    >
                      <Copy className="h-4 w-4 mr-1" /> Duplicate
                    </Button>
                    <Button variant="outline" className="h-10 w-10 p-0 text-destructive" aria-label={`Delete ${item.name}`} onClick={() => setDeleteId(item.id)}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </motion.div>
          ))}
        </div>
      )}

      {/* Add/Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={(o) => { if (!savingRef.current && !isUploading) setIsDialogOpen(o); }}>
        <DialogContent className="w-[calc(100vw-2rem)] max-w-2xl max-h-[90dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingItem ? 'Edit Menu Item' : 'Add Menu Item'}</DialogTitle>
          </DialogHeader>
          <form noValidate onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Name *</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData((prev) => ({ ...prev, name: e.target.value }))}
                aria-invalid={Boolean(fieldErrors.name)}
                aria-describedby={fieldErrors.name ? "name-error" : undefined}
              />
              {fieldErrors.name && <p id="name-error" role="alert" className="text-sm text-destructive">{fieldErrors.name}</p>}
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={formData.description}
                onChange={(e) => setFormData((prev) => ({ ...prev, description: e.target.value }))}
                rows={3}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="price">Price (৳) *</Label>
                <Input
                  id="price"
                  type="number"
                  step="0.01"
                  value={formData.price}
                  onChange={(e) => setFormData((prev) => ({ ...prev, price: e.target.value }))}
                  aria-invalid={Boolean(fieldErrors.price)}
                  aria-describedby={fieldErrors.price ? "price-error" : undefined}
                />
                {fieldErrors.price && <p id="price-error" role="alert" className="text-sm text-destructive">{fieldErrors.price}</p>}
              </div>
              <div className="space-y-2">
                <Label htmlFor="category">Category *</Label>
                <select
                  id="category"
                  value={formData.category}
                  onChange={(e) => setFormData((prev) => ({ ...prev, category: e.target.value }))}
                  aria-invalid={Boolean(fieldErrors.category)}
                  className="w-full h-10 px-3 rounded-md border border-input bg-background"
                >
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.name}>{cat.name}</option>
                  ))}
                </select>
                {fieldErrors.category && <p role="alert" className="text-sm text-destructive">{fieldErrors.category}</p>}
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="ingredients">Ingredients (comma separated)</Label>
              <Textarea
                id="ingredients"
                value={formData.ingredients}
                onChange={(e) => setFormData((prev) => ({ ...prev, ingredients: e.target.value }))}
                rows={2}
                placeholder="Basmati rice, mutton, yogurt, saffron"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="allergens">Allergens (comma separated)</Label>
              <Input
                id="allergens"
                value={formData.allergens}
                onChange={(e) => setFormData((prev) => ({ ...prev, allergens: e.target.value }))}
                placeholder="dairy, gluten, nuts"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="spice_level">Spice level (0-3)</Label>
                <select
                  id="spice_level"
                  value={formData.spice_level}
                  onChange={(e) => setFormData((prev) => ({ ...prev, spice_level: e.target.value }))}
                  className="w-full h-10 px-3 rounded-md border border-input bg-background"
                >
                  <option value="0">0 — Not spicy</option>
                  <option value="1">1 — Mild</option>
                  <option value="2">2 — Medium</option>
                  <option value="3">3 — Hot</option>
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="prep_time_minutes">Prep time (minutes)</Label>
                <Input
                  id="prep_time_minutes"
                  type="number"
                  min="0"
                  value={formData.prep_time_minutes}
                  onChange={(e) => setFormData((prev) => ({ ...prev, prep_time_minutes: e.target.value }))}
                  placeholder="25"
                />
              </div>
            </div>



            {/* Multiple Images Section */}
            <div className="space-y-3">
              <Label>Product Images (up to 4)</Label>
              
              {/* Current Primary Image */}
              {formData.image_url && (
                <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                  <img
                    src={sanitizeImageUrl(formData.image_url) ?? '/placeholder.svg'}
                    onError={(e) => { e.currentTarget.src = '/placeholder.svg'; }}
                    alt="Primary"
                    className="w-16 h-16 object-cover rounded-lg border-2 border-primary"
            loading="lazy"
            decoding="async"/>
                  <div className="flex-1">
                    <span className="text-sm font-medium">Primary Image</span>
                    <p className="text-xs text-muted-foreground">This is shown on menu cards</p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-10 w-10"
                    aria-label="Remove main photo"
                    onClick={() => setFormData((prev) => ({ ...prev, image_url: '' }))}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                </div>
              )}

              {/* Gallery Images with Drag & Drop */}
              {formData.images.length > 0 && (
                <div className="space-y-2">
                  <span className="text-sm text-muted-foreground">Gallery Images (drag to reorder)</span>
                  <div className="grid grid-cols-4 gap-3">
                    {formData.images.map((img, index) => (
                      <div
                        key={index}
                        draggable
                        onDragStart={() => handleDragStart(index)}
                        onDragOver={(e) => handleDragOver(e, index)}
                        onDragEnd={handleDragEnd}
                        className={`relative group cursor-move ${
                          draggedImageIndex === index ? 'opacity-50' : ''
                        }`}
                      >
                        <img
                          src={sanitizeImageUrl(img) ?? '/placeholder.svg'}
                          onError={(e) => { e.currentTarget.src = '/placeholder.svg'; }}
                          alt={`Gallery ${index + 1}`}
                          className={`w-full aspect-square object-cover rounded-lg border-2 transition-colors ${
                            img === formData.image_url ? 'border-primary' : 'border-transparent hover:border-muted-foreground/30'
                          }`}
            loading="lazy"
            decoding="async"/>
                        <div className="absolute inset-0 bg-foreground/40 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg flex items-center justify-center gap-1">
                          <GripVertical className="h-4 w-4 text-background" />
                        </div>
                        <button
                          type="button"
                          onClick={() => removeImage(index)}
                          aria-label="Remove photo"
                          className="absolute -top-2 -right-2 flex h-8 w-8 items-center justify-center bg-destructive text-destructive-foreground rounded-full hover:bg-destructive/90 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                        >
                          <X className="h-3 w-3" />
                        </button>
                        {img !== formData.image_url && (
                          <button
                            type="button"
                            onClick={() => setAsPrimaryImage(img)}
                            className="absolute bottom-1 left-1 right-1 bg-card/90 text-foreground text-xs py-1.5 rounded transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                          >
                            Set Primary
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
              
              {/* Upload Buttons */}
              <div className="flex gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  onChange={(e) => handleImageUpload(e, false)}
                  className="hidden"
                  id="image-upload"
                />
                <input
                  ref={multiFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  multiple
                  onChange={(e) => handleImageUpload(e, true)}
                  className="hidden"
                  id="multi-image-upload"
                />
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isUploading}
                  className="flex-1"
                >
                  {isUploading ? (
                    <>
                      <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                      Uploading...
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4 mr-2" />
                      Upload Primary
                    </>
                  )}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => multiFileInputRef.current?.click()}
                  disabled={isUploading || formData.images.length >= 4}
                >
                  <ImageIcon className="h-4 w-4 mr-2" />
                  Add Gallery ({formData.images.length}/4)
                </Button>
              </div>
              
              {/* Or use URL */}
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <span className="flex-1 border-t" />
                <span>or paste URL for primary</span>
                <span className="flex-1 border-t" />
              </div>
              <Input
                value={formData.image_url}
                onChange={(e) => setFormData((prev) => ({ ...prev, image_url: e.target.value }))}
                placeholder="https://example.com/image.jpg"
              />
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="flex items-center justify-between">
                <Label htmlFor="is_popular">Popular</Label>
                <Switch
                  id="is_popular"
                  checked={formData.is_popular}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, is_popular: checked }))}
                />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="is_spicy">Spicy</Label>
                <Switch
                  id="is_spicy"
                  checked={formData.is_spicy}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, is_spicy: checked }))}
                />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="is_veg">Vegetarian</Label>
                <Switch
                  id="is_veg"
                  checked={formData.is_veg}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, is_veg: checked }))}
                />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="is_active">Active</Label>
                <Switch
                  id="is_active"
                  checked={formData.is_active}
                  onCheckedChange={(checked) => setFormData((prev) => ({ ...prev, is_active: checked }))}
                />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" disabled={isSaving || isUploading} onClick={() => setIsDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSaving || isUploading} className="bg-primary text-primary-foreground">
                {isUploading ? 'Uploading photo…' : isSaving ? 'Saving…' : `${editingItem ? 'Update' : 'Add'} Item`}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={deleteId !== null}
        onOpenChange={(o) => !o && setDeleteId(null)}
        title="Delete this dish?"
        description="It will disappear from the menu straight away. This cannot be undone."
        loading={isDeleting}
        onConfirm={handleDelete}
      />
    </div>
  );
};

export default MenuManager;
