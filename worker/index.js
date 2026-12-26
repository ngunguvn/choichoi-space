// Cloudflare Worker for choichoi.space: serves the static site from ./public and handles /api/* (registrations).
// Registrations live in one SQLite-backed Durable Object ("BOOKINGS"), so seat counting is exact.
import { DurableObject } from "cloudflare:workers";

// Keep in step with ACT in src/template.html. price is per person, in đồng (0 = free).
const ACTS = {
  viet: { cap: 20, name: "cùng viết", title: "Cùng Viết", p: "VI", price: 100000, when: "Thứ Ba 29/12/2026", time: "19:00 – 21:00",
    bring: "Chúng ta sẽ viết cùng nhau, nên bạn hãy mang theo sổ và bút của mình nhé." },
  doc: { cap: 20, name: "cùng đọc", title: "Cùng Đọc", p: "DO", price: 100000, when: "Thứ Bảy 26/12/2026", time: "14:00 – 16:00",
    bring: "Chúng ta sẽ đọc cùng nhau và chia sẻ về những gì mình đang đọc, nên bạn hãy mang theo cuốn sách bạn đang đọc/muốn đọc nhé." },
  ve: { cap: 20, name: "cùng vẽ", title: "Cùng Vẽ", p: "VE", price: 100000, when: "Thứ Bảy 2/1/2027", time: "10:00 – 12:00",
    bring: "Chúng ta sẽ vẽ cùng nhau, nên bạn hãy mang theo dụng cụ vẽ của mình nhé." },
  talk: { cap: 30, name: "giờ mình làm gì trời?", title: "giờ mình làm gì trời?", p: "TC", price: 0, closed: true, when: "Thứ Bảy 26/12/2026", time: "14:30 – 16:30" },
  film: { cap: 35, name: "Thốt nhiên", title: "Thốt nhiên", p: "PH", price: 0, when: "Thứ Sáu 1/1/2027", time: "18:00 – 22:00" },
};
// Paid registrations get a SePay payment code: prefix CC + 6 digits (set the same template in SePay).
const PAY_CODE = /CC\d{6}/;
// Minutes an unpaid registration holds its seats. HOLD_MINUTES in the Worker's variables overrides it.
const holdMinutes = (env) => Math.max(5, Number(env && env.HOLD_MINUTES) || 60);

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
    for (const col of ["total INTEGER NOT NULL DEFAULT 0", "paid INTEGER NOT NULL DEFAULT 0", "paid_amount INTEGER NOT NULL DEFAULT 0", "paid_at TEXT", "email_sent_at TEXT", "email_error TEXT"]) {
      try { this.sql.exec(`ALTER TABLE bookings ADD COLUMN ${col}`); } catch (e) { /* already there */ }
    }
    this.sql.exec("CREATE TABLE IF NOT EXISTS payments (txn_id TEXT PRIMARY KEY, code TEXT, amount INTEGER, content TEXT, received_at TEXT NOT NULL)");
    this.hold = holdMinutes(env);
  }

  // Unpaid paid-activity registrations stop holding seats after this moment.
  cutoff() { return new Date(Date.now() - this.hold * 60e3).toISOString(); }
  active() { return "cancelled = 0 AND (total = 0 OR paid = 1 OR created_at >= ?)"; }

  taken() {
    const t = Object.fromEntries(Object.keys(ACTS).map((k) => [k, 0]));
    for (const r of this.sql.exec(`SELECT act, COALESCE(SUM(qty),0) AS n FROM bookings WHERE ${this.active()} GROUP BY act`, this.cutoff())) {
      if (r.act in t) t[r.act] = Number(r.n);
    }
    return t;
  }

  // Calls run one at a time inside the object, so the capacity check and the insert cannot race.
  book(b) {
    const t = this.taken();
    const dup = this.sql.exec(`SELECT code, paid, total, qty, created_at FROM bookings WHERE act = ? AND phone = ? AND ${this.active()}`, b.act, b.phone, this.cutoff()).toArray()[0];
    if (dup && dup.total > 0 && !dup.paid) {
      // Same person again before paying: show them the same transfer details.
      return { ok: true, again: true, code: dup.code, total: dup.total, qty: dup.qty, hold_until: Date.parse(dup.created_at) + this.hold * 60e3, taken: t };
    }
    if (dup) return { ok: false, error: "dup", code: dup.code, taken: t };
    const left = ACTS[b.act].cap - t[b.act];
    if (b.qty > left) return { ok: false, error: "full", left: Math.max(0, left), taken: t };
    const total = b.qty * ACTS[b.act].price;
    let code;
    for (let i = 0; i < 30; i++) {
      code = total > 0 ? "CC" + String(100000 + Math.floor(Math.random() * 900000)) : `${ACTS[b.act].p}-${rnd()}`;
      if (!this.sql.exec("SELECT 1 FROM bookings WHERE code = ?", code).toArray().length) break;
    }
    const now = new Date();
    this.sql.exec(
      "INSERT INTO bookings (code, act, name, phone, email, qty, note, total, created_at) VALUES (?,?,?,?,?,?,?,?,?)",
      code, b.act, b.name, b.phone, b.email, b.qty, b.note, total, now.toISOString()
    );
    t[b.act] += b.qty;
    return { ok: true, code, total, qty: b.qty, hold_until: total > 0 ? now.getTime() + this.hold * 60e3 : null, taken: t,
      booking: total === 0 && b.email ? this.get(code) : null }; // free: confirm by email right away
  }

  expired(r) { return r.total > 0 && !r.paid && !r.cancelled && r.created_at < this.cutoff(); }

  list() {
    return this.sql.exec("SELECT * FROM bookings ORDER BY id DESC").toArray().map((r) => ({
      code: r.code, act: r.act, name: r.name, phone: r.phone, email: r.email, qty: r.qty, note: r.note,
      cx: !!r.cancelled, at: Date.parse(r.created_at),
      total: r.total, paid: !!r.paid, paid_amount: r.paid_amount, paid_at: r.paid_at ? Date.parse(r.paid_at) : null, expired: this.expired(r),
      emailed: r.email_sent_at ? Date.parse(r.email_sent_at) : null, email_error: r.email_error || "",
    }));
  }

  get(code) { return this.sql.exec("SELECT * FROM bookings WHERE code = ?", code).toArray()[0] || null; }

  emailResult(code, ok, error) {
    if (ok) this.sql.exec("UPDATE bookings SET email_sent_at = ?, email_error = NULL WHERE code = ?", new Date().toISOString(), code);
    else this.sql.exec("UPDATE bookings SET email_error = ? WHERE code = ?", String(error || "").slice(0, 300), code);
  }

  status(code) {
    const r = this.sql.exec("SELECT * FROM bookings WHERE code = ?", code).toArray()[0];
    return r ? { paid: !!r.paid, total: r.total, cancelled: !!r.cancelled, expired: this.expired(r) } : null;
  }

  // A bank transfer reported by SePay. Each transaction id counts once.
  payment(txnId, code, amount, content) {
    if (this.sql.exec("SELECT 1 FROM payments WHERE txn_id = ?", txnId).toArray().length) return { duplicate: true };
    this.sql.exec("INSERT INTO payments (txn_id, code, amount, content, received_at) VALUES (?,?,?,?,?)", txnId, code || "", amount, content || "", new Date().toISOString());
    const r = code ? this.sql.exec("SELECT * FROM bookings WHERE code = ?", code).toArray()[0] : null;
    if (!r) return { matched: false };
    const got = r.paid_amount + amount;
    const done = !r.paid && got >= r.total;
    this.sql.exec("UPDATE bookings SET paid_amount = ?, paid = CASE WHEN ? THEN 1 ELSE paid END, paid_at = CASE WHEN ? THEN ? ELSE paid_at END WHERE id = ?",
      got, done ? 1 : 0, done ? 1 : 0, new Date().toISOString(), r.id);
    return { matched: true, completed: done, booking: done && !r.cancelled && r.email && !r.email_sent_at ? this.get(code) : null };
  }

  setPaid(code, paid) {
    const r = this.sql.exec("SELECT * FROM bookings WHERE code = ?", code).toArray()[0];
    if (!r) return { ok: false, error: "missing" };
    this.sql.exec("UPDATE bookings SET paid = ?, paid_at = CASE WHEN ? THEN COALESCE(paid_at, ?) ELSE NULL END WHERE id = ?", paid ? 1 : 0, paid ? 1 : 0, new Date().toISOString(), r.id);
    // Marked paid by hand: send the confirmation once, as when SePay reports the transfer.
    return { ok: true, booking: paid && !r.paid && !r.cancelled && r.email && !r.email_sent_at ? this.get(code) : null };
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

// The manager view (/admin) sends the ADMIN_KEY secret as a bearer token.
async function isAdmin(request, env) {
  const key = env.ADMIN_KEY || "";
  const got = (request.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!key || !got) return false;
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([enc.encode(key), enc.encode(got)].map((v) => crypto.subtle.digest("SHA-256", v)));
  return crypto.subtle.timingSafeEqual(a, b);
}

async function book(request, env, ctx) {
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
      (b.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(b.email)) || !b.email) {
    return json({ ok: false, error: "input" }, 400);
  }
  if (ACTS[act].closed) return json({ ok: false, error: "closed" }, 400);
  const r = await store(env).book(b);
  if (r.booking) ctx.waitUntil(sendConfirmation(env, r.booking));
  delete r.booking;
  return json(r);
}

async function bookings(request, env) {
  if (!(await isAdmin(request, env))) return json({ ok: false, error: "auth" }, 401);
  const s = store(env);
  if (request.method === "POST") {
    const d = await readJson(request);
    if (!d || typeof d.code !== "string") return json({ ok: false, error: "input" }, 400);
    const code = clean(d.code, 20);
    let r;
    if (d.resend) {
      // "Gửi lại email" in the manager view.
      const b = await s.get(code);
      r = b && (b.paid || b.total === 0) && !b.cancelled && b.email ? { ok: true, booking: b } : { ok: false, error: "noemail" };
    } else r = "paid" in d ? await s.setPaid(code, !!d.paid) : await s.setCancelled(code, !!d.cancelled);
    if (r.booking) await sendConfirmation(env, r.booking);
    delete r.booking;
    return json({ ...r, bookings: await s.list() });
  }
  return json({ ok: true, bookings: await s.list() });
}

// Bank details for the QR. Set BANK (VietQR bank code, e.g. ACB), BANK_NAME, BANK_ACCOUNT, BANK_HOLDER as Worker variables.
const payInfo = (env) => env.BANK && env.BANK_ACCOUNT
  ? { bank: env.BANK, bank_name: env.BANK_NAME || env.BANK, account: env.BANK_ACCOUNT, holder: env.BANK_HOLDER || "" }
  : null;

async function sepayAuthorized(request, env, raw) {
  if (env.SEPAY_SECRET) {
    const ts = request.headers.get("x-sepay-timestamp") || "";
    const sig = (request.headers.get("x-sepay-signature") || "").replace(/^sha256=/, "").toLowerCase();
    if (!ts || !sig || Math.abs(Date.now() / 1000 - Number(ts)) > 600) return false;
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SEPAY_SECRET), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${ts}.${raw}`)));
    const hex = [...mac].map((x) => x.toString(16).padStart(2, "0")).join("");
    return hex.length === sig.length && crypto.subtle.timingSafeEqual(new TextEncoder().encode(hex), new TextEncoder().encode(sig));
  }
  if (env.SEPAY_API_KEY) {
    const enc = new TextEncoder();
    const [a, b] = await Promise.all([enc.encode(`Apikey ${env.SEPAY_API_KEY}`), enc.encode(request.headers.get("authorization") || "")].map((v) => crypto.subtle.digest("SHA-256", v)));
    return crypto.subtle.timingSafeEqual(a, b);
  }
  return false; // nothing configured: refuse
}

// ---------- confirmation email (Resend) ----------
// Needs the secret RESEND_API_KEY and choichoi.space verified in Resend. MAIL_FROM overrides the sender.
const VENUE = "Tipsy Art, Lầu 2, 6B Nguyễn Cảnh Chân, P. Cầu Ông Lãnh, Tp. HCM";
const MAP = "https://maps.google.com/?q=Tipsy+Art+6B+Nguy%E1%BB%85n+C%E1%BA%A3nh+Ch%C3%A2n";
const money = (v) => Number(v || 0).toLocaleString("vi-VN") + "đ";
const escHtml = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function confirmationEmail(b) {
  const a = ACTS[b.act] || { name: b.act, title: b.act, when: "", time: "" };
  const title = a.title || a.name;
  const free = !(b.total > 0);
  const talk = b.act === "talk";
  const kind = talk ? "Trò chuyện" : free ? "Xem phim" : "No-Phone Gathering";
  // Ngu 20/12 08:17
  const subject = talk ? `Chơi Chơi xác nhận chỗ Trò chuyện "${title}"` : free ? "Chơi Chơi xác nhận chỗ xem phim Thốt Nhiên (All of a Sudden)" : `Chơi Chơi xác nhận chỗ ${title.replace(/ /g, "-")}`;
  const text = talk
    ? `Chào ${b.name},\n\n` +
      `Chơi Chơi đã nhận đăng ký ${b.qty} chỗ của bạn ở buổi trò chuyện ${title} cùng nhóm 11 hoạ sĩ của triển lãm Người Bình Thường.\n\n` +
      `Mã đăng ký: ${b.code}\nNgày: ${a.when}\nGiờ: ${a.time}\nĐịa điểm: ${VENUE}\nBản đồ: ${MAP}\n` +
      `Phí tham gia: miễn phí.\n\n` +
      `Khi đến, bạn chỉ cần đọc tên hoặc mã đăng ký.\n` +
      `Có gì cần hỏi, bạn cứ trả lời email này nhé.\n\nHẹn gặp bạn!\nChơi Chơi\nhttps://choichoi.space`
    : free
    ? `Chào ${b.name},\n\n` +
      `Chơi Chơi đã nhận đăng ký ${b.qty} chỗ của bạn ở buổi chiếu phim ${title} (Soudain, 2026) của đạo diễn Ryusuke Hamaguchi.\n\n` +
      `Mã đăng ký: ${b.code}\nNgày: ${a.when}\nGiờ: ${a.time}\nĐịa điểm: ${VENUE}\nBản đồ: ${MAP}\n` +
      `Phí tham gia: miễn phí, donation-based.\n\n` +
      `Khi đến, bạn chỉ cần đọc tên hoặc mã đăng ký.\n` +
      `Có gì cần hỏi, bạn cứ trả lời email này nhé.\n\nHẹn gặp bạn!\nChơi Chơi\nhttps://choichoi.space`
    : `Chào ${b.name},\n\n` +
    `Chơi Chơi đã nhận được ${money(b.paid_amount || b.total)} cho ${b.qty} chỗ ở buổi No-Phone Gathering - ${title}.\n\n` +
    `Mã đăng ký: ${b.code}\nNgày: ${a.when}\nGiờ: ${a.time}\nĐịa điểm: ${VENUE}\nBản đồ: ${MAP}\n` +
    `Phí tham gia đã bao gồm 01 đồ uống cho mỗi người.\n\n` +
    (a.bring ? `${a.bring}\n\n` : "") +
    `Khi đến, bạn chỉ cần đọc tên hoặc mã đăng ký.\n` +
    `Có gì cần hỏi, bạn cứ trả lời email này nhé.\n\nHẹn gặp bạn!\nChơi Chơi\nhttps://choichoi.space`;
  const body = escHtml(text)
    .replace(/https?:\/\/[^\s<]+/g, (u) => `<a href="${u}" style="color:#d9452f;text-decoration:underline">${u === MAP ? "Xem trên Google Maps" : u}</a>`)
    .split(escHtml(b.code)).join(`<b style="background-color:#f4614a;color:#ffffff;padding:2px 8px;border-radius:6px">${escHtml(b.code)}</b>`)
    .split(`No-Phone Gathering - ${escHtml(title)}`).join(`No-Phone Gathering - <i>${escHtml(title)}</i>`)
    .split(`trò chuyện ${escHtml(title)} `).join(`trò chuyện <i>${escHtml(title)}</i> `)
    .split(`phim ${escHtml(title)} `).join(`phim <i>${escHtml(title)}</i> `)
    .replace(/\n/g, "<br>");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light"></head>
<body style="margin:0;padding:0;background-color:#eef5f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#eef5f6" style="background-color:#eef5f6"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff" style="max-width:520px;background-color:#ffffff;border-radius:18px;border:1px solid #d9e6e8">
<tr><td style="padding:28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#173a45">
<div style="font-size:22px;font-weight:bold;color:#f4614a;margin-bottom:4px">Xác nhận đăng ký thành công</div>
<div style="font-size:14px;color:#5b7780;margin-bottom:18px">${kind} - <i>${escHtml(title)}</i></div>
<div style="color:#173a45">${body}</div>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

async function sendConfirmation(env, b) {
  const s = store(env);
  if (!env.RESEND_API_KEY) { await s.emailResult(b.code, false, "Chưa cài RESEND_API_KEY"); return; }
  const { subject, text, html } = confirmationEmail(b);
  let res;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: env.MAIL_FROM || "Chơi Chơi <dangky@choichoi.space>",
        to: [b.email],
        reply_to: env.MAIL_REPLY_TO || "choichoi.space@gmail.com",
        subject, text, html,
      }),
    });
  } catch (e) { await s.emailResult(b.code, false, "Không kết nối được Resend: " + e.message); return; }
  await s.emailResult(b.code, res.ok, res.ok ? "" : `Resend ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

// POST /api/sepay: SePay calls this for each incoming transfer. Must answer 2xx with {"success": true}.
async function sepay(request, env, ctx) {
  const raw = await request.text();
  if (raw.length > 20000) return json({ success: false }, 413);
  if (!(await sepayAuthorized(request, env, raw))) return json({ success: false, message: "unauthorized" }, 401);
  let t; try { t = JSON.parse(raw); } catch { return json({ success: false, message: "bad json" }, 400); }
  if (t.transferType !== "in") return json({ success: true });
  const found = String(t.code || "").toUpperCase().match(PAY_CODE) || String(t.content || "").toUpperCase().match(PAY_CODE);
  const r = await store(env).payment(String(t.id), found ? found[0] : "", Math.round(Number(t.transferAmount) || 0), clean(t.content, 300));
  // Answer SePay right away; the email goes out in the background.
  if (r.booking) ctx.waitUntil(sendConfirmation(env, r.booking));
  return json({ success: true });
}

// GET /api/booking-status?code=CC123456: the payment screen polls this.
async function bookingStatus(request, env) {
  const code = (new URL(request.url).searchParams.get("code") || "").toUpperCase();
  if (!/^CC\d{6}$/.test(code)) return json({ error: "bad code" }, 400);
  const st = await store(env).status(code);
  return st ? json(st) : json({ error: "not found" }, 404);
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const m = request.method;
    if (m === "GET" && pathname === "/api/seats") {
      return json({ ok: true, taken: await store(env).taken(), pay: payInfo(env), auto: !!(env.SEPAY_SECRET || env.SEPAY_API_KEY), hold: holdMinutes(env), mail: !!env.RESEND_API_KEY });
    }
    if (m === "GET" && pathname === "/api/booking-status") return bookingStatus(request, env);
    if (m === "POST" && pathname === "/api/sepay") return sepay(request, env, ctx);
    if (m === "POST" && pathname === "/api/book") return book(request, env, ctx);
    if ((m === "GET" || m === "POST") && pathname === "/api/bookings") return bookings(request, env);
    if (pathname.startsWith("/api/")) return json({ ok: false, error: "not found" }, 404);
    return env.ASSETS.fetch(request);
  },
};
