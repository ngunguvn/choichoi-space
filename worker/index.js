// Cloudflare Worker for choichoi.space: serves the static site from ./public and handles /api/* (registrations).
// Registrations live in one SQLite-backed Durable Object ("BOOKINGS"), so seat counting is exact.
import { DurableObject } from "cloudflare:workers";

// Keep in step with ACT in src/template.html.
const ACTS = {
  viet: { cap: 20, name: "cùng viết", p: "VI" },
  doc: { cap: 20, name: "cùng đọc", p: "DO" },
  ve: { cap: 20, name: "cùng vẽ", p: "VE" },
  film: { cap: 35, name: "All of a Sudden", p: "PH" },
};

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
const clean = (v, max) => String(v ?? "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max);
const normPhone = (v) => String(v ?? "").replace(/[\s.\-()]/g, "").replace(/^\+?84/, "0");
const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const rnd = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => CODE_CHARS[b % CODE_CHARS.length]).join("");

export class Bookings extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      act TEXT NOT NULL,
      name TEXT NOT NULL,
      phone TEXT NOT NULL,
      email TEXT NOT NULL DEFAULT '',
      qty INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      cancelled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`);
  }

  taken() {
    const t = Object.fromEntries(Object.keys(ACTS).map((k) => [k, 0]));
    for (const r of this.sql.exec("SELECT act, COALESCE(SUM(qty),0) AS n FROM bookings WHERE cancelled = 0 GROUP BY act")) {
      if (r.act in t) t[r.act] = Number(r.n);
    }
    return t;
  }

  // Calls run one at a time inside the object, so the capacity check and the insert cannot race.
  book(b) {
    const t = this.taken();
    const dup = this.sql.exec("SELECT code FROM bookings WHERE act = ? AND phone = ? AND cancelled = 0", b.act, b.phone).toArray()[0];
    if (dup) return { ok: false, error: "dup", code: dup.code, taken: t };
    const left = ACTS[b.act].cap - t[b.act];
    if (b.qty > left) return { ok: false, error: "full", left: Math.max(0, left), taken: t };
    let code;
    for (let i = 0; i < 30; i++) {
      code = `${ACTS[b.act].p}-${rnd()}`;
      if (!this.sql.exec("SELECT 1 FROM bookings WHERE code = ?", code).toArray().length) break;
    }
    this.sql.exec(
      "INSERT INTO bookings (code, act, name, phone, email, qty, note, created_at) VALUES (?,?,?,?,?,?,?,?)",
      code, b.act, b.name, b.phone, b.email, b.qty, b.note, new Date().toISOString()
    );
    t[b.act] += b.qty;
    return { ok: true, code, taken: t };
  }

  list() {
    return this.sql.exec("SELECT * FROM bookings ORDER BY id DESC").toArray().map((r) => ({
      code: r.code, act: r.act, name: r.name, phone: r.phone, email: r.email, qty: r.qty, note: r.note,
      cx: !!r.cancelled, at: Date.parse(r.created_at),
    }));
  }

  setCancelled(code, cancelled) {
    const r = this.sql.exec("SELECT act, qty, cancelled FROM bookings WHERE code = ?", code).toArray()[0];
    if (!r) return { ok: false, error: "missing" };
    if (!cancelled && r.cancelled && ACTS[r.act] && r.qty > ACTS[r.act].cap - this.taken()[r.act]) return { ok: false, error: "full" };
    this.sql.exec("UPDATE bookings SET cancelled = ? WHERE code = ?", cancelled ? 1 : 0, code);
    return { ok: true };
  }
}

const store = (env) => env.BOOKINGS.get(env.BOOKINGS.idFromName("all"));

async function readJson(request) {
  if (Number(request.headers.get("content-length") || 0) > 8000) return null;
  const text = await request.text();
  if (text.length > 8000) return null;
  try { return JSON.parse(text); } catch { return null; }
}

// The manager view (/#quan-ly) sends the ADMIN_KEY secret as a bearer token.
async function isAdmin(request, env) {
  const key = env.ADMIN_KEY || "";
  const got = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!key || !got) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([enc.encode(key), enc.encode(got)].map((v) => crypto.subtle.digest("SHA-256", v)));
  return crypto.subtle.timingSafeEqual(a, b);
}

async function book(request, env) {
  const d = await readJson(request);
  if (!d) return json({ ok: false, error: "input" }, 400);
  const act = String(d.act || "");
  const b = {
    act,
    name: clean(d.name, 100),
    phone: normPhone(d.phone).slice(0, 15),
    email: clean(d.email, 120),
    qty: Number.parseInt(d.qty, 10),
    note: clean(d.note, 500),
  };
  if (!ACTS[act] || !b.name || !/^0\d{9,10}$/.test(b.phone) || !(b.qty >= 1 && b.qty <= 5) ||
      (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email))) {
    return json({ ok: false, error: "input" }, 400);
  }
  return json(await store(env).book(b));
}

async function bookings(request, env) {
  if (!(await isAdmin(request, env))) return json({ ok: false, error: "auth" }, 401);
  const s = store(env);
  if (request.method === "POST") {
    const d = await readJson(request);
    if (!d || typeof d.code !== "string") return json({ ok: false, error: "input" }, 400);
    const r = await s.setCancelled(clean(d.code, 20), !!d.cancelled);
    return json({ ...r, bookings: await s.list() });
  }
  return json({ ok: true, bookings: await s.list() });
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    const m = request.method;
    if (m === "GET" && pathname === "/api/seats") return json({ ok: true, taken: await store(env).taken() });
    if (m === "POST" && pathname === "/api/book") return book(request, env);
    if ((m === "GET" || m === "POST") && pathname === "/api/bookings") return bookings(request, env);
    if (pathname.startsWith("/api/")) return json({ ok: false, error: "not found" }, 404);
    return env.ASSETS.fetch(request);
  },
};
