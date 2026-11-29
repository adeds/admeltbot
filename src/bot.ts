import { Bot, GrammyError, type Context } from "grammy";
import { loadConfig, type Config, type Env } from "./env";
import { registerFlow, startFlow } from "./flow";
import { escapeHtml, splitMessage } from "./format";
import { listKeyboard } from "./keyboards";
import {
  countActive,
  deactivate,
  getActive,
  insertReminder,
  listActive,
  listText,
  MAX_ACTIVE_PER_CHAT,
  savedOnceText,
  savedRutinText,
  type ReminderRow,
} from "./reminders";
import { parseIngatkan, parseRutin } from "./time";
import { messageText, translateToIndonesian } from "./translate";

const HELP = `<b>Halo! Aku bot keluarga.</b> Ini yang bisa aku bantu:

⏰ <b>Pengingat</b>
/ingatkan buat pengingat sekali
/ingatkan_rutin buat pengingat rutin (harian, mingguan, bulanan)
/daftar_pengingat lihat &amp; hapus pengingat

Ketik /ingatkan atau /ingatkan_rutin saja untuk memilih tanggal dan jam lewat tombol. Atau ketik langsung:
/ingatkan 20-12-2026 08:00 jemput Nenek
/ingatkan besok 07:30 bawa kue
/ingatkan_rutin harian 07:00 minum obat
/ingatkan_rutin jumat 19:00 pengajian
/ingatkan_rutin tgl25 09:00 bayar listrik
Jam pakai format 24 jam, zona waktu grup.

🌐 <b>Terjemahan</b>
/terjemahkan balas (reply) sebuah pesan dengan ini, nanti diterjemahkan ke Bahasa Indonesia. Bisa juga langsung: /terjemahkan see you tomorrow

⚙️ <b>Lainnya</b>
/bantuan tampilkan pesan ini
/id lihat ID chat (untuk setup)`;

const TRANSLATE_HINT =
  "Balas (reply) pesan yang mau diterjemahkan dengan /terjemahkan.\nAtau ketik langsung: /terjemahkan <teks>";

const LIMIT_REACHED = `Pengingat aktif sudah ${MAX_ACTIVE_PER_CHAT}. Hapus yang tidak perlu dulu (/daftar_pengingat).`;

async function isAdmin(ctx: Context, userId: number): Promise<boolean> {
  const member = await ctx.getChatMember(userId).catch(() => undefined);
  return member?.status === "creator" || member?.status === "administrator";
}

/** Boleh hapus: di chat pribadi selalu; di grup hanya pembuat pengingat atau admin grup. */
async function canDelete(ctx: Context, row: ReminderRow): Promise<boolean> {
  if (ctx.chat?.type === "private") return true;
  if (!ctx.from) return false;
  return row.created_by === ctx.from.id || isAdmin(ctx, ctx.from.id);
}

/** Kirim isi /daftar_pengingat dengan tombol hapus (tombol ditempel di pesan terakhir). */
async function sendList(ctx: Context, env: Env, cfg: Config) {
  const rows = await listActive(env.DB, ctx.chat!.id);
  if (rows.length === 0) return ctx.reply("Belum ada pengingat aktif.\nKetik /ingatkan atau /ingatkan_rutin untuk membuat.");
  const parts = splitMessage(listText(rows, cfg));
  for (const [i, part] of parts.entries()) {
    await ctx.reply(part, { parse_mode: "HTML", reply_markup: i === parts.length - 1 ? listKeyboard(rows) : undefined });
  }
}

export function createBot(env: Env): Bot {
  const cfg = loadConfig(env);
  const bot = new Bot(env.BOT_TOKEN);
  const isAllowed = (ctx: Context) => ctx.chat !== undefined && cfg.allowedChats.has(String(ctx.chat.id));

  // ---------- jalan di semua chat (untuk setup) ----------

  bot.command("id", (ctx) =>
    ctx.reply(`ID chat ini: <code>${ctx.chat.id}</code>\nID kamu: <code>${ctx.from?.id ?? "-"}</code>`, { parse_mode: "HTML" }),
  );

  // Bot baru dimasukkan ke grup yang belum diizinkan: beri tahu ID grupnya.
  bot.on("my_chat_member", async (ctx) => {
    const status = ctx.myChatMember.new_chat_member.status;
    if ((status === "member" || status === "administrator") && !isAllowed(ctx)) {
      await ctx
        .reply(
          `Halo! Bot ini belum diaktifkan untuk chat ini.\nID chat: <code>${ctx.chat.id}</code>\n` +
            "Pemilik bot perlu menambahkan ID ini ke ALLOWED_CHAT_IDS.",
          { parse_mode: "HTML" },
        )
        .catch(() => {});
    }
  });

  bot.filter((ctx) => !isAllowed(ctx)).command(["start", "bantuan", "help"], (ctx) =>
    ctx.reply(`Bot ini belum diaktifkan untuk chat ini.\nID chat: <code>${ctx.chat.id}</code>`, { parse_mode: "HTML" }),
  );

  // ---------- hanya chat yang diizinkan ----------

  const allowed = bot.filter(isAllowed);

  allowed.command(["start", "bantuan", "help"], (ctx) => ctx.reply(HELP, { parse_mode: "HTML" }));

  allowed.command("ingatkan", async (ctx) => {
    if (!ctx.match.trim()) return startFlow(ctx, env, cfg, "once"); // tanpa isi -> pakai tombol
    if ((await countActive(env.DB, ctx.chat.id)) >= MAX_ACTIVE_PER_CHAT) return ctx.reply(LIMIT_REACHED);

    const parsed = parseIngatkan(ctx.match, Date.now(), cfg.tzOffset);
    if (!parsed.ok) return ctx.reply(`${parsed.error}\n\nAtau ketik /ingatkan saja untuk memilih lewat tombol.`);

    const { at, message } = parsed.value;
    const id = await insertReminder(env.DB, {
      chatId: ctx.chat.id,
      userId: ctx.from?.id,
      userName: ctx.from?.first_name,
      userUsername: ctx.from?.username,
      message,
      nextRunMs: at,
      repeat: { kind: "once" },
    });
    await ctx.reply(savedOnceText(id, at, message, cfg), { parse_mode: "HTML" });
  });

  // Nama lama /rutin tetap diterima.
  allowed.command(["ingatkan_rutin", "rutin"], async (ctx) => {
    if (!ctx.match.trim()) return startFlow(ctx, env, cfg, "rutin"); // tanpa isi -> pakai tombol
    if ((await countActive(env.DB, ctx.chat.id)) >= MAX_ACTIVE_PER_CHAT) return ctx.reply(LIMIT_REACHED);

    const parsed = parseRutin(ctx.match, Date.now(), cfg.tzOffset);
    if (!parsed.ok) return ctx.reply(`${parsed.error}\n\nAtau ketik /ingatkan_rutin saja untuk memilih lewat tombol.`);

    const { repeat, time, message, next } = parsed.value;
    const id = await insertReminder(env.DB, {
      chatId: ctx.chat.id,
      userId: ctx.from?.id,
      userName: ctx.from?.first_name,
      userUsername: ctx.from?.username,
      message,
      nextRunMs: next,
      repeat,
      time,
    });
    await ctx.reply(savedRutinText(id, repeat, time, next, message, cfg), { parse_mode: "HTML" });
  });

  // Balas pesan dengan /terjemahkan -> terjemahan ke Bahasa Indonesia, di topik tempat command diketik.
  allowed.command("terjemahkan", async (ctx) => {
    const msg = ctx.msg;
    // Isi pesan yang dibalas (teks atau caption); kalau tidak me-reply, pakai teks setelah command.
    const text = messageText(msg.reply_to_message) || ctx.match.trim();
    if (!text) return ctx.reply(TRANSLATE_HINT, { message_thread_id: msg.message_thread_id });

    // Jawab di topik tempat command diketik: tempel ke pesan /terjemahkan itu sendiri, bukan ke pesan yang
    // dibalas. Telegram menaruh balasan di topik pesan yang ditempeli, jadi kalau pesan asli ada di topik
    // lain, jawabannya ikut pindah ke sana.
    const target = msg.message_id;
    const originThread = msg.reply_to_message?.message_thread_id;
    if (originThread !== msg.message_thread_id) {
      console.log(`/terjemahkan: topik command=${msg.message_thread_id}, topik pesan dibalas=${originThread}`);
    }
    const reply = (body: string, html = false) =>
      ctx.reply(body, {
        message_thread_id: msg.message_thread_id,
        reply_parameters: { message_id: target, allow_sending_without_reply: true },
        ...(html ? { parse_mode: "HTML" as const } : {}),
      });

    await ctx.replyWithChatAction("typing", { message_thread_id: msg.message_thread_id }).catch(() => {});
    let result;
    try {
      result = await translateToIndonesian(env.AI, text);
    } catch (err) {
      console.error("Terjemahan gagal:", err);
      return reply("Maaf, penerjemah sedang bermasalah. Coba lagi sebentar lagi ya.");
    }
    if (result.kind === "already-indonesian") return reply("Pesan ini sudah berbahasa Indonesia 🙂");

    const parts = splitMessage(`🌐 <b>Terjemahan:</b>\n${escapeHtml(result.text)}`);
    for (const part of parts) await reply(part, true);
  });

  // Nama lama /daftar dan /hapus tetap diterima supaya kebiasaan lama tidak rusak, tapi tidak muncul di menu.
  allowed.command(["daftar_pengingat", "daftar"], (ctx) => sendList(ctx, env, cfg));

  // Tidak ada di menu (hapus lewat tombol 🗑 di /daftar_pengingat), tapi tetap jalan kalau diketik.
  allowed.command(["hapus_pengingat", "hapus"], async (ctx) => {
    const id = Number(ctx.match.trim().replace(/^#/, ""));
    if (!Number.isInteger(id) || id <= 0) return sendList(ctx, env, cfg); // tanpa nomor -> tampilkan daftar bertombol

    const row = await getActive(env.DB, ctx.chat.id, id);
    if (!row) return ctx.reply(`Pengingat #${id} tidak ditemukan.`);
    if (!(await canDelete(ctx, row))) return ctx.reply("Hanya pembuat pengingat atau admin grup yang bisa menghapusnya.");

    await deactivate(env.DB, id);
    await ctx.reply(`🗑 Pengingat #${id} dihapus.`);
  });

  // Tombol 🗑 di /daftar_pengingat.
  allowed.callbackQuery(/^del:(\d+)$/, async (ctx) => {
    const id = Number(ctx.match[1]);
    const chatId = ctx.chat!.id;
    const row = await getActive(env.DB, chatId, id);
    if (row && !(await canDelete(ctx, row))) {
      return ctx.answerCallbackQuery({ text: "Hanya pembuat pengingat atau admin grup yang bisa menghapusnya.", show_alert: true });
    }
    if (row) await deactivate(env.DB, id);
    await ctx.answerCallbackQuery({ text: row ? `🗑 Pengingat #${id} dihapus` : `Pengingat #${id} sudah tidak ada` });

    // Perbarui daftar di pesan yang sama.
    const rows = await listActive(env.DB, chatId);
    const parts = rows.length ? splitMessage(listText(rows, cfg)) : [];
    const edit =
      parts.length === 0
        ? ctx.editMessageText("Belum ada pengingat aktif.\nKetik /ingatkan atau /ingatkan_rutin untuk membuat.")
        : parts.length === 1
          ? ctx.editMessageText(parts[0], { parse_mode: "HTML", reply_markup: listKeyboard(rows) })
          : ctx.editMessageReplyMarkup({ reply_markup: listKeyboard(rows) });
    await edit.catch((err) => {
      if (!(err instanceof GrammyError && /not modified/i.test(err.description))) throw err;
    });
  });

  // Alur tombol /ingatkan & /ingatkan_rutin (callback + balasan teks).
  registerFlow(allowed, env, cfg);

  // Tombol dari chat yang tidak diizinkan / tombol lain: hentikan loading di HP.
  bot.on("callback_query", (ctx) => ctx.answerCallbackQuery().catch(() => {}));

  bot.catch((err) => console.error("Error bot:", err.error));
  return bot;
}
