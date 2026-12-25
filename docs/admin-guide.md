# Admin guide

Sign in at `/auth`, then open the admin panel at `/69`. On phones the panel
uses a bottom navigation bar; pending orders and reservations show as badges.

## Daily workflow

1. **Dashboard** — check Today's Tasks: pending orders, today's
   reservations, unread messages. Revenue cards compare against the
   previous period.
2. **Orders** — approve new orders, move them through preparing → ready /
   out for delivery → delivered, or reject with a reason. For bKash/Nagad
   orders, verify the transaction ID and payment screenshot in the order
   details before approving.
3. **Reservations** — confirm or decline table bookings.
4. **Reviews** — approve genuine reviews; they appear on the dish page only
   after approval. Delete spam.
5. **Contact Submissions** — read and mark messages handled.

## Menu and content

- **Menu Manager / Categories** — dishes, prices, photos, availability.
  Renaming a category moves its dishes with it. A category that still has
  dishes cannot be deleted.
- **Blog Posts / Events** — published posts appear on `/blog`; events on
  `/events` (past events are labelled Past).
- **Media Library** — uploaded images. Deleting an image that is still used
  by a dish or setting is blocked with a warning.

## Settings

- **Site Settings → General** — restaurant name and contact details. The
  name cannot be saved blank.
- **Payment** — bKash/Nagad numbers (11 digits starting with `01`) and the
  Cash on Delivery toggle. Turning COD off with no payment numbers leaves
  checkout with no payment method, so the panel warns about that.
- **Delivery** — delivery charge and minimum order.
- **Opening Hours** — weekly hours. Orders are blocked outside these hours,
  so keep them accurate, including Friday hours.

## Deletes and recovery

Deleting an order, reservation, contact or review is a soft-delete: use the
undo action right after deleting, or restore later from the Deleted view
(available once the soft-delete migration is applied).

## Password reset

Reset links from the sign-in page work once and expire after 5 minutes.
