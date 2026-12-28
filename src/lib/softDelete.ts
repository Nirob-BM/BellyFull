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

/** True when PostgREST/Postgres says the deleted_at column does not exist yet. */
export function isMissingDeletedAt(error: SoftDeleteError | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42703" || error.code === "PGRST204") return true;
  const text = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`;
  return /deleted_at/.test(text) && /(does not exist|not find|schema cache|column)/i.test(text);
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
    update: (values: Record<string, unknown>) => {
      eq: (col: string, val: string) => PromiseLike<{ error: SoftDeleteError | null }>;
    };
    delete: () => {
      eq: (col: string, val: string) => PromiseLike<{ error: SoftDeleteError | null }>;
    };
  };
}

export type DeleteOutcome =
  | { ok: true; mode: "soft" }
  | { ok: true; mode: "hard" } // column missing: old hard delete, no undo
  | { ok: false; error: SoftDeleteError };

/** True when the admin_set_deleted_at RPC has not been created yet. */
export function isMissingRpc(error: SoftDeleteError | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "PGRST202" || error.code === "42883") return true;
  const text = `${error.message || ""} ${error.details || ""} ${error.hint || ""}`;
  return /admin_set_deleted_at/.test(text) &&
    /(does not exist|not find|schema cache|function)/i.test(text);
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
  const { error } = await client
    .from(table)
    .update({ deleted_at: now.toISOString() })
    .eq("id", id);
  if (!error) return { ok: true, mode: "soft" };
  if (!isMissingDeletedAt(error)) return { ok: false, error };
  const hard = await client.from(table).delete().eq("id", id);
  if (hard.error) return { ok: false, error: hard.error };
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
  const { error } = await client.from(table).update({ deleted_at: null }).eq("id", id);
  return { ok: !error, error };
}

export const SOFT_DELETE_SQL_HINT =
  "Undo is unavailable until the soft-delete SQL is run in Lovable (Database → SQL editor). This delete was permanent.";
