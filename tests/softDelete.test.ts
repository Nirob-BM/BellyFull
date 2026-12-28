import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isMissingDeletedAt, isMissingRpc, excludeDeleted, runActiveQuery,
  softDeleteRow, restoreRow, type SoftDeleteClient, type SoftDeleteMutation,
} from "../src/lib/softDelete.ts";

test("missing deleted_at detection", () => {
  assert.equal(isMissingDeletedAt({ code: "42703", message: "column orders.deleted_at does not exist" }), true);
  assert.equal(isMissingDeletedAt({ code: "PGRST204", message: "Could not find the 'deleted_at' column in the schema cache" }), true);
  assert.equal(isMissingDeletedAt({ code: "42501", message: "permission denied" }), false);
  assert.equal(isMissingDeletedAt(null), false);
  // Code alone is not enough: another missing column must not downgrade
  // a soft delete into a permanent hard delete.
  assert.equal(isMissingDeletedAt({ code: "42703", message: "column orders.deleted_by does not exist" }), false);
  assert.equal(isMissingDeletedAt({ code: "PGRST204", message: "Could not find the 'foo' column in the schema cache" }), false);
});

test("missing RPC detection is narrow", () => {
  assert.equal(isMissingRpc({ code: "PGRST202", message: "Could not find the function public.admin_set_deleted_at in the schema cache" }), true);
  assert.equal(isMissingRpc({ code: "42883", message: "function public.admin_set_deleted_at(text, uuid, boolean) does not exist" }), true);
  // Other functions and permission failures are real errors, not fallback.
  assert.equal(isMissingRpc({ code: "42883", message: "function public.other_fn() does not exist" }), false);
  assert.equal(isMissingRpc({ code: "42501", message: "permission denied for function admin_set_deleted_at" }), false);
  assert.equal(isMissingRpc(null), false);
});

test("excludeDeleted drops stamped rows only", () => {
  const rows = [{ id: "1", deleted_at: null }, { id: "2", deleted_at: "2026-12-26T00:00:00Z" }, { id: "3" }];
  assert.deepEqual(excludeDeleted(rows).map((r) => r.id), ["1", "3"]);
});

test("runActiveQuery retries without filter when column missing", async () => {
  const calls: boolean[] = [];
  const r = await runActiveQuery(async (apply) => {
    calls.push(apply);
    return apply
      ? { data: null, error: { code: "42703", message: "column deleted_at does not exist" } }
      : { data: [1], error: null };
  });
  assert.deepEqual(calls, [true, false]);
  assert.equal(r.softDeleteReady, false);
  assert.deepEqual(r.data, [1]);
});

test("runActiveQuery does not retry on other errors", async () => {
  let calls = 0;
  const r = await runActiveQuery(async () => { calls++; return { data: null, error: { code: "42501", message: "denied" } }; });
  assert.equal(calls, 1);
  assert.equal(r.softDeleteReady, true);
});

function fakeClient(updateError: unknown, rows: unknown[] = [{ id: "row" }]) {
  const log: string[] = [];
  const chain = (label: string, error: unknown): SoftDeleteMutation => {
    const self: SoftDeleteMutation = {
      eq: (_c, id) => { log.push(`${label} eq ${id}`); return self; },
      is: (col) => { log.push(`${label} is ${col} null`); return self; },
      not: (col) => { log.push(`${label} not ${col} is null`); return self; },
      select: async () => ({ data: error ? null : rows, error: error as never }),
    };
    return self;
  };
  const client: SoftDeleteClient = {
    from: (table) => ({
      update: (values) => {
        log.push(`update ${table} ${JSON.stringify(values)}`);
        return chain("update", updateError);
      },
      delete: () => {
        log.push(`delete ${table}`);
        return chain("delete", null);
      },
    }),
  };
  return { client, log };
}

test("softDeleteRow stamps deleted_at when column exists", async () => {
  const { client, log } = fakeClient(null);
  const out = await softDeleteRow(client, "orders", "abc", new Date("2026-12-26T00:00:00Z"));
  assert.deepEqual(out, { ok: true, mode: "soft" });
  assert.match(log[0], /deleted_at.*2026-12-26/);
  assert.ok(log.includes("update is deleted_at null")); // state guard
  assert.ok(!log.some((l) => l.startsWith("delete")));
});

test("softDeleteRow falls back to hard delete only when column missing", async () => {
  const { client, log } = fakeClient({ code: "42703", message: "column deleted_at does not exist" });
  const out = await softDeleteRow(client, "reviews", "x1");
  assert.deepEqual(out, { ok: true, mode: "hard" });
  assert.ok(log.some((l) => l.startsWith("delete")));
});

test("softDeleteRow does not hard-delete on permission error", async () => {
  const { client, log } = fakeClient({ code: "42501", message: "permission denied" });
  const out = await softDeleteRow(client, "orders", "abc");
  assert.equal(out.ok, false);
  assert.ok(!log.some((l) => l.startsWith("delete")));
});

test("softDeleteRow 0-row update is failure, not fake success", async () => {
  const { client } = fakeClient(null, []);
  const out = await softDeleteRow(client, "orders", "gone");
  assert.equal(out.ok, false);
});

test("restoreRow 0-row update is failure, not fake success", async () => {
  const { client, log } = fakeClient(null, []);
  const out = await restoreRow(client, "orders", "active");
  assert.equal(out.ok, false);
  assert.ok(log.includes("update not deleted_at is null")); // state guard
});

test("softDeleteRow prefers admin RPC when available", async () => {
  const { client, log } = fakeClient({ code: "42501", message: "permission denied" });
  const rpcCalls: unknown[] = [];
  client.rpc = async (fn, args) => { rpcCalls.push([fn, args]); return { data: true, error: null }; };
  const out = await softDeleteRow(client, "orders", "abc");
  assert.deepEqual(out, { ok: true, mode: "soft" });
  assert.deepEqual(rpcCalls, [["admin_set_deleted_at", { _table: "orders", _id: "abc", _deleted: true }]]);
  assert.equal(log.length, 0);
});

test("softDeleteRow falls back to direct update when RPC missing (pre-SQL)", async () => {
  const { client, log } = fakeClient(null);
  client.rpc = async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function public.admin_set_deleted_at in the schema cache" } });
  const out = await softDeleteRow(client, "orders", "abc");
  assert.deepEqual(out, { ok: true, mode: "soft" });
  assert.ok(log.some((l) => l.startsWith("update")));
});

test("softDeleteRow surfaces RPC error instead of hiding it", async () => {
  const { client, log } = fakeClient(null);
  client.rpc = async () => ({ data: null, error: { message: "forbidden" } });
  const out = await softDeleteRow(client, "orders", "abc");
  assert.equal(out.ok, false);
  if (!out.ok) assert.equal(out.error.message, "forbidden");
  assert.equal(log.length, 0);
});

test("restoreRow uses RPC with _deleted false", async () => {
  const { client } = fakeClient(null);
  const rpcCalls: unknown[] = [];
  client.rpc = async (fn, args) => { rpcCalls.push([fn, args]); return { data: true, error: null }; };
  const out = await restoreRow(client, "orders", "abc");
  assert.equal(out.ok, true);
  assert.deepEqual(rpcCalls, [["admin_set_deleted_at", { _table: "orders", _id: "abc", _deleted: false }]]);
});

test("restoreRow clears deleted_at", async () => {
  const { client, log } = fakeClient(null);
  const out = await restoreRow(client, "reservations", "r1");
  assert.equal(out.ok, true);
  assert.match(log[0], /"deleted_at":null/);
});
