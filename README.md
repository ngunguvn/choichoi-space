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
- Manager view: open `https://choichoi.space/#quan-ly` and enter the manager password. It lists registrations, seats per activity, cancels or restores a registration, and copies everything as CSV.
- The password is the secret `ADMIN_KEY`, set under the Worker's Settings > Variables and secrets. Without it the manager view refuses everyone.
