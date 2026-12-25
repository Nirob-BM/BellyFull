/**
 * Order status workflow — single source of truth for the admin Orders page.
 * Keep in sync with the `orders.order_status` database check constraint
 * (see AGENTS.md): change both together.
 */
export type OrderStatus =
  | "pending"
  | "approved"
  | "preparing"
  | "out_for_delivery"
  | "ready_for_pickup"
  | "delivered"
  | "rejected";

export const ORDER_STATUSES: readonly OrderStatus[] = [
  "pending",
  "approved",
  "preparing",
  "out_for_delivery",
  "ready_for_pickup",
  "delivered",
  "rejected",
];

/**
 * Next status in the workflow, or null when the order is in a terminal
 * state (delivered / rejected) or the status is unknown.
 * Pickup orders go preparing -> ready_for_pickup; everything else is
 * treated as delivery (preparing -> out_for_delivery).
 */
export function nextOrderStatus(
  status: OrderStatus,
  deliveryType: string | null | undefined,
): OrderStatus | null {
  switch (status) {
    case "pending":
      return "approved";
    case "approved":
      return "preparing";
    case "preparing":
      return deliveryType === "pickup" ? "ready_for_pickup" : "out_for_delivery";
    case "out_for_delivery":
    case "ready_for_pickup":
      return "delivered";
    default:
      return null;
  }
}

export function isTerminalOrderStatus(status: OrderStatus): boolean {
  return status === "delivered" || status === "rejected";
}
