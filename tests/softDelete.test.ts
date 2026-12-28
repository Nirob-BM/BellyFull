import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isMissingDeletedAt, excludeDeleted, runActiveQuery,
  softDeleteRow, restoreRow, type SoftDeleteClient,
} from "../src/lib/softDelete.ts";

test("missing deleted_at detection", () => {
  assert.equal(isMissingDeletedAt({ code: "42703", message: "column orders.deleted_at does not exist" }), true);
  assert.equal(isMissingDeletedAt({ code: "PGRST204", message: "Could not find the 'deleted_at' column in the schema cache" }), true);
  assert.equal(isMissingDeletedAt({ code: "42501", message: "permission denied" }), false);
  assert.equal(isMissingDeletedAt(null), false);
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

function fakeClient(updateError: unknown) {
  const log: string[] = [];
  const client: SoftDeleteClient = {
    from: (table) => ({
      update: (values) => ({ eq: async (_c, id) => { log.push(`update ${table} ${id} ${JSON.stringify(values)}`); return { error: updateError as never }; } }),
      delete: () => ({ eq: async (_c, id) => { log.push(`delete ${table} ${id}`); return { error: null }; } }),
    }),
  };
  return { client, log };
}

test("softDeleteRow stamps deleted_at when column exists", async () => {
  const { client, log } = fakeClient(null);
  const out = await softDeleteRow(client, "orders", "abc", new Date("2026-12-26T00:00:00Z"));
  assert.deepEqual(out, { ok: true, mode: "soft" });
  assert.match(log[0], /deleted_at.*2026-12-26/);
  assert.equal(log.length, 1);
});

test("softDeleteRow falls back to hard delete only when column missing", async () => {
  const { client, log } = fakeClient({ code: "42703", message: "column deleted_at does not exist" });
  const out = await softDeleteRow(client, "reviews", "x1");
  assert.deepEqual(out, { ok: true, mode: "hard" });
  assert.deepEqual(log.map((l) => l.split(" ")[0]), ["update", "delete"]);
});

test("softDeleteRow does not hard-delete on permission error", async () => {
  const { client, log } = fakeClient({ code: "42501", message: "permission denied" });
  const out = await softDeleteRow(client, "orders", "abc");
  assert.equal(out.ok, false);
  assert.equal(log.length, 1);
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
  assert.equal(log.length, 1);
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
