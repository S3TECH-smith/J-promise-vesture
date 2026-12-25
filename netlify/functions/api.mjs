/**
 * J Promise Vesture — Netlify Functions API
 *
 * Public:
 *   GET  /api/bootstrap          products + settings
 *   GET  /api/products           products only
 *   GET  /api/settings           settings only
 *   GET  /api/media/:id          uploaded photo/video (supports Range for video)
 * Auth:
 *   POST /api/auth/login         { password } -> signed httpOnly cookie
 *   POST /api/auth/logout
 *   GET  /api/auth/session
 * Admin (cookie + x-jpv-admin header required):
 *   POST   /api/admin/upload           multipart file -> { media }
 *   DELETE /api/admin/media/:id        delete unreferenced media
 *   POST   /api/admin/products         create product
 *   PUT    /api/admin/products/:id     update product
 *   DELETE /api/admin/products/:id     delete product (+ its media)
 *   PUT    /api/admin/settings         update store settings
 *
 * Required Netlify environment variables:
 *   ADMIN_PASSWORD  the admin dashboard password (choose a strong one)
 *   ADMIN_SECRET    long random string used to sign session cookies
 * If either is missing, admin login fails safely with a setup message.
 * There is intentionally NO default/hardcoded password.
 */
import { createHmac, createHash, randomUUID, timingSafeEqual } from "node:crypto";

const CATEGORIES = ["Clothing", "Shoes", "Accessories", "More"];
const MAX_MEDIA_PER_PRODUCT = 6;
const MAX_UPLOAD_BYTES = Math.floor(4.5 * 1024 * 1024); // under Netlify's ~6MB function payload limit
const MAX_JSON_BYTES = 100 * 1024;
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const COOKIE_NAME = "jpv_admin";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/avif"]);
const VIDEO_TYPES = new Set(["video/mp4", "video/webm", "video/quicktime"]);

const DEFAULT_SETTINGS = {
  whatsapp: "2349025997183",
  currency: "₦",
  storeAddress: "",
  openingHours: "",
  mapsUrl: "",
};

/* ---------------- helpers ---------------- */

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extraHeaders,
    },
  });
}

function fail(message, status = 400) {
  return json({ error: message }, status);
}

function cleanString(value, max) {
  return String(value ?? "").trim().slice(0, max);
}

function sha256(value) {
  return createHash("sha256").update(String(value)).digest();
}

function safeEqual(a, b) {
  const ba = Buffer.isBuffer(a) ? a : Buffer.from(String(a));
  const bb = Buffer.isBuffer(b) ? b : Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function isConfigured(env) {
  return Boolean(env.ADMIN_PASSWORD && env.ADMIN_SECRET && String(env.ADMIN_SECRET).length >= 16);
}

const SETUP_MESSAGE =
  "Admin is not set up yet. In Netlify, set the ADMIN_PASSWORD and ADMIN_SECRET environment variables (ADMIN_SECRET must be at least 16 characters), then redeploy. See the README.";

function signSession(env) {
  const exp = Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS;
  const payload = String(exp);
  const sig = createHmac("sha256", String(env.ADMIN_SECRET)).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

function sessionCookie(value, maxAge) {
  return `${COOKIE_NAME}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;
}

function isAuthenticated(req, env) {
  if (!isConfigured(env)) return false;
  const cookieHeader = req.headers.get("cookie") || "";
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${COOKIE_NAME}=([^;]+)`));
  if (!match) return false;
  const [payload, sig] = decodeURIComponent(match[1]).split(".");
  if (!payload || !sig) return false;
  const expected = createHmac("sha256", String(env.ADMIN_SECRET)).update(payload).digest("base64url");
  if (!safeEqual(sig, expected)) return false;
  const exp = Number(payload);
  return Number.isFinite(exp) && exp > Math.floor(Date.now() / 1000);
}

/* Simple in-memory login throttle (per function instance). */
const loginAttempts = new Map();
function loginThrottled(req) {
  const ip =
    req.headers.get("x-nf-client-connection-ip") ||
    (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() ||
    "unknown";
  const now = Date.now();
  const windowMs = 15 * 60 * 1000;
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.first > windowMs) {
    loginAttempts.set(ip, { first: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > 10;
}

async function readJson(req) {
  const text = await req.text();
  if (text.length > MAX_JSON_BYTES) throw new Error("Request body too large.");
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error("Invalid JSON body.");
  }
}

/* ---------------- data access ---------------- */

async function getProducts(dataStore) {
  const products = await dataStore.getJSON("products");
  return Array.isArray(products) ? products : [];
}

async function saveProducts(dataStore, products) {
  await dataStore.setJSON("products", products);
}

async function getSettings(dataStore) {
  const settings = await dataStore.getJSON("settings");
  return { ...DEFAULT_SETTINGS, ...(settings && typeof settings === "object" ? settings : {}) };
}

function sortProducts(products) {
  return [...products].sort((a, b) => {
    if (Boolean(b.featured) !== Boolean(a.featured)) return b.featured ? 1 : -1;
    return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
  });
}

/* ---------------- validation ---------------- */

function validateMediaList(value) {
  if (!Array.isArray(value)) throw new Error("Media must be a list.");
  if (value.length > MAX_MEDIA_PER_PRODUCT) {
    throw new Error(`A piece can have at most ${MAX_MEDIA_PER_PRODUCT} photos/videos.`);
  }
  const seen = new Set();
  return value.map((m) => {
    const id = cleanString(m && m.id, 80);
    const type = m && m.type === "video" ? "video" : "image";
    const contentType = cleanString(m && m.contentType, 60).toLowerCase();
    if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) throw new Error("Invalid media reference.");
    if (seen.has(id)) throw new Error("Duplicate media.");
    seen.add(id);
    const allowed = type === "video" ? VIDEO_TYPES : IMAGE_TYPES;
    if (!allowed.has(contentType)) throw new Error("Unsupported media type.");
    return { id, type, contentType };
  });
}

function validateProduct(body) {
  const name = cleanString(body.name, 120);
  if (!name) throw new Error("Product name is required.");
  const price = Number(body.price);
  if (!Number.isFinite(price) || price < 0 || price > 1e12) {
    throw new Error("Price must be a valid amount.");
  }
  const category = CATEGORIES.includes(body.category) ? body.category : "More";
  const sizes = Array.isArray(body.sizes)
    ? body.sizes.map((s) => cleanString(s, 30)).filter(Boolean).slice(0, 30)
    : [];
  let stock = null;
  if (body.stock !== null && body.stock !== undefined && body.stock !== "") {
    stock = Number(body.stock);
    if (!Number.isInteger(stock) || stock < 0 || stock > 1e9) {
      throw new Error("Stock must be a whole number, or left blank.");
    }
  }
  return {
    name,
    price: Math.round(price * 100) / 100,
    category,
    sizes,
    stock,
    featured: Boolean(body.featured),
    description: cleanString(body.description, 1000),
    media: validateMediaList(body.media || []),
  };
}

function validateSettings(body) {
  const whatsapp = String(body.whatsapp ?? "").replace(/\D/g, "");
  if (whatsapp && (whatsapp.length < 7 || whatsapp.length > 15)) {
    throw new Error("WhatsApp number must include the country code, e.g. +234 902 599 7183.");
  }
  const currency = cleanString(body.currency || "₦", 4).replace(/[<>"']/g, "") || "₦";
  const mapsUrl = cleanString(body.mapsUrl, 500);
  if (mapsUrl) {
    let url;
    try { url = new URL(mapsUrl); } catch { throw new Error("Google Maps link is not a valid URL."); }
    if (url.protocol !== "https:") throw new Error("Google Maps link must start with https://");
  }
  return {
    whatsapp: whatsapp || DEFAULT_SETTINGS.whatsapp,
    currency,
    storeAddress: cleanString(body.storeAddress, 300),
    openingHours: cleanString(body.openingHours, 200),
    mapsUrl,
  };
}

/** Basic magic-byte sniff so a renamed file cannot pose as an image/video. */
function sniffType(buffer, declared) {
  const b = new Uint8Array(buffer.slice(0, 16));
  const ascii = (start, len) => String.fromCharCode(...b.slice(start, start + len));
  switch (declared) {
    case "image/jpeg": return b[0] === 0xff && b[1] === 0xd8;
    case "image/png": return b[0] === 0x89 && ascii(1, 3) === "PNG";
    case "image/gif": return ascii(0, 4) === "GIF8";
    case "image/webp": return ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
    case "image/avif": return ascii(4, 4) === "ftyp" && /avif|avis/.test(ascii(8, 4));
    case "video/mp4": return ascii(4, 4) === "ftyp";
    case "video/quicktime": return ascii(4, 4) === "ftyp" && ascii(8, 4).startsWith("qt");
    case "video/webm": return b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;
    default: return false;
  }
}

/* ---------------- route handler ---------------- */

/**
 * @param {Request} req
 * @param {{dataStore: object, mediaStore: object, env: object}} deps
 *   dataStore:  { getJSON(key), setJSON(key, value) }
 *   mediaStore: { set(id, arrayBuffer, metadata), get(id) -> {data, metadata}|null, delete(id) }
 */
export async function handleRequest(req, deps) {
  const { dataStore, mediaStore, env } = deps;
  const url = new URL(req.url);
  let path = url.pathname
    .replace(/^\/\.netlify\/functions\/api/, "")
    .replace(/^\/api/, "");
  if (path === "") path = "/";
  const method = req.method.toUpperCase();
  const segments = path.split("/").filter(Boolean).map(decodeURIComponent);

  try {
    /* ----- public ----- */
    if (method === "GET" && path === "/bootstrap") {
      const [products, settings] = await Promise.all([getProducts(dataStore), getSettings(dataStore)]);
      return json({ products: sortProducts(products), settings });
    }
    if (method === "GET" && path === "/products") {
      return json({ products: sortProducts(await getProducts(dataStore)) });
    }
    if (method === "GET" && path === "/settings") {
      return json({ settings: await getSettings(dataStore) });
    }
    if ((method === "GET" || method === "HEAD") && segments[0] === "media" && segments.length === 2) {
      const id = segments[1];
      if (!/^[A-Za-z0-9_-]{8,80}$/.test(id)) return fail("Not found.", 404);
      const found = await mediaStore.get(id);
      if (!found) return fail("Not found.", 404);
      const buffer = found.data instanceof ArrayBuffer ? found.data : await new Response(found.data).arrayBuffer();
      const contentType = (found.metadata && found.metadata.contentType) || "application/octet-stream";
      const total = buffer.byteLength;
      const headers = {
        "content-type": contentType,
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "accept-ranges": "bytes",
        "content-disposition": "inline",
      };
      const range = req.headers.get("range");
      const rangeMatch = range && range.match(/^bytes=(\d*)-(\d*)$/);
      if (rangeMatch && method === "GET") {
        let start = rangeMatch[1] === "" ? 0 : Number(rangeMatch[1]);
        let end = rangeMatch[2] === "" ? total - 1 : Number(rangeMatch[2]);
        if (rangeMatch[1] === "") { // suffix range: last N bytes
          start = Math.max(0, total - Number(rangeMatch[2] || 0));
          end = total - 1;
        }
        if (start > end || start >= total) {
          return new Response(null, { status: 416, headers: { "content-range": `bytes */${total}` } });
        }
        end = Math.min(end, total - 1);
        return new Response(buffer.slice(start, end + 1), {
          status: 206,
          headers: {
            ...headers,
            "content-range": `bytes ${start}-${end}/${total}`,
            "content-length": String(end - start + 1),
          },
        });
      }
      return new Response(method === "HEAD" ? null : buffer, {
        status: 200,
        headers: { ...headers, "content-length": String(total) },
      });
    }

    /* ----- auth ----- */
    if (method === "GET" && path === "/auth/session") {
      return json({ authenticated: isAuthenticated(req, env), configured: isConfigured(env) });
    }
    if (method === "POST" && (path === "/auth/login" || path === "/auth/logout")) {
      if (req.headers.get("x-jpv-admin") !== "1") return fail("Bad request.", 400);
      if (path === "/auth/logout") {
        return json({ ok: true }, 200, { "set-cookie": sessionCookie("", 0) });
      }
      if (!isConfigured(env)) return fail(SETUP_MESSAGE, 503);
      if (loginThrottled(req)) return fail("Too many login attempts. Please wait 15 minutes and try again.", 429);
      const body = await readJson(req);
      const ok = safeEqual(sha256(body.password ?? ""), sha256(env.ADMIN_PASSWORD));
      if (!ok) return fail("Incorrect password.", 401);
      return json({ ok: true }, 200, {
        "set-cookie": sessionCookie(signSession(env), SESSION_TTL_SECONDS),
      });
    }

    /* ----- admin ----- */
    if (segments[0] === "admin") {
      if (!isConfigured(env)) return fail(SETUP_MESSAGE, 503);
      if (!isAuthenticated(req, env)) return fail("Please log in as admin first.", 401);
      if (method !== "GET" && req.headers.get("x-jpv-admin") !== "1") return fail("Bad request.", 400);

      // Upload one photo/video
      if (method === "POST" && path === "/admin/upload") {
        const form = await req.formData();
        const file = form.get("file");
        if (!file || typeof file.arrayBuffer !== "function") return fail("No file was uploaded.");
        const contentType = String(file.type || "").toLowerCase();
        const isImage = IMAGE_TYPES.has(contentType);
        const isVideo = VIDEO_TYPES.has(contentType);
        if (!isImage && !isVideo) {
          return fail("Only image or video files are allowed (JPG, PNG, WebP, GIF, AVIF, MP4, WebM, MOV).");
        }
        if (file.size > MAX_UPLOAD_BYTES) {
          return fail("That file is larger than 4.5 MB. Please compress it or use a shorter video.");
        }
        if (file.size === 0) return fail("That file is empty.");
        const buffer = await file.arrayBuffer();
        if (!sniffType(buffer, contentType)) {
          return fail("That file does not look like a real image/video of its type.");
        }
        const id = randomUUID();
        const type = isVideo ? "video" : "image";
        await mediaStore.set(id, buffer, { contentType, type });
        return json({ media: { id, type, contentType } }, 201);
      }

      // Delete unreferenced media (cleanup)
      if (method === "DELETE" && segments[1] === "media" && segments.length === 3) {
        const id = segments[2];
        const products = await getProducts(dataStore);
        const inUse = products.some((p) => (p.media || []).some((m) => m.id === id));
        if (inUse) return fail("That photo/video is still used by a product.", 409);
        await mediaStore.delete(id);
        return json({ ok: true });
      }

      // Create product
      if (method === "POST" && path === "/admin/products") {
        const data = validateProduct(await readJson(req));
        const products = await getProducts(dataStore);
        const now = new Date().toISOString();
        const product = { id: randomUUID(), ...data, createdAt: now, updatedAt: now };
        products.push(product);
        await saveProducts(dataStore, products);
        return json({ product }, 201);
      }

      // Update / delete product
      if (segments[1] === "products" && segments.length === 3 && (method === "PUT" || method === "DELETE")) {
        const id = segments[2];
        const products = await getProducts(dataStore);
        const index = products.findIndex((p) => p.id === id);
        if (index === -1) return fail("Product not found.", 404);
        const oldMedia = products[index].media || [];

        if (method === "DELETE") {
          products.splice(index, 1);
          await saveProducts(dataStore, products);
          const stillUsed = new Set(products.flatMap((p) => (p.media || []).map((m) => m.id)));
          for (const m of oldMedia) {
            if (!stillUsed.has(m.id)) { try { await mediaStore.delete(m.id); } catch { /* ignore */ } }
          }
          return json({ ok: true });
        }

        const data = validateProduct(await readJson(req));
        const product = {
          ...products[index],
          ...data,
          id,
          updatedAt: new Date().toISOString(),
        };
        products[index] = product;
        await saveProducts(dataStore, products);
        const kept = new Set(data.media.map((m) => m.id));
        const usedElsewhere = new Set(
          products.filter((p) => p.id !== id).flatMap((p) => (p.media || []).map((m) => m.id)),
        );
        for (const m of oldMedia) {
          if (!kept.has(m.id) && !usedElsewhere.has(m.id)) {
            try { await mediaStore.delete(m.id); } catch { /* ignore */ }
          }
        }
        return json({ product });
      }

      // Update settings
      if (method === "PUT" && path === "/admin/settings") {
        const settings = validateSettings(await readJson(req));
        await dataStore.setJSON("settings", settings);
        return json({ settings });
      }

      return fail("Not found.", 404);
    }

    return fail("Not found.", 404);
  } catch (err) {
    const message = err && err.message ? err.message : "Something went wrong.";
    const clientErrors = /required|valid|must|at most|Duplicate|Unsupported|too large|Invalid/;
    return fail(message, clientErrors.test(message) ? 400 : 500);
  }
}

/* ---------------- Netlify entry point ---------------- */

export default async (req) => {
  const { getStore } = await import("@netlify/blobs");
  const dataRaw = getStore({ name: "jpv-data", consistency: "strong" });
  const mediaRaw = getStore({ name: "jpv-media", consistency: "strong" });

  const dataStore = {
    getJSON: (key) => dataRaw.get(key, { type: "json" }),
    setJSON: (key, value) => dataRaw.setJSON(key, value),
  };
  const mediaStore = {
    set: (id, buffer, metadata) => mediaRaw.set(id, buffer, { metadata }),
    get: async (id) => {
      const result = await mediaRaw.getWithMetadata(id, { type: "arrayBuffer" });
      if (!result) return null;
      return { data: result.data, metadata: result.metadata || {} };
    },
    delete: (id) => mediaRaw.delete(id),
  };

  return handleRequest(req, { dataStore, mediaStore, env: process.env });
};
