/**
 * BUILDER OUTPUT SPEC — every auto-generated API must conform to this template.
 *
 * Required invariants (the LLM fills in sections marked [IMPLEMENT]):
 *   1. Standardized JSON error envelope — same shape on every error, every API
 *   2. Input validation before any processing
 *   3. Rate limiting via KV (10 req/min free tier, 60 req/min paid)
 *   4. No persistent state — stateless only
 *   5. All responses include X-RateLimit-* headers
 */

// ─── [IMPLEMENT] API metadata ────────────────────────────────────────────────
const API_NAME = "uk-postcode-lookup";
const API_VERSION = "1.0.0";
// Rate limit buckets: requests allowed per 60-second window per IP
const RATE_LIMITS = { free: 10, basic: 60, pro: 300, ultra: 1000 };

// ─── Error envelope ───────────────────────────────────────────────────────────
function errorResponse(status, code, message, details = null) {
  const body = { error: { code, message } };
  if (details) body.error.details = details;
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function successResponse(data, meta = {}) {
  return new Response(
    JSON.stringify({ data, meta: { api: API_NAME, version: API_VERSION, ...meta } }),
    { status: 200, headers: { "Content-Type": "application/json" } }
  );
}

// ─── Rate limiter (Cloudflare KV) ────────────────────────────────────────────
async function checkRateLimit(env, ip, tier) {
  const limit = RATE_LIMITS[tier] ?? RATE_LIMITS.free;
  const key = `rl:${ip}:${Math.floor(Date.now() / 60000)}`;

  const current = parseInt((await env.RATE_LIMIT_KV.get(key)) ?? "0");
  if (current >= limit) {
    return { allowed: false, current, limit };
  }

  await env.RATE_LIMIT_KV.put(key, String(current + 1), { expirationTtl: 120 });
  return { allowed: true, current: current + 1, limit };
}

function rateLimitHeaders(current, limit) {
  return {
    "X-RateLimit-Limit": String(limit),
    "X-RateLimit-Remaining": String(Math.max(0, limit - current)),
    "X-RateLimit-Reset": String(Math.ceil(Date.now() / 60000) * 60),
  };
}

// ─── [IMPLEMENT] Input schema ─────────────────────────────────────────────────
// Define every accepted parameter: name, type, required, constraints.
// The LLM must fill this in based on the API's purpose.
const INPUT_SCHEMA = {
  postcode: {
    type: "string",
    required: true,
    description: "UK postcode to look up (e.g. 'SW1A 1AA' or 'SW1A1AA')",
    minLength: 5,
    maxLength: 8,
  },
};

function validateInput(params) {
  const errors = [];
  const validated = {};

  for (const [name, rules] of Object.entries(INPUT_SCHEMA)) {
    const raw = params.get(name) ?? params[name];

    if (rules.required && (raw === null || raw === undefined || raw === "")) {
      errors.push({ field: name, message: `'${name}' is required` });
      continue;
    }

    if (raw === null || raw === undefined) {
      if ("default" in rules) validated[name] = rules.default;
      continue;
    }

    if (rules.type === "integer") {
      const n = parseInt(raw, 10);
      if (isNaN(n)) { errors.push({ field: name, message: `'${name}' must be an integer` }); continue; }
      if (rules.min !== undefined && n < rules.min) { errors.push({ field: name, message: `'${name}' min is ${rules.min}` }); continue; }
      if (rules.max !== undefined && n > rules.max) { errors.push({ field: name, message: `'${name}' max is ${rules.max}` }); continue; }
      validated[name] = n;
    } else if (rules.type === "string") {
      const s = String(raw);
      if (rules.maxLength && s.length > rules.maxLength) { errors.push({ field: name, message: `'${name}' exceeds max length ${rules.maxLength}` }); continue; }
      if (rules.enum && !rules.enum.includes(s)) { errors.push({ field: name, message: `'${name}' must be one of: ${rules.enum.join(", ")}` }); continue; }
      validated[name] = s;
    } else {
      validated[name] = raw;
    }
  }

  return { valid: errors.length === 0, errors, validated };
}

// ─── [IMPLEMENT] Core logic ───────────────────────────────────────────────────
// This is the only section that changes per API. Everything above is fixed.
// The LLM receives: validated (clean, type-safe params), env (KV bindings).
// It must return: { data: <any>, meta: <optional object> }
// It must NOT: call external APIs that require auth, write to persistent storage,
//              or return raw strings — always return structured objects.
async function coreLogic(validated, env) {
  const postcode = validated.postcode.trim().replace(/\s+/g, "").toUpperCase();

  let response;
  try {
    response = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`);
  } catch (err) {
    throw { status: 502, message: "Failed to reach postcodes.io", detail: err.message };
  }

  if (response.status === 404) {
    throw { status: 404, message: `Postcode '${postcode}' not found` };
  }

  if (!response.ok) {
    throw { status: 502, message: "postcodes.io returned an error", detail: `HTTP ${response.status}` };
  }

  const body = await response.json();

  if (body.status !== 200 || !body.result) {
    throw { status: 502, message: "Unexpected response from postcodes.io" };
  }

  const r = body.result;

  return {
    data: {
      postcode: r.postcode,
      district: r.admin_district ?? null,
      county: r.admin_county ?? null,
      coordinates: {
        latitude: r.latitude,
        longitude: r.longitude,
      },
      region: r.region ?? null,
      country: r.country ?? null,
    },
    meta: {
      source: "postcodes.io",
      queried_postcode: postcode,
      canonical_postcode: r.postcode,
    },
  };
}

// ─── Request handler (do not modify below this line) ─────────────────────────
export default {
  async fetch(request, env) {
    const { method, url } = request;
    const { pathname, searchParams } = new URL(url);

    // Health check — RapidAPI pings this before listing approval
    if (pathname === "/health") {
      return new Response(JSON.stringify({ status: "ok", api: API_NAME, version: API_VERSION }), {
        headers: { "Content-Type": "application/json" },
      });
    }

    if (method !== "GET") {
      return errorResponse(405, "METHOD_NOT_ALLOWED", "Only GET requests are supported");
    }

    // Tier detection from RapidAPI subscription header
    const tier = (request.headers.get("X-RapidAPI-Subscription") ?? "free").toLowerCase();
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";

    // Rate limit check
    const rl = await checkRateLimit(env, ip, tier);
    const rlHeaders = rateLimitHeaders(rl.current, rl.limit);

    if (!rl.allowed) {
      return new Response(
        JSON.stringify({ error: { code: "RATE_LIMIT_EXCEEDED", message: "Too many requests. Upgrade your plan for higher limits.", retryAfter: 60 } }),
        { status: 429, headers: { "Content-Type": "application/json", "Retry-After": "60", ...rlHeaders } }
      );
    }

    // Input validation
    const { valid, errors, validated } = validateInput(searchParams);
    if (!valid) {
      return new Response(
        JSON.stringify({ error: { code: "INVALID_PARAMS", message: "Request validation failed", details: errors } }),
        { status: 400, headers: { "Content-Type": "application/json", ...rlHeaders } }
      );
    }

    // Core logic execution
    try {
      const { data, meta } = await coreLogic(validated, env);
      const res = successResponse(data, meta);
      for (const [k, v] of Object.entries(rlHeaders)) res.headers.set(k, v);
      return res;
    } catch (err) {
      // Never leak stack traces or internal messages to callers
      console.error(`[${API_NAME}] Internal error:`, err);
      return new Response(
        JSON.stringify({ error: { code: "INTERNAL_ERROR", message: "An unexpected error occurred. Please try again." } }),
        { status: 500, headers: { "Content-Type": "application/json", ...rlHeaders } }
      );
    }
  },
};
