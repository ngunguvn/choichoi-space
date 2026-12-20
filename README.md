# choichoi.space

Website for the exhibition "Người Bình Thường" (26.12.2026 – 3.1.2027, Tipsy Art) and its activities, by Chơi Chơi.
Static site served by a Cloudflare Worker (static assets), deployed automatically from `main` by Cloudflare's Git integration (`npx wrangler deploy`, config in `wrangler.jsonc`). Same setup as huhu.vn.

- `public/` is the website. `public/index.html` is generated: do not edit it by hand.
- `src/` builds it from Ngu's Photoshop design (WebNBT-for-Claude.psd, 4080 px wide): `texts.json` and `meta.json` hold the text and layer positions taken from the PSD, `template.html` holds the CSS, the booking popup and the script, `gen.py` puts them together.
  - Rebuild after a change: `python3 src/gen.py public /api`
  - Without `/api` it builds the demo version, which keeps registrations in the visitor's browser only (used for the Claude preview).
- Activities, dates, seats and fees: `ACT` in `src/template.html`. Seats must match `ACTS` in `worker/index.js`.

## Registrations
- `GET /api/seats` and `POST /api/book` (worker/index.js) store registrations in one SQLite-backed Durable Object (`BOOKINGS`, created on deploy by the `v1` migration). One phone number can register once per activity, up to 5 people.
- Manager view: open `https://choichoi.space/admin` (the old `/#quan-ly` link redirects there) and enter the manager password. It lists registrations, seats per activity, cancels or restores a registration, and downloads everything as an Excel file (.xlsx, built in the browser).
- The password is the secret `ADMIN_KEY`, set under the Worker's Settings > Variables and secrets. Without it the manager view refuses everyone.

## Payments (gatherings, 100K per person)
- A paid registration gets a code `CC` + 6 digits and a VietQR transfer (bank account in `vars` in `wrangler.jsonc`). Its seats are held for `HOLD_MINUTES` (60); unpaid holds then free their seats. The film is free and needs no payment.
- SePay sends each incoming transfer to `POST https://choichoi.space/api/sepay` (webhook with API Key auth). The Worker finds the `CC` code in the transfer and marks the registration paid once the amount adds up; the visitor's popup turns to "Đã thanh toán" by itself.
- Secret `SEPAY_API_KEY` (Worker Settings > Variables and secrets) must equal the API Key set in the SePay webhook. Without it the popup still shows the QR, and the manager marks payments by hand ("Đã trả").
- In SePay: Cấu hình Công ty > Cấu hình chung > Cấu trúc mã thanh toán = prefix `CC`, 6 digits, numbers only.

## Confirmation email (Resend)
- When a gathering is paid (SePay, or "Đã trả" in the manager view), the Worker emails the visitor once from `Chơi Chơi <dangky@choichoi.space>` (`MAIL_FROM` overrides; replies go to choichoi.space@gmail.com, `MAIL_REPLY_TO` overrides). Text in `confirmationEmail` in worker/index.js.
- Needs the secret `RESEND_API_KEY` and choichoi.space verified in Resend (DNS records in Cloudflare). The manager view shows "Đã gửi email" or the error, and has "Gửi lại email".
- Email is required for paid gatherings, optional for the film.
