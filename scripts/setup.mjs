// Pasang webhook Telegram + menu command.
//   npm run setup        webhook + menu. Jalankan dari laptop saat pertama pasang
//                        atau saat BOT_TOKEN / WEBHOOK_SECRET / WORKER_URL berubah.
//   npm run setup:menu   menu command saja. Dijalankan otomatis oleh GitHub Actions
//                        setiap deploy (deploy.yml), jadi menu selalu ikut kode terbaru.
// Nilai dibaca dari environment variable dulu, lalu dari file .dev.vars kalau ada.

import { readFileSync } from "node:fs";

const MENU_ONLY = process.argv.includes("--menu");

function readDevVars() {
  let text;
  try {
    text = readFileSync(new URL("../.dev.vars", import.meta.url), "utf8");
  } catch {
    return {};
  }
  const vars = {};
  for (const line of text.split("\n")) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trimStart().startsWith("#")) vars[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return vars;
}

const devVars = readDevVars();
const env = (k) => process.env[k] || devVars[k];
const BOT_TOKEN = env("BOT_TOKEN");
const WEBHOOK_SECRET = env("WEBHOOK_SECRET");
const WORKER_URL = env("WORKER_URL");

const required = MENU_ONLY ? { BOT_TOKEN } : { BOT_TOKEN, WEBHOOK_SECRET, WORKER_URL };
for (const [k, v] of Object.entries(required)) {
  if (!v) {
    console.error(`${k} kosong. Isi di .dev.vars (salin dari .dev.vars.example) atau sebagai environment variable.`);
    process.exit(1);
  }
}

// Menu yang muncul saat orang mengetik "/" di grup.
// Dikelompokkan per fitur; deskripsinya diawali emoji kategori supaya mudah dibedakan.
// /hapus_pengingat sengaja tidak ditampilkan: hapus lewat tombol 🗑 di /daftar_pengingat.
// "/hapus_pengingat 12" tetap bisa diketik. Nama lama /rutin, /daftar, dan /hapus juga masih jalan.
const commands = [
  { command: "ingatkan", description: "⏰ Buat pengingat sekali (pilih lewat tombol)" },
  { command: "ingatkan_rutin", description: "⏰ Buat pengingat rutin (pilih lewat tombol)" },
  { command: "daftar_pengingat", description: "⏰ Lihat & hapus pengingat" },
  { command: "terjemahkan", description: "🌐 Balas pesan untuk terjemahkan ke Indonesia" },
  { command: "bantuan", description: "ℹ️ Cara pakai semua fitur" },
];

async function call(method, body) {
  const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!data.ok) throw new Error(`${method}: ${data.description}`);
  return data.result;
}

// Webhook tidak dipasang di mode --menu: drop_pending_updates akan membuang pesan
// yang belum sempat diproses, dan alamat webhook memang tidak berubah tiap deploy.
if (!MENU_ONLY) {
  const webhookUrl = `${WORKER_URL.replace(/\/+$/, "")}/webhook`;
  await call("setWebhook", {
    url: webhookUrl,
    secret_token: WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query", "my_chat_member"],
    drop_pending_updates: true,
  });
  console.log(`✅ Webhook terpasang: ${webhookUrl}`);
}

await call("setMyCommands", { commands });
console.log("✅ Menu command terpasang");

const me = await call("getMe", {});
console.log(`🤖 Bot: @${me.username}`);
