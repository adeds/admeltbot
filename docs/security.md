# Security check

Workflow `.github/workflows/security.yml` berjalan di setiap PR, setiap push ke `main`, setiap Senin 09:00 WIB, dan bisa dijalankan manual dari tab **Actions**.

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

- **Settings → Branches → Add rule** untuk `main`: centang *Require status checks to pass* dan pilih **Scan secret (gitleaks)** serta **Typecheck & tes**. Dengan begitu PR yang membawa secret tidak bisa di-merge, jadi tidak sampai ke deploy.
- **Settings → Code security**: nyalakan *Secret scanning* dan *Push protection* kalau tersedia untuk repo ini (gratis untuk repo publik). Push protection menolak `git push` yang membawa secret sebelum sempat masuk ke GitHub.
- `.gitignore` mengabaikan `.dev.vars*` (kecuali contoh), `.env*`, `*.pem`, dan `*.key`.
