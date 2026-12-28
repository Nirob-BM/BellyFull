import { useState, useEffect, useRef } from 'react';
import { slugForCategory } from '@/lib/adminData';
import { motion } from 'framer-motion';
import { 
  Plus, Pencil, Trash2, Eye, EyeOff, GripVertical, Folder, Upload, X, Loader2,
  UtensilsCrossed, Coffee, Pizza, Salad, Beef, Fish, Soup, IceCream, Cookie, 
  Sandwich, Drumstick, Egg, Croissant, Apple, Cherry, Grape, Cake, Wine, Beer, 
  GlassWater, CupSoda, Milk, Flame, Leaf, Wheat, ChefHat
} from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { supabase } from '@/integrations/supabase/client';
import { validateImageUpload } from './uploadGuard';

interface Category {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon_url: string | null;
  is_visible: boolean;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

const Categories = () => {
  const [categories, setCategories] = useState<Category[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Category | null>(null);
  const [categoryToDelete, setCategoryToDelete] = useState<Category | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deleteItemCount, setDeleteItemCount] = useState<number | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [isReordering, setIsReordering] = useState(false);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    icon_url: '',
    icon_name: '', // For preset icons
    is_visible: true,
  });
  const [iconTab, setIconTab] = useState<'preset' | 'upload'>('preset');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const { toast } = useToast();

  // Preset icons for food categories
  const presetIcons = [
    { name: 'UtensilsCrossed', icon: UtensilsCrossed, label: 'Utensils' },
    { name: 'ChefHat', icon: ChefHat, label: 'Chef Hat' },
    { name: 'Pizza', icon: Pizza, label: 'Pizza' },
    { name: 'Beef', icon: Beef, label: 'Meat' },
    { name: 'Drumstick', icon: Drumstick, label: 'Chicken' },
    { name: 'Fish', icon: Fish, label: 'Fish' },
    { name: 'Salad', icon: Salad, label: 'Salad' },
    { name: 'Soup', icon: Soup, label: 'Soup' },
    { name: 'Sandwich', icon: Sandwich, label: 'Sandwich' },
    { name: 'Egg', icon: Egg, label: 'Breakfast' },
    { name: 'Coffee', icon: Coffee, label: 'Coffee' },
    { name: 'CupSoda', icon: CupSoda, label: 'Drinks' },
    { name: 'Beer', icon: Beer, label: 'Beer' },
    { name: 'Wine', icon: Wine, label: 'Wine' },
    { name: 'GlassWater', icon: GlassWater, label: 'Water' },
    { name: 'Milk', icon: Milk, label: 'Dairy' },
    { name: 'IceCream', icon: IceCream, label: 'Dessert' },
    { name: 'Cake', icon: Cake, label: 'Cake' },
    { name: 'Cookie', icon: Cookie, label: 'Cookies' },
    { name: 'Croissant', icon: Croissant, label: 'Bakery' },
    { name: 'Apple', icon: Apple, label: 'Fruits' },
    { name: 'Cherry', icon: Cherry, label: 'Cherry' },
    { name: 'Grape', icon: Grape, label: 'Grape' },
    { name: 'Flame', icon: Flame, label: 'Spicy' },
    { name: 'Leaf', icon: Leaf, label: 'Vegetarian' },
    { name: 'Wheat', icon: Wheat, label: 'Grains' },
  ];

  useEffect(() => {
    fetchCategories();
  }, []);

  const fetchCategories = async () => {
    setIsLoading(true);
    const { data, error } = await supabase
      .from('categories')
      .select('*')
      .order('sort_order', { ascending: true });

    if (error) {
      toast({
        title: 'Error',
        description: 'Failed to fetch categories',
        variant: 'destructive',
      });
    } else {
      setCategories(data || []);
    }
    setIsLoading(false);
  };


  const handleIconUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    // Magic-byte check (max 2MB); SVG rejected.
    const check = await validateImageUpload(file, 2 * 1024 * 1024);
    if ('error' in check) {
      toast({ title: 'Invalid file', description: check.error, variant: 'destructive' });
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setIsUploading(true);

    try {
      const fileName = `category-${Date.now()}-${Math.random().toString(36).substring(7)}.${check.ext}`;
      const filePath = `categories/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('media')
        .upload(filePath, file);

      if (uploadError) {
        toast({ title: 'Upload failed', description: uploadError.message, variant: 'destructive' });
        return;
      }

      const { data: urlData } = supabase.storage.from('media').getPublicUrl(filePath);
      setFormData({ ...formData, icon_url: urlData.publicUrl });
      toast({ title: 'Uploaded', description: 'Icon uploaded successfully' });
    } catch (error) {
      toast({ title: 'Upload failed', description: error instanceof Error ? error.message : 'Upload failed', variant: 'destructive' });
    } finally {
      setIsUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    // Double-submit guard (create path previously had none): a second
    // submit while saving would insert a duplicate category.
    if (isSaving) return;

    if (!formData.name.trim()) {
      toast({
        title: 'Error',
        description: 'Category name is required',
        variant: 'destructive',
      });
      return;
    }

    // Bangla-only names get a category-<suffix> fallback slug; the slug
    // is made unique against other categories (keeping our own on edit).
    const slug = slugForCategory(
      formData.name,
      categories.filter((c) => c.id !== editingCategory?.id).map((c) => c.slug),
      Date.now().toString(36),
    );

    // Determine the final icon_url (either preset or uploaded)
    const finalIconUrl = formData.icon_name 
      ? `preset:${formData.icon_name}` 
      : (formData.icon_url || null);

    if (editingCategory) {
      const newName = formData.name.trim();
      const duplicate = categories.some(
        (c) => c.id !== editingCategory.id && c.name.toLowerCase() === newName.toLowerCase(),
      );
      if (duplicate) {
        toast({ title: 'Error', description: 'A category with this name already exists', variant: 'destructive' });
        return;
      }
      setIsSaving(true);
      try {
        const renamed = newName !== editingCategory.name;
        let movedItems: number | null = null;
        let usedFallback = false;

        if (renamed) {
          // Preferred: atomic rename RPC (migration 20261226020000). It moves
          // menu_items.category (a name string) together with the category row.
          const rpc = supabase.rpc as unknown as (
            fn: string,
            args: Record<string, unknown>,
          ) => Promise<{ data: unknown; error: { message: string; code?: string } | null }>;
          const { data, error } = await rpc('rename_category', {
            _category_id: editingCategory.id,
            _new_name: newName,
            _new_slug: slug,
            _description: formData.description.trim() || null,
            _icon_url: finalIconUrl,
            _is_visible: formData.is_visible,
          });
          if (!error) {
            movedItems = typeof data === 'number' ? data : 0;
          } else if (error.code === 'PGRST202' || /rename_category|schema cache|function/i.test(error.message)) {
            // SQL not run yet: sequential update with rollback so items are
            // never left pointing at a category name that no longer exists.
            usedFallback = true;
            const { data: movedRows, error: moveError } = await supabase
              .from('menu_items')
              .update({ category: newName })
              .eq('category', editingCategory.name)
              .select('id');
            if (moveError) {
              toast({ title: 'Rename stopped', description: 'Menu items could not be moved, so the category was not renamed. Nothing changed.', variant: 'destructive' });
              return;
            }
            movedItems = movedRows?.length ?? 0;
            const { data: renamedRows, error: updateError } = await supabase
              .from('categories')
              .update({
                name: newName,
                slug,
                description: formData.description.trim() || null,
                icon_url: finalIconUrl,
                is_visible: formData.is_visible,
              })
              .eq('id', editingCategory.id)
              .select('id');
            if (updateError || !renamedRows || renamedRows.length === 0) {
              const { error: rollbackError } = await supabase
                .from('menu_items')
                .update({ category: editingCategory.name })
                .eq('category', newName);
              toast({
                title: 'Rename failed',
                description: rollbackError
                  ? `Category was not renamed and menu items could not be moved back automatically. Check items under "${newName}".`
                  : 'Category was not renamed; menu items were moved back. Nothing changed.',
                variant: 'destructive',
              });
              return;
            }
          } else {
            toast({ title: 'Error', description: error.message, variant: 'destructive' });
            return;
          }
        } else {
          const { data: updatedRows, error } = await supabase
            .from('categories')
            .update({
              name: newName,
              slug,
              description: formData.description.trim() || null,
              icon_url: finalIconUrl,
              is_visible: formData.is_visible,
            })
            .eq('id', editingCategory.id)
            .select('id');
          if (error || !updatedRows || updatedRows.length === 0) {
            toast({
              title: 'Error',
              description: !error
                ? 'Category not found (already deleted?) — nothing was changed.'
                : error.message.includes('duplicate')
                ? 'A category with this name already exists'
                : 'Failed to update category',
              variant: 'destructive',
            });
            return;
          }
        }

        toast({
          title: 'Success',
          description: renamed
            ? `Category renamed to "${newName}"${movedItems ? ` and ${movedItems} menu item(s) moved with it` : ''}.${usedFallback ? ' Run the Phase B SQL in Lovable to make renames fully atomic.' : ''}`
            : 'Category updated successfully',
        });
        setIsDialogOpen(false);
        resetForm();
        fetchCategories();
      } finally {
        setIsSaving(false);
      }
    } else {
      setIsSaving(true);
      try {
      const maxOrder = categories.length > 0 
        ? Math.max(...categories.map(c => c.sort_order)) + 1 
        : 0;

      const { error } = await supabase
        .from('categories')
        .insert({
          name: formData.name.trim(),
          slug,
          description: formData.description.trim() || null,
          icon_url: finalIconUrl,
          is_visible: formData.is_visible,
          sort_order: maxOrder,
        });

      if (error) {
        toast({
          title: 'Error',
          description: error.message.includes('duplicate') 
            ? 'A category with this name already exists' 
            : 'Failed to create category',
          variant: 'destructive',
        });
      } else {
        toast({
          title: 'Success',
          description: 'Category created successfully',
        });
        setIsDialogOpen(false);
        resetForm();
        fetchCategories();
      }
      } finally {
        setIsSaving(false);
      }
    }
  };

  const openDeleteDialog = async (category: Category) => {
    setCategoryToDelete(category);
    setDeleteItemCount(null);
    setIsDeleteDialogOpen(true);
    const { count, error } = await supabase
      .from('menu_items')
      .select('id', { count: 'exact', head: true })
      .eq('category', category.name);
    // Fail closed: unknown count is treated as "in use" so items are not orphaned.
    setDeleteItemCount(error ? -1 : (count ?? 0));
  };

  const handleDelete = async () => {
    if (!categoryToDelete || deleteItemCount === null || deleteItemCount !== 0) return;

    const { data: deletedRows, error } = await supabase
      .from('categories')
      .delete()
      .eq('id', categoryToDelete.id)
      .select('id');

    if (error || !deletedRows || deletedRows.length === 0) {
      toast({
        title: 'Error',
        description: error ? 'Failed to delete category' : 'Category already gone — list refreshed.',
        variant: 'destructive',
      });
      if (!error) fetchCategories();
    } else {
      toast({
        title: 'Success',
        description: 'Category deleted successfully',
      });
      fetchCategories();
    }
    setIsDeleteDialogOpen(false);
    setCategoryToDelete(null);
  };

  const toggleVisibility = async (category: Category) => {
    const { data: toggled, error } = await supabase
      .from('categories')
      .update({ is_visible: !category.is_visible })
      .eq('id', category.id)
      .select('id');

    if (error || !toggled || toggled.length === 0) {
      toast({
        title: 'Error',
        description: 'Failed to update visibility',
        variant: 'destructive',
      });
    } else {
      setCategories(prev =>
        prev.map(c =>
          c.id === category.id ? { ...c, is_visible: !c.is_visible } : c
        )
      );
    }
  };

  const handleEdit = (category: Category) => {
    setEditingCategory(category);
    // Check if icon_url is a preset icon name (starts with 'preset:')
    const isPresetIcon = category.icon_url?.startsWith('preset:');
    setFormData({
      name: category.name,
      description: category.description || '',
      icon_url: isPresetIcon ? '' : (category.icon_url || ''),
      icon_name: isPresetIcon ? (category.icon_url ?? '').replace('preset:', '') : '',
      is_visible: category.is_visible,
    });
    setIconTab(isPresetIcon ? 'preset' : (category.icon_url ? 'upload' : 'preset'));
    setIsDialogOpen(true);
  };

  const resetForm = () => {
    setFormData({ name: '', description: '', icon_url: '', icon_name: '', is_visible: true });
    setEditingCategory(null);
    setIconTab('preset');
  };

  const handlePresetIconSelect = (iconName: string) => {
    setFormData({ ...formData, icon_name: iconName, icon_url: '' });
  };

  const getPresetIconComponent = (iconName: string) => {
    const preset = presetIcons.find(p => p.name === iconName);
    return preset ? preset.icon : null;
  };

  const handleDragStart = (index: number) => {
    setDraggedIndex(index);
  };

  const handleDragOver = (e: React.DragEvent, index: number) => {
    e.preventDefault();
    if (draggedIndex === null || draggedIndex === index) return;

    const newCategories = [...categories];
    const draggedItem = newCategories[draggedIndex];
    newCategories.splice(draggedIndex, 1);
    newCategories.splice(index, 0, draggedItem);
    
    setCategories(newCategories);
    setDraggedIndex(index);
  };

  // Saves the order sequentially (not N parallel writes) and stops at
  // the first failure; a busy guard stops overlapping reorders from
  // interleaving. Not atomic without an RPC — on failure the saved
  // order is reloaded so the screen never lies.
  const persistOrder = async (ordered: Category[]) => {
    if (isReordering) return;
    setIsReordering(true);
    try {
      for (let index = 0; index < ordered.length; index++) {
        if (ordered[index].sort_order === index) continue;
        const { data, error } = await supabase
          .from('categories').update({ sort_order: index })
          .eq('id', ordered[index].id).select('id');
        if (error || !data || data.length === 0) {
          toast({ title: 'Order not fully saved', description: 'A category could not be moved. Showing the saved order.', variant: 'destructive' });
          fetchCategories();
          return;
        }
      }
      setCategories(ordered.map((c, index) => ({ ...c, sort_order: index })));
      toast({ title: 'Success', description: 'Category order updated' });
    } finally {
      setIsReordering(false);
    }
  };

  const handleDragEnd = async () => {
    if (draggedIndex === null) return;
    setDraggedIndex(null);
    await persistOrder(categories);
  };

  const moveCategory = async (index: number, direction: 'up' | 'down') => {
    if (isReordering) return;
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= categories.length) return;

    const newCategories = [...categories];
    [newCategories[index], newCategories[newIndex]] = [newCategories[newIndex], newCategories[index]];
    setCategories(newCategories);
    await persistOrder(newCategories);
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary"></div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5 }}
    >
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <div>
          <h1 className="text-3xl font-display font-bold text-foreground">Category Manager <span className="ml-2 align-middle rounded-full bg-muted px-2.5 py-0.5 text-sm font-semibold text-muted-foreground">{categories.length}</span></h1>
          <p className="text-muted-foreground mt-1">Manage menu categories, visibility, icons, and order</p>
        </div>
        <Button
          onClick={() => {
            resetForm();
            setIsDialogOpen(true);
          }}
          className="gap-2"
        >
          <Plus className="h-4 w-4" />
          Add Category
        </Button>
      </div>

      {categories.length === 0 ? (
        <div className="text-center py-16 bg-card rounded-lg border border-border">
          <Folder className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-foreground mb-2">No categories yet</h3>
          <p className="text-muted-foreground mb-4">Create your first category to organize menu items</p>
          <Button onClick={() => setIsDialogOpen(true)} className="gap-2">
            <Plus className="h-4 w-4" />
            Add Category
          </Button>
        </div>
      ) : (
        <div className="bg-card rounded-lg border border-border overflow-hidden">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="hidden w-12 sm:table-cell"></TableHead>
                <TableHead className="hidden w-16 sm:table-cell">Icon</TableHead>
                <TableHead>Name</TableHead>
                <TableHead className="hidden md:table-cell">Description</TableHead>
                <TableHead className="w-14 text-center">Visible</TableHead>
                <TableHead className="hidden w-36 text-center sm:table-cell">Order</TableHead>
                <TableHead className="w-24 text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {categories.map((category, index) => (
                <TableRow
                  key={category.id}
                  draggable
                  onDragStart={() => handleDragStart(index)}
                  onDragOver={(e) => handleDragOver(e, index)}
                  onDragEnd={handleDragEnd}
                  className={`cursor-move ${draggedIndex === index ? 'opacity-50' : ''}`}
                >
                  <TableCell className="hidden sm:table-cell">
                    <GripVertical className="h-4 w-4 text-muted-foreground" />
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    {category.icon_url ? (
                      category.icon_url.startsWith('preset:') ? (
                        (() => {
                          const IconComponent = getPresetIconComponent(category.icon_url.replace('preset:', ''));
                          return IconComponent ? (
                            <div className="w-10 h-10 bg-primary/10 rounded-lg flex items-center justify-center">
                              <IconComponent className="h-5 w-5 text-primary" />
                            </div>
                          ) : (
                            <div className="w-10 h-10 bg-muted rounded-lg flex items-center justify-center">
                              <Folder className="h-5 w-5 text-muted-foreground" />
                            </div>
                          );
                        })()
                      ) : (
                        <img 
                          src={category.icon_url} 
                          alt={category.name} 
                          className="w-10 h-10 object-cover rounded-lg"
            loading="lazy"
            decoding="async"/>
                      )
                    ) : (
                      <div className="w-10 h-10 bg-muted rounded-lg flex items-center justify-center">
                        <Folder className="h-5 w-5 text-muted-foreground" />
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="font-medium">
                    <span className="break-words">{category.name}</span>
                    <div className="mt-2 flex items-center gap-1 sm:hidden">
                      <Button variant="outline" size="icon" className="h-10 w-10" aria-label={`Move ${category.name} up`} onClick={() => moveCategory(index, 'up')} disabled={index === 0}>↑</Button>
                      <span className="w-6 text-center text-sm text-muted-foreground">{index + 1}</span>
                      <Button variant="outline" size="icon" className="h-10 w-10" aria-label={`Move ${category.name} down`} onClick={() => moveCategory(index, 'down')} disabled={index === categories.length - 1}>↓</Button>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell text-muted-foreground">
                    {category.description || '-'}
                  </TableCell>
                  <TableCell className="text-center">
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => toggleVisibility(category)}
                      aria-label={category.is_visible ? `Hide ${category.name}` : `Show ${category.name}`}
                      className={category.is_visible ? 'h-10 w-10 text-success' : 'h-10 w-10 text-muted-foreground'}
                    >
                      {category.is_visible ? (
                        <Eye className="h-4 w-4" />
                      ) : (
                        <EyeOff className="h-4 w-4" />
                      )}
                    </Button>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <div className="flex items-center justify-center gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => moveCategory(index, 'up')}
                        disabled={index === 0}
                        className="h-10 w-10"
                      >
                        <span className="sr-only">Move up</span>
                        ↑
                      </Button>
                      <span className="text-sm text-muted-foreground w-6 text-center">
                        {index + 1}
                      </span>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => moveCategory(index, 'down')}
                        disabled={index === categories.length - 1}
                        className="h-10 w-10"
                      >
                        <span className="sr-only">Move down</span>
                        ↓
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-0.5">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleEdit(category)}
                        aria-label={`Edit ${category.name}`}
                        className="h-10 w-10"
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => void openDeleteDialog(category)}
                        aria-label={`Delete ${category.name}`}
                        className="h-10 w-10 text-destructive hover:text-destructive"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Add/Edit Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {editingCategory ? 'Edit Category' : 'Add New Category'}
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="name">Category Name *</Label>
              <Input
                id="name"
                value={formData.name}
                onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                placeholder="e.g., Main Course"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="description">Description</Label>
              <Textarea
                id="description"
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Optional description for this category"
                rows={3}
              />
            </div>

            {/* Icon Selection */}
            <div className="space-y-3">
              <Label>Category Icon</Label>
              <Tabs value={iconTab} onValueChange={(v) => setIconTab(v as 'preset' | 'upload')}>
                <TabsList className="grid w-full grid-cols-2">
                  <TabsTrigger value="preset">Preset Icons</TabsTrigger>
                  <TabsTrigger value="upload">Upload Custom</TabsTrigger>
                </TabsList>
                
                <TabsContent value="preset" className="space-y-3">
                  {formData.icon_name ? (
                    <div className="flex items-center gap-3 p-3 bg-primary/10 rounded-lg border border-primary/20">
                      {(() => {
                        const IconComponent = getPresetIconComponent(formData.icon_name);
                        return IconComponent ? <IconComponent className="h-8 w-8 text-primary" /> : null;
                      })()}
                      <div className="flex-1">
                        <span className="text-sm font-medium">
                          {presetIcons.find(p => p.name === formData.icon_name)?.label || formData.icon_name}
                        </span>
                        <p className="text-xs text-muted-foreground">Selected preset icon</p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setFormData({ ...formData, icon_name: '' })}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : null}
                  <div className="grid grid-cols-6 gap-2 max-h-48 overflow-y-auto p-1">
                    {presetIcons.map((preset) => {
                      const IconComponent = preset.icon;
                      return (
                        <button
                          key={preset.name}
                          type="button"
                          onClick={() => handlePresetIconSelect(preset.name)}
                          className={`p-2 rounded-lg border transition-all flex flex-col items-center gap-1 hover:border-primary hover:bg-primary/5 ${
                            formData.icon_name === preset.name 
                              ? 'border-primary bg-primary/10' 
                              : 'border-border'
                          }`}
                          title={preset.label}
                        >
                          <IconComponent className="h-5 w-5" />
                          <span className="text-[10px] text-muted-foreground truncate w-full text-center">
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </TabsContent>
                
                <TabsContent value="upload" className="space-y-3">
                  {formData.icon_url ? (
                    <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                      <img
                        src={formData.icon_url}
                        alt="Category icon"
                        className="w-16 h-16 object-cover rounded-lg"
            loading="lazy"
            decoding="async"/>
                      <div className="flex-1">
                        <span className="text-sm font-medium">Uploaded Icon</span>
                        <p className="text-xs text-muted-foreground">Custom image</p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        onClick={() => setFormData({ ...formData, icon_url: '' })}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : (
                    <div
                      onClick={() => fileInputRef.current?.click()}
                      className="border-2 border-dashed border-border rounded-lg p-6 text-center cursor-pointer hover:border-primary transition-colors"
                    >
                      {isUploading ? (
                        <Loader2 className="h-8 w-8 animate-spin mx-auto text-muted-foreground" />
                      ) : (
                        <>
                          <Upload className="h-8 w-8 mx-auto text-muted-foreground mb-2" />
                          <p className="text-sm text-muted-foreground">Click to upload an icon</p>
                          <p className="text-xs text-muted-foreground mt-1">PNG, JPG up to 2MB</p>
                        </>
                      )}
                    </div>
                  )}
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                    onChange={handleIconUpload}
                    className="hidden"
                  />
                </TabsContent>
              </Tabs>
            </div>

            <div className="flex items-center justify-between">
              <Label htmlFor="is_visible">Visible on Menu</Label>
              <Switch
                id="is_visible"
                checked={formData.is_visible}
                onCheckedChange={(checked) => setFormData({ ...formData, is_visible: checked })}
              />
            </div>
            <div className="flex gap-3 pt-4">
              <Button
                type="button"
                variant="outline"
                onClick={() => setIsDialogOpen(false)}
                className="flex-1"
              >
                Cancel
              </Button>
              <Button type="submit" className="flex-1" disabled={isSaving}>
                {editingCategory ? 'Update' : 'Create'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Category</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteItemCount === null
                ? `Checking whether menu items use "${categoryToDelete?.name}"…`
                : deleteItemCount === -1
                  ? `Could not check menu items for "${categoryToDelete?.name}", so delete is blocked for safety. Try again.`
                  : deleteItemCount > 0
                    ? `"${categoryToDelete?.name}" still has ${deleteItemCount} menu item(s). Move those items to another category first — deleting now would orphan them.`
                    : `Are you sure you want to delete "${categoryToDelete?.name}"? No menu items use it. This action cannot be undone.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteItemCount !== 0}
              onClick={handleDelete}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </motion.div>
  );
};

export default Categories;
