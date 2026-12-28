import { useState, useEffect } from 'react';
import { Save, Loader2, Building, CreditCard, Truck } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import { BkashLogo, NagadLogo, CashOnDeliveryIcon } from '@/components/PaymentLogos';
import {
  isValidBdMobile, normalizeBdMobile, isValidEmail, isValidHttpUrl, isValidPhone, isNonNegativeAmount,
} from '@/lib/adminValidation';
import { parseGeneralSettings, parsePaymentSettings, parseDeliverySettings } from '@/lib/adminData';

interface GeneralSettings {
  restaurant_name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  google_maps_url: string;
  facebook_url: string;
  instagram_url: string;
  twitter_url: string;
}

interface PaymentSettings {
  bkash_number: string;
  nagad_number: string;
  cod_enabled: boolean;
  bkash_type?: string;
  nagad_type?: string;
}

interface DeliverySettings {
  enabled: boolean;
  delivery_charge: number;
  min_order_amount: number;
  delivery_areas: string[];
}

const defaultGeneral: GeneralSettings = {
  restaurant_name: 'Belly Full',
  tagline: '',
  phone: '',
  email: '',
  address: '',
  google_maps_url: '',
  facebook_url: '',
  instagram_url: '',
  twitter_url: '',
};

const defaultPayment: PaymentSettings = {
  bkash_number: '',
  nagad_number: '',
  cod_enabled: false,
  bkash_type: 'personal',
  nagad_type: 'personal',
};

const defaultDelivery: DeliverySettings = {
  enabled: true,
  delivery_charge: 50,
  min_order_amount: 200,
  delivery_areas: ['Kishoreganj Sadar'],
};

const Settings = () => {
  const [general, setGeneral] = useState<GeneralSettings>(defaultGeneral);
  const [payment, setPayment] = useState<PaymentSettings>(defaultPayment);
  const [delivery, setDelivery] = useState<DeliverySettings>(defaultDelivery);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    fetchSettings();
  }, []);

  const fetchSettings = async () => {
    setIsLoading(true);
    const { data, error } = await supabase.from('site_settings').select('*');

    if (error) {
      setLoadFailed(true);
      toast({ title: 'Error loading settings', description: error.message, variant: 'destructive' });
    } else if (data) {
      setLoadFailed(false);
      data.forEach((setting) => {
        // Defensive parse: unknown/wrong-typed JSON never spreads into
        // state (a string/array/number value falls back to defaults
        // field-by-field instead of crashing the form on .trim() etc.).
        if (setting.key === 'general') setGeneral(parseGeneralSettings(setting.value, defaultGeneral));
        if (setting.key === 'payment_settings') setPayment(parsePaymentSettings(setting.value, defaultPayment));
        if (setting.key === 'delivery_settings') setDelivery(parseDeliverySettings(setting.value, defaultDelivery));
      });
    }
    setIsLoading(false);
  };

  const saveSettings = async (key: string, value: GeneralSettings | PaymentSettings | DeliverySettings) => {
    if (loadFailed) {
      toast({ title: 'Settings did not load', description: 'Reload the page before saving, so existing settings are not overwritten.', variant: 'destructive' });
      return;
    }
    const invalid = (title: string, description: string) =>
      toast({ title, description, variant: 'destructive' });
    if (key === 'general') {
      const raw = value as GeneralSettings;
      const g: GeneralSettings = {
        ...raw,
        restaurant_name: raw.restaurant_name.trim(), tagline: raw.tagline.trim(),
        phone: raw.phone.trim(), email: raw.email.trim().toLowerCase(),
        address: raw.address.trim(), google_maps_url: raw.google_maps_url.trim(),
        facebook_url: raw.facebook_url.trim(), instagram_url: raw.instagram_url.trim(),
        twitter_url: raw.twitter_url.trim(),
      };
      value = g;
      setGeneral(g);
      if (!g.restaurant_name.trim()) return invalid('Restaurant name is required', 'The name cannot be blank.');
      if (g.phone.trim() && !isValidPhone(g.phone)) return invalid('Invalid phone number', 'Enter a valid phone number, e.g. 01863-339695.');
      if (g.email.trim() && !isValidEmail(g.email)) return invalid('Invalid email', 'Enter a valid email address, e.g. info@restaurant.com.');
      for (const [label, url] of [['Google Maps', g.google_maps_url], ['Facebook', g.facebook_url], ['Instagram', g.instagram_url], ['Twitter', g.twitter_url]] as const) {
        if (url.trim() && !isValidHttpUrl(url)) return invalid(`Invalid ${label} link`, 'Links must start with https:// (or http://).');
      }
    }
    if (key === 'payment_settings') {
      const pay = value as PaymentSettings;
      if (pay.bkash_number.trim() && !isValidBdMobile(pay.bkash_number))
        return invalid('Invalid bKash number', 'bKash number must be 11 digits starting with 01, e.g. 01308697630.');
      if (pay.nagad_number.trim() && !isValidBdMobile(pay.nagad_number))
        return invalid('Invalid Nagad number', 'Nagad number must be 11 digits starting with 01, e.g. 01308697630.');
      if (!pay.cod_enabled && !pay.bkash_number.trim() && !pay.nagad_number.trim())
        return invalid('No payment method', 'Cash on Delivery is off and both bKash/Nagad numbers are empty — customers would have no way to pay. Add a number or turn COD on.');
      value = {
        ...pay,
        bkash_number: normalizeBdMobile(pay.bkash_number.trim()),
        nagad_number: normalizeBdMobile(pay.nagad_number.trim()),
        bkash_type: pay.bkash_type === 'merchant' ? 'merchant' : 'personal',
        nagad_type: pay.nagad_type === 'merchant' ? 'merchant' : 'personal',
      };
      setPayment(value as PaymentSettings);
    }
    if (key === 'delivery_settings') {
      const d = value as DeliverySettings;
      if (!isNonNegativeAmount(d.delivery_charge)) return invalid('Invalid delivery charge', 'Delivery charge cannot be negative.');
      if (!isNonNegativeAmount(d.min_order_amount)) return invalid('Invalid minimum order', 'Minimum order amount cannot be negative.');
    }
    setIsSaving(true);

    const { data: existing, error: lookupError } = await supabase
      .from('site_settings')
      .select('id')
      .eq('key', key)
      .maybeSingle();
    if (lookupError) {
      setIsSaving(false);
      toast({ title: 'Error saving settings', description: 'Could not check existing settings — nothing was saved. Please retry.', variant: 'destructive' });
      return;
    }

    let error;
    let written = 0;
    if (existing) {
      const result = await supabase
        .from('site_settings')
        .update({ value: value as unknown as NonNullable<import('@/integrations/supabase/types').Json>, updated_at: new Date().toISOString() })
        .eq('key', key)
        .select('key');
      error = result.error;
      written = result.data?.length ?? 0;
    } else {
      const result = await supabase
        .from('site_settings')
        .insert([{ key, value: value as unknown as NonNullable<import('@/integrations/supabase/types').Json> }])
        .select('key');
      error = result.error;
      written = result.data?.length ?? 0;
    }

    if (error || written === 0) {
      toast({ title: 'Error saving settings', description: error?.message || 'Nothing was written — please retry.', variant: 'destructive' });
    } else {
      toast({ title: 'Settings saved', description: 'Your changes have been saved successfully' });
    }
    setIsSaving(false);
  };

  if (isLoading) {
    return (
      <div className="flex justify-center py-12">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-3xl font-bold">Site Settings</h1>
        <p className="text-muted-foreground">Configure your restaurant website</p>
      </div>

      <Tabs defaultValue="general" className="space-y-6">
        <TabsList className="grid h-auto w-full max-w-2xl grid-cols-3 p-1">
          <TabsTrigger value="general" aria-label="General" className="h-10 min-w-0 gap-2">
            <Building className="h-4 w-4" />
            <span className="hidden sm:inline">General</span>
          </TabsTrigger>
          <TabsTrigger value="payment" aria-label="Payment" className="h-10 min-w-0 gap-2">
            <CreditCard className="h-4 w-4" />
            <span className="hidden sm:inline">Payment</span>
          </TabsTrigger>
          <TabsTrigger value="delivery" aria-label="Delivery" className="h-10 min-w-0 gap-2">
            <Truck className="h-4 w-4" />
            <span className="hidden sm:inline">Delivery</span>
          </TabsTrigger>
        </TabsList>

        {/* General Settings */}
        <TabsContent value="general">
          <Card>
            <CardHeader>
              <CardTitle>General Information</CardTitle>
              <CardDescription>Basic information about your restaurant</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="restaurant_name">Restaurant Name</Label>
                  <Input
                    id="restaurant_name"
                    value={general.restaurant_name}
                    onChange={(e) => setGeneral({ ...general, restaurant_name: e.target.value })}
                    placeholder="Your Restaurant"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="tagline">Tagline</Label>
                  <Input
                    id="tagline"
                    value={general.tagline}
                    onChange={(e) => setGeneral({ ...general, tagline: e.target.value })}
                    placeholder="Delicious food, great atmosphere"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="phone">Phone Number</Label>
                  <Input
                    id="phone"
                    value={general.phone}
                    onChange={(e) => setGeneral({ ...general, phone: e.target.value })}
                    placeholder="01863-339695"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Email Address</Label>
                  <Input
                    id="email"
                    type="email"
                    value={general.email}
                    onChange={(e) => setGeneral({ ...general, email: e.target.value })}
                    placeholder="info@restaurant.com"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="address">Address</Label>
                <Textarea
                  id="address"
                  value={general.address}
                  onChange={(e) => setGeneral({ ...general, address: e.target.value })}
                  placeholder="123 Main Street, City, Country"
                  rows={2}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="google_maps_url">Google Maps URL</Label>
                <Input
                  id="google_maps_url"
                  value={general.google_maps_url}
                  onChange={(e) => setGeneral({ ...general, google_maps_url: e.target.value })}
                  placeholder="https://maps.google.com/..."
                />
              </div>

              <div className="border-t pt-6">
                <h3 className="font-medium mb-4">Social Media Links</h3>
                <div className="grid sm:grid-cols-3 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="facebook_url">Facebook</Label>
                    <Input
                      id="facebook_url"
                      value={general.facebook_url}
                      onChange={(e) => setGeneral({ ...general, facebook_url: e.target.value })}
                      placeholder="https://facebook.com/..."
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="instagram_url">Instagram</Label>
                    <Input
                      id="instagram_url"
                      value={general.instagram_url}
                      onChange={(e) => setGeneral({ ...general, instagram_url: e.target.value })}
                      placeholder="https://instagram.com/..."
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="twitter_url">Twitter</Label>
                    <Input
                      id="twitter_url"
                      value={general.twitter_url}
                      onChange={(e) => setGeneral({ ...general, twitter_url: e.target.value })}
                      placeholder="https://twitter.com/..."
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <Button onClick={() => saveSettings('general', general)} disabled={isSaving || loadFailed}>
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
                  Save Changes
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Payment Settings */}
        <TabsContent value="payment">
          <Card>
            <CardHeader>
              <CardTitle>Payment Settings</CardTitle>
              <CardDescription>Configure your payment methods</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid sm:grid-cols-2 gap-6">
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <BkashLogo className="w-12 h-12" />
                    <div>
                      <h4 className="font-semibold">bKash</h4>
                      <p className="text-sm text-muted-foreground">Send Money Number</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="bkash_number">bKash Number</Label>
                    <Input
                      id="bkash_number"
                      value={payment.bkash_number}
                      onChange={(e) => setPayment({ ...payment, bkash_number: e.target.value })}
                      placeholder="01XXXXXXXXX"
                      inputMode="numeric"
                      aria-invalid={!!payment.bkash_number.trim() && !isValidBdMobile(payment.bkash_number)}
                    />
                    {!!payment.bkash_number.trim() && !isValidBdMobile(payment.bkash_number) && (
                      <p className="text-sm text-destructive">Must be 11 digits starting with 01.</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="bkash_type">bKash Account Type</Label>
                    <select id="bkash_type" value={payment.bkash_type || 'personal'}
                      onChange={(e) => setPayment({ ...payment, bkash_type: e.target.value })}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                      <option value="personal">Personal (Send Money)</option>
                      <option value="merchant">Merchant (Payment)</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <NagadLogo className="w-12 h-12" />
                    <div>
                      <h4 className="font-semibold">Nagad</h4>
                      <p className="text-sm text-muted-foreground">Send Money Number</p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="nagad_number">Nagad Number</Label>
                    <Input
                      id="nagad_number"
                      value={payment.nagad_number}
                      onChange={(e) => setPayment({ ...payment, nagad_number: e.target.value })}
                      placeholder="01XXXXXXXXX"
                      inputMode="numeric"
                      aria-invalid={!!payment.nagad_number.trim() && !isValidBdMobile(payment.nagad_number)}
                    />
                    {!!payment.nagad_number.trim() && !isValidBdMobile(payment.nagad_number) && (
                      <p className="text-sm text-destructive">Must be 11 digits starting with 01.</p>
                    )}
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="nagad_type">Nagad Account Type</Label>
                    <select id="nagad_type" value={payment.nagad_type || 'personal'}
                      onChange={(e) => setPayment({ ...payment, nagad_type: e.target.value })}
                      className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm">
                      <option value="personal">Personal (Send Money)</option>
                      <option value="merchant">Merchant (Payment)</option>
                    </select>
                  </div>
                </div>
              </div>
              {!payment.cod_enabled && !payment.bkash_number.trim() && !payment.nagad_number.trim() && (
                <div className="bg-destructive/10 border border-destructive/30 rounded-lg p-4 text-sm text-foreground" role="alert">
                  <p><strong>Warning:</strong> Cash on Delivery is off and no bKash/Nagad number is set — customers would have no payment method at checkout. Saving is blocked until one method is available.</p>
                </div>
              )}

              <div className="border-t pt-6">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <CashOnDeliveryIcon className="w-12 h-12" />
                    <div>
                      <Label htmlFor="cod_enabled" className="font-semibold">Cash on Delivery / Pickup</Label>
                      <p className="text-sm text-muted-foreground">Allow customers to pay cash on delivery or pickup</p>
                    </div>
                  </div>
                  <Switch
                    id="cod_enabled"
                    aria-label="Cash on Delivery or Pickup"
                    checked={payment.cod_enabled}
                    onCheckedChange={(checked) => setPayment({ ...payment, cod_enabled: checked })}
                  />
                </div>
              </div>

              <div className="bg-warning/10 border border-warning/30 rounded-lg p-4 text-sm text-foreground">
                <p><strong>Note:</strong> These numbers will be displayed to customers during checkout for payment.</p>
              </div>

              <div className="flex justify-end">
                <Button onClick={() => saveSettings('payment_settings', payment)} disabled={isSaving || loadFailed}>
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
                  Save Changes
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Delivery Settings */}
        <TabsContent value="delivery">
          <Card>
            <CardHeader>
              <CardTitle>Delivery Settings</CardTitle>
              <CardDescription>Configure home delivery options for Kishoreganj Sadar</CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label htmlFor="delivery_enabled">Enable Home Delivery</Label>
                  <p className="text-sm text-muted-foreground">Allow customers to order for home delivery</p>
                </div>
                <Switch
                  id="delivery_enabled"
                  aria-label="Enable Home Delivery"
                  checked={delivery.enabled}
                  onCheckedChange={(checked) => setDelivery({ ...delivery, enabled: checked })}
                />
              </div>

              {delivery.enabled && (
                <>
                  <div className="grid sm:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <Label htmlFor="delivery_charge">Delivery Charge (৳)</Label>
                      <Input
                        id="delivery_charge"
                        type="number"
                        min={0}
                        value={delivery.delivery_charge}
                        onChange={(e) => setDelivery({ ...delivery, delivery_charge: parseFloat(e.target.value) || 0 })}
                        placeholder="50"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="min_order_amount">Minimum Order Amount (৳)</Label>
                      <Input
                        id="min_order_amount"
                        type="number"
                        min={0}
                        value={delivery.min_order_amount}
                        onChange={(e) => setDelivery({ ...delivery, min_order_amount: parseFloat(e.target.value) || 0 })}
                        placeholder="200"
                      />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Delivery Areas</Label>
                    <div className="bg-muted/50 rounded-lg p-4">
                      <div className="flex flex-wrap gap-2">
                        {delivery.delivery_areas.map((area, index) => (
                          <span key={index} className="bg-primary/10 text-primary px-3 py-1 rounded-full text-sm font-medium">
                            {area}
                          </span>
                        ))}
                      </div>
                      <p className="text-xs text-muted-foreground mt-2">
                        Currently, home delivery is available only in Kishoreganj Sadar.
                      </p>
                    </div>
                  </div>

                  <div className="bg-info/10 border border-info/30 rounded-lg p-4 text-sm text-foreground">
                    <p><strong>Info:</strong> Orders below the minimum amount will not be eligible for home delivery. Customers can still choose pickup.</p>
                  </div>
                </>
              )}

              <div className="flex justify-end">
                <Button onClick={() => saveSettings('delivery_settings', delivery)} disabled={isSaving || loadFailed}>
                  {isSaving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Save className="h-4 w-4 mr-2" />}
                  Save Changes
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};

export default Settings;
