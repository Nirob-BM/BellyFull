-- Phase A1: expand orders.order_status workflow.
-- Admin UI (src/pages/admin/Orders.tsx) sends preparing / ready_for_pickup /
-- out_for_delivery / delivered, but the original CHECK constraint only allowed
-- pending / approved / rejected, so those updates failed at the database.
-- Run this in Lovable: More -> Database -> Manage -> SQL editor.

DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'orders'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%order_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.orders DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;

ALTER TABLE public.orders
  ADD CONSTRAINT orders_order_status_check
  CHECK (order_status IN (
    'pending',
    'approved',
    'preparing',
    'ready_for_pickup',
    'out_for_delivery',
    'delivered',
    'rejected'
  ));
