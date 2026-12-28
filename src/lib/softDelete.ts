// Soft-delete helpers (item 5).
//
// Rows in orders / reservations / contact_submissions / reviews are
// soft-deleted by stamping `deleted_at` instead of a hard DELETE, so an
// accidental delete can be undone (toast Undo / Deleted view restore).
//
// The column arrives via supabase/migrations/20261226030000_soft_delete.sql,
// which the owner runs manually in Lovable. Until then every helper here
// degrades safely: list queries retry without the deleted_at filter, and
// a delete falls back to the old hard delete (reported via mode:"hard" so
// the UI can warn that undo is unavailable and the SQL still needs running).

export type SoftDeleteTable =
  | "orders"
  | "reservations"
  | "contact_submissions"
  | "reviews";

export interface SoftDeleteError {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

/**
 * True only when PostgREST/Postgres says the deleted_at column itself does
 * not exist yet. The error code alone is NOT enough: 42703/PGRST204 also
 * fire for other missing columns, and treating those as "column missing"
 * used to downgrade a soft delete into a permanent hard delete.
 */
export function isMissingDeletedAt(error: SoftDeleteError | null | undefined): boolean {
  if (!error) return false;
  const text = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`;
  if (!/deleted_at/.test(text)) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  return /(does not exist|not find|schema cache|column)/i.test(text);
}

/** Client-side guard: drop soft-deleted rows from an already-fetched list. */
export function excludeDeleted<T extends { deleted_at?: string | null }>(rows: T[]): T[] {
  return rows.filter((r) => !r.deleted_at);
}

/**
 * Add `.is("deleted_at", null)` (active rows) or `.not("deleted_at","is",null)`
 * (deleted rows) to a Supabase query builder. Centralised cast because
 * deleted_at is not in the generated DB types until the migration is applied
 * and types are regenerated.
 */
export function withDeletedFilter<Q>(query: Q, mode: "active" | "deleted"): Q {
  const q = query as unknown as {
    is: (col: string, val: null) => Q;
    not: (col: string, op: string, val: null) => Q;
  };
  return mode === "active" ? q.is("deleted_at", null) : q.not("deleted_at", "is", null);
}

interface QueryResult {
  error: SoftDeleteError | null;
}

/**
 * Run a list/count query with the deleted_at filter; if the column does not
 * exist yet, retry the same query without it so lists keep working pre-SQL.
 * `build` must create a FRESH query each call (builders are single-use).
 */
export async function runActiveQuery<R extends QueryResult>(
  build: (applyDeletedFilter: boolean) => PromiseLike<R>,
): Promise<R & { softDeleteReady: boolean }> {
  const first = await build(true);
  if (!isMissingDeletedAt(first.error)) return { ...first, softDeleteReady: true };
  const retry = await build(false);
  return { ...retry, softDeleteReady: false };
}

// Minimal structural client so this stays testable without Supabase types.
// Mutations end in `.select("id")` so the affected-row count is visible:
// a 0-row update/delete (row already gone, already in that state, or RLS
// hid it) must never be reported as success.
export interface SoftDeleteMutation {
  eq: (col: string, val: string) => SoftDeleteMutation;
  is: (col: string, val: null) => SoftDeleteMutation;
  not: (col: string, op: string, val: null) => SoftDeleteMutation;
  select: (
    cols: string,
  ) => PromiseLike<{ data: unknown[] | null; error: SoftDeleteError | null }>;
}

export interface SoftDeleteClient {
  // Preferred path (2026-12-28): SECURITY DEFINER RPC that checks the
  // admin role server-side and stamps deleted_at itself, so a direct
  // table UPDATE blocked by RLS/grants/triggers can no longer break
  // admin delete silently. Optional: pre-SQL clients fall back below.
  rpc?: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: SoftDeleteError | null }>;
  from: (table: SoftDeleteTable) => {
    update: (values: Record<string, unknown>) => SoftDeleteMutation;
    delete: () => SoftDeleteMutation;
  };
}

const rowNotChanged = (): SoftDeleteError => ({
  message: "Row not found or already in that state.",
});

export type DeleteOutcome =
  | { ok: true; mode: "soft" }
  | { ok: true; mode: "hard" } // column missing: old hard delete, no undo
  | { ok: false; error: SoftDeleteError };

/**
 * True only when the admin_set_deleted_at RPC itself is missing. A bare
 * 42883/PGRST202 can come from some other function, and "permission
 * denied for function" is a real authorization failure — neither may
 * silently downgrade to the direct-update fallback.
 */
export function isMissingRpc(error: SoftDeleteError | null | undefined): boolean {
  if (!error) return false;
  const text = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`;
  if (!/admin_set_deleted_at/.test(text)) return false;
  if (/permission denied/i.test(text)) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  return /(does not exist|not find|schema cache)/i.test(text);
}

/**
 * Try the RPC path. Returns null when the RPC is unavailable (pre-SQL)
 * so the caller falls back to the direct update; otherwise the outcome.
 */
async function rpcSetDeletedAt(
  client: SoftDeleteClient,
  table: SoftDeleteTable,
  id: string,
  deleted: boolean,
): Promise<{ ok: boolean; error: SoftDeleteError | null } | null> {
  if (!client.rpc) return null;
  const { data, error } = await client.rpc("admin_set_deleted_at", {
    _table: table,
    _id: id,
    _deleted: deleted,
  });
  if (error) {
    if (isMissingRpc(error)) return null;
    return { ok: false, error };
  }
  // RPC returns true only when a row was actually stamped/cleared.
  if (data !== true) {
    return { ok: false, error: { message: "Row not found or already in that state." } };
  }
  return { ok: true, error: null };
}

/** Soft-delete one row; falls back to hard delete only if deleted_at is missing. */
export async function softDeleteRow(
  client: SoftDeleteClient,
  table: SoftDeleteTable,
  id: string,
  now: Date = new Date(),
): Promise<DeleteOutcome> {
  const viaRpc = await rpcSetDeletedAt(client, table, id, true);
  if (viaRpc) {
    return viaRpc.ok
      ? { ok: true, mode: "soft" }
      : { ok: false, error: viaRpc.error as SoftDeleteError };
  }
  // State guard (deleted_at IS NULL): re-deleting must not overwrite the
  // original deleted_at, and a 0-row result is a failure, not success.
  const { data, error } = await client
    .from(table)
    .update({ deleted_at: now.toISOString() })
    .eq("id", id)
    .is("deleted_at", null)
    .select("id");
  if (!error) {
    return data && data.length > 0
      ? { ok: true, mode: "soft" }
      : { ok: false, error: rowNotChanged() };
  }
  if (!isMissingDeletedAt(error)) return { ok: false, error };
  const hard = await client.from(table).delete().eq("id", id).select("id");
  if (hard.error) return { ok: false, error: hard.error };
  if (!hard.data || hard.data.length === 0) {
    return { ok: false, error: rowNotChanged() };
  }
  return { ok: true, mode: "hard" };
}

/** Undo a soft delete. Fails (no fallback) if the column does not exist. */
export async function restoreRow(
  client: SoftDeleteClient,
  table: SoftDeleteTable,
  id: string,
): Promise<{ ok: boolean; error: SoftDeleteError | null }> {
  const viaRpc = await rpcSetDeletedAt(client, table, id, false);
  if (viaRpc) return viaRpc;
  // State guard (deleted_at IS NOT NULL): restoring an active row is a
  // 0-row failure, not a fake success.
  const { data, error } = await client
    .from(table)
    .update({ deleted_at: null })
    .eq("id", id)
    .not("deleted_at", "is", null)
    .select("id");
  if (error) return { ok: false, error };
  if (!data || data.length === 0) return { ok: false, error: rowNotChanged() };
  return { ok: true, error: null };
}

export const SOFT_DELETE_SQL_HINT =
  "Undo is unavailable until the soft-delete SQL is run in Lovable (Database → SQL editor). This delete was permanent.";
