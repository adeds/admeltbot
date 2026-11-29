# Auto deploy ke Cloudflare

Ada dua alur GitHub Actions:

| Kapan | Workflow | Yang jalan |
|---|---|---|
| Buka/update PR | `checks.yml` (**Cek PR**) | typecheck & tes, scan secret, audit dependency. Tidak deploy. |
| Push/merge ke `main` | `deploy.yml` (**Deploy ke Cloudflare**) | cek yang sama (memanggil `checks.yml`), lalu kalau semua lulus, `wrangler deploy` ke worker `bot-keluarga` |

Kalau satu cek gagal (tes, secret bocor, atau dependency rawan), deploy tidak jalan dan versi yang live tetap yang lama.
Bisa juga dijalankan manual: tab **Actions** → **Deploy ke Cloudflare** → **Run workflow**.

## Yang perlu diatur sekali (di GitHub)

### 1. Buat API token Cloudflare

1. Buka <https://dash.cloudflare.com/profile/api-tokens> → **Create Token**.
2. Beri nama (misalnya `github deploy`). Di bagian **Policies**, pilih **Edit Cloudflare Workers**. (Di tampilan lama Cloudflare, ini disebut template **Edit Cloudflare Workers** → **Use template**.)
3. Muncul tiga policy. Atur lewat ikon pensil masing-masing:
   - **Account policy**: di kotak paling atas (**Include | Select...**) pilih akun Cloudflare yang dipakai bot. Daftar izin di bawahnya biarkan seperti bawaan.
   - **Zone policy** (Workers Routes Write): boleh dihapus. Bot ini memakai alamat `workers.dev`, bukan route di domain sendiri.
   - **User policy**: biarkan, wrangler butuh untuk cek identitas.
4. **Token expiration**: misalnya 1 year. Catat tanggalnya; setelah kedaluwarsa, deploy otomatis gagal sampai token diganti.
5. **Continue to summary** → buat token, lalu salin. Token hanya ditampilkan sekali.

Kalau deploy pertama menolak karena izin (misalnya untuk D1 atau Workers AI), tambahkan izin yang disebut di pesan error-nya.

### 2. Cari Account ID

Di dashboard Cloudflare, buka **Workers & Pages**; Account ID ada di panel kanan. Atau jalankan `npx wrangler whoami`.

### 3. Simpan sebagai environment secret

Job deploy memakai environment `production`. Simpan secret di sana (bukan repository secret), supaya hanya job deploy dari `main` yang bisa membacanya:

1. Repo di GitHub → **Settings** → **Environments** → **New environment**, nama persis `production`.
2. **Deployment branches and tags** → **Selected branches and tags** → tambahkan `main`.
3. **Environment secrets** → **Add environment secret**:

| Nama | Isi |
|---|---|
| `CLOUDFLARE_API_TOKEN` | token dari langkah 1 |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID dari langkah 2 |
| `BOT_TOKEN` | token bot dari BotFather (sama dengan yang di Cloudflare). Dipakai untuk memperbarui menu `/` Telegram setiap deploy. Kalau tidak diisi, langkah menu dilewati dengan peringatan dan deploy tetap jalan. |

Repository secrets (Settings → Secrets and variables → Actions) juga bisa dipakai, tapi bisa dibaca semua workflow. Kalau mau, di environment `production` bisa ditambah aturan lain, misalnya wajib persetujuan sebelum deploy.

## Yang sengaja tidak ikut otomatis

- **Secret bot di Cloudflare** (`BOT_TOKEN`, `WEBHOOK_SECRET`, `ALLOWED_CHAT_IDS`) tetap disimpan lewat `npx wrangler secret put`. Deploy tidak menyentuhnya. `BOT_TOKEN` di GitHub hanya salinan untuk memperbarui menu.
- **Webhook Telegram** (`npm run setup` versi lengkap) tidak dijalankan tiap deploy. `setWebhook` memakai `drop_pending_updates` yang membuang pesan yang belum diproses, dan alamat webhook tidak berubah tiap deploy. Jalankan manual dari laptop hanya saat pertama pasang atau saat `WEBHOOK_SECRET`/`WORKER_URL` berubah.
- **`schema.sql`** (struktur tabel D1) tidak dijalankan otomatis. Kalau menambah/mengubah tabel, jalankan `npm run db:init` dulu (skema memakai `IF NOT EXISTS`, aman diulang) sebelum merge kode yang membutuhkannya.

## Yang ikut otomatis setelah deploy

- **Menu `/` Telegram** (`npm run setup:menu`, hanya `setMyCommands`). Jadi kalau daftar command di `scripts/setup.mjs` berubah, cukup merge; menu ikut berganti. Kalau menu lama masih muncul di aplikasi Telegram, tutup lalu buka lagi chat-nya.
