# Security check

Cek keamanan ada di workflow `.github/workflows/checks.yml` (**Cek PR**), bersama typecheck & tes. Jalan di setiap PR, setiap Senin 09:00 WIB, dan bisa manual dari tab **Actions**. Saat push/merge ke `main`, `deploy.yml` memanggil cek yang sama dulu; kalau ada yang gagal, deploy dibatalkan. Lihat juga [auto-deploy.md](auto-deploy.md).

| Job | Yang dicek | Gagal kalau |
|---|---|---|
| Scan secret (gitleaks) | Seluruh riwayat git: token bot Telegram, API token Cloudflare, token GitHub, AWS key, private key, dan ratusan pola lain | Ada nilai yang mirip secret asli di commit mana pun |
| Audit dependency | `npm audit` terhadap `package-lock.json` | Ada celah tingkat high/critical |

Nilai secret disensor (`--redact`) di log Actions. Pengecualian ada di `.gitleaks.toml`; saat ini hanya `.dev.vars.example` (isinya placeholder).

## Kalau scan secret gagal

Menghapus file di commit baru **tidak cukup**: secret masih ada di riwayat git dan sudah dianggap bocor.

1. **Ganti (rotate) secret itu dulu**, baru bersihkan kodenya:
   - Token bot: BotFather → `/revoke`, lalu `npx wrangler secret put BOT_TOKEN` dan `npm run setup`.
   - Token Cloudflare: hapus di <https://dash.cloudflare.com/profile/api-tokens>, buat yang baru, perbarui secret `CLOUDFLARE_API_TOKEN` di GitHub.
   - `WEBHOOK_SECRET`: buat string acak baru, `npx wrangler secret put WEBHOOK_SECRET`, lalu `npm run setup`.
2. Simpan nilainya lewat `wrangler secret put` (untuk bot) atau secret GitHub (untuk workflow), bukan di kode.
3. Kalau ternyata bukan secret (false positive), tambahkan pengecualian di `.gitleaks.toml`.

## Saran tambahan di GitHub

- **Settings → Branches → Add rule** untuk `main`: centang *Require status checks to pass* dan pilih **Typecheck & tes**, **Scan secret (gitleaks)**, dan **Audit dependency (npm audit)**. Dengan begitu PR yang gagal cek tidak bisa di-merge. (Tanpa aturan ini pun, deploy di `main` tetap tertahan kalau cek gagal, tapi kodenya sudah terlanjur masuk `main`.)
- **Settings → Code security**: nyalakan *Secret scanning* dan *Push protection* kalau tersedia untuk repo ini (gratis untuk repo publik). Push protection menolak `git push` yang membawa secret sebelum sempat masuk ke GitHub.
- `.gitignore` mengabaikan `.dev.vars*` (kecuali contoh), `.env*`, `*.pem`, dan `*.key`.
