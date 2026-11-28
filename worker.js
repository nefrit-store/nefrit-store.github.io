// Cloudflare Worker: заказ с сайта -> Telegram + кнопки статусов + номер заказа.
// Secrets: BOT_TOKEN, CHAT_ID, WEBHOOK_SECRET.
// Variable: ALLOWED_ORIGIN (например: https://nefrit-store.github.io)
const KB = {
  inline_keyboard: [
    [{ text: "Оплачен", callback_data: "paid" }],
    [{ text: "Выкуплен у поставщика", callback_data: "bought" }],
    [{ text: "Код ПВЗ отправлен", callback_data: "code" }]
  ]
};
const ST = {
  paid: "✅ Оплачен",
  bought: "📦 Выкуплен у поставщика",
  code: "🔑 Код ПВЗ отправлен"
};

const tg = (env, m, b) =>
  fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${m}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(b)
  });

export default {
  async fetch(req, env) {
    const u = new URL(req.url);

    // Webhook от Telegram (обработка нажатий кнопок статусов)
    if (u.pathname === "/tg") {
      if (
        req.method !== "POST" ||
        req.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET
      ) {
        return new Response("no", { status: 403 });
      }
      const up = await req.json().catch(() => null);
      const q = up && up.callback_query;
      if (q && q.message && String(q.message.chat.id) === String(env.CHAT_ID) && ST[q.data]) {
        const base = (q.message.text || "")
          .split("\n")
          .filter(l => !l.startsWith("Статус:"))
          .join("\n")
          .trimEnd();
        const t = new Date().toLocaleString("ru-RU", {
          timeZone: "Europe/Moscow",
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit"
        });
        await tg(env, "editMessageText", {
          chat_id: q.message.chat.id,
          message_id: q.message.message_id,
          text: `${base}\nСтатус: ${ST[q.data]} (${t})`,
          reply_markup: KB
        });
      }
      if (q) await tg(env, "answerCallbackQuery", { callback_query_id: q.id });
      return new Response("ok");
    }

    // Нормализуем ALLOWED_ORIGIN (убираем случайный слэш в конце, если он есть)
    const allowedOrigin = (env.ALLOWED_ORIGIN || "").replace(/\/+$/, "");
    const cors = {
      "Access-Control-Allow-Origin": allowedOrigin,
      "Access-Control-Allow-Headers": "Content-Type",
      "Access-Control-Allow-Methods": "POST, OPTIONS"
    };

    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    if (req.method !== "POST" || req.headers.get("Origin") !== allowedOrigin) {
      return new Response("no", { status: 403, headers: cors });
    }

    let o;
    try {
      o = await req.json();
    } catch {
      return new Response("bad", { status: 400, headers: cors });
    }

    const s = v => String(v || "").slice(0, 200);
    const items = (Array.isArray(o.items) ? o.items : []).slice(0, 20);
    if (!items.length || !o.name || !o.fam || !o.tg) {
      return new Response("bad", { status: 400, headers: cors });
    }

    const sum = items.reduce((a, i) => a + Number(i.price) * Number(i.q), 0);
    const promo = o.promo === "NEFRIT10";
    const total = promo ? Math.round(sum * 0.9) : sum;
    const orderId = String(Math.floor(1000 + (Date.now() % 9000)));

    const text =
      `Новый заказ #${orderId}\n` +
      `${items.map(i => `• ${s(i.name)} × ${Number(i.q)} = ${Number(i.price) * Number(i.q)} ₽`).join("\n")}\n` +
      `${promo ? "Промокод NEFRIT10 (−10%)\n" : ""}` +
      `Итого: ${total} ₽\n\n` +
      `Получатель: ${s(o.fam)} ${s(o.name)}\n` +
      `Связь: ${s(o.tg)}\n` +
      `Доставка: ${s(o.delivery)}\n` +
      `Город: ${s(o.city)}\n` +
      `Адрес пункта: ${s(o.point)}\n\n` +
      `Статус: 🆕 Новый заказ`;

    const r = await tg(env, "sendMessage", {
      chat_id: env.CHAT_ID,
      text,
      reply_markup: KB
    });

    if (!r.ok) {
      return new Response(JSON.stringify({ ok: false }), {
        status: 502,
        headers: { ...cors, "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify({ ok: true, orderId, total }), {
      status: 200,
      headers: { ...cors, "Content-Type": "application/json" }
    });
  }
};
