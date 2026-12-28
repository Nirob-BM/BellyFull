import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

// CORS allowlist, fail-closed: ALLOWED_ORIGIN may hold a comma-separated
// list of exact origins. When unset we default to the live site origin
// instead of "*" (the old default let any website scrape this endpoint
// from a visitor's browser). Set ALLOWED_ORIGIN in Edge Function secrets
// if the site moves to a custom domain, e.g.
//   ALLOWED_ORIGIN="https://bellyfull.lovable.app,https://example.com"
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGIN") ||
  "https://bellyfull.lovable.app")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const corsHeadersFor = (req: Request): Record<string, string> => {
  const origin = req.headers.get("Origin") || "";
  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers":
      "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Vary": "Origin",
  };
  if (ALLOWED_ORIGINS.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
};

// Best-effort per-IP rate limit. Edge isolates are ephemeral and there
// may be several, so this is a scraping/cost brake, not a hard quota.
const RATE_LIMIT = 120; // requests per minute per IP (shared NAT friendly)
const hits = new Map<string, { count: number; resetAt: number }>();

const rateLimited = (req: Request): boolean => {
  const ip = (req.headers.get("x-forwarded-for") || "unknown")
    .split(",")[0].trim();
  const now = Date.now();
  const entry = hits.get(ip);
  if (!entry || now >= entry.resetAt) {
    hits.set(ip, { count: 1, resetAt: now + 60_000 });
    if (hits.size > 10_000) hits.clear();
    return false;
  }
  entry.count += 1;
  return entry.count > RATE_LIMIT;
};

Deno.serve(async (req) => {
  const corsHeaders = corsHeadersFor(req);
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }
  if (req.method !== "GET" && req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (rateLimited(req)) {
    return new Response(JSON.stringify({ error: "Too many requests" }), {
      status: 429,
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        "Retry-After": "60",
      },
    });
  }

  try {
    // Use the anon key (NOT the service role key) — the SECURITY DEFINER
    // RPC `get_public_payment_info` returns only the safe payment fields.
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
    );

    const { data, error } = await supabase.rpc("get_public_payment_info");

    if (error) throw error;

    const value = (data as Record<string, unknown>) || {};
    const safe = {
      bkash_number: typeof value.bkash_number === "string"
        ? value.bkash_number
        : "",
      nagad_number: typeof value.nagad_number === "string"
        ? value.nagad_number
        : "",
      bkash_type: value.bkash_type === "merchant" ? "merchant" : "personal",
      nagad_type: value.nagad_type === "merchant" ? "merchant" : "personal",
      // Fail closed: only a real boolean true enables COD.
      cod_enabled: value.cod_enabled === true,
    };

    return new Response(JSON.stringify(safe), {
      headers: {
        ...corsHeaders,
        "Content-Type": "application/json",
        // Payment numbers change rarely; a short shared cache cuts
        // scraping cost. Admin changes appear within a minute.
        "Cache-Control": "public, max-age=60",
      },
    });
  } catch (e) {
    console.error("get-payment-info error:", e);
    return new Response(
      JSON.stringify({ error: "Failed to load payment info" }),
      {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  }
});
