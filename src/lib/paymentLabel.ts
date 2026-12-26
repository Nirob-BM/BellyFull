export type PaymentMethod = 'bkash' | 'nagad' | 'cod' | 'whatsapp';
export type DeliveryType = 'pickup' | 'delivery';

/** Cash ('cod') is available for both delivery and pickup when admin enables it. */
export function isCashAvailable(codEnabled: boolean, _deliveryType: DeliveryType): boolean {
  return codEnabled;
}

export function cashLabel(deliveryType: DeliveryType): string {
  return deliveryType === 'pickup' ? 'Cash on Pickup' : 'Cash on Delivery';
}

export function cashShortLabel(deliveryType: DeliveryType): string {
  return deliveryType === 'pickup' ? 'Cash' : 'COD';
}

export function cashHint(deliveryType: DeliveryType): string {
  return deliveryType === 'pickup'
    ? 'Pay cash at the restaurant when you pick up'
    : 'Pay cash when your order arrives';
}

export function paymentLabel(method: PaymentMethod, deliveryType: DeliveryType): string {
  if (method === 'cod') return cashLabel(deliveryType);
  if (method === 'whatsapp') return 'WhatsApp';
  return method === 'bkash' ? 'bKash' : 'Nagad';
}
