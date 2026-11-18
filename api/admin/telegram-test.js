// GET /api/admin/telegram-test?key=<ADMIN_KEY>
// With TELEGRAM_CHAT_ID set: sends a test alert. Without it: lists the chats that have messaged the bot (send it /start first).
import { hasKey, send } from '../_auth.js';
import { notify } from '../../src/core/notify.js';
export default async function handler(req, res) {
  if (!hasKey(req, 'ADMIN_KEY')) return send(res, 401, { error: 'unauthorized' });
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return send(res, 200, { error: 'TELEGRAM_BOT_TOKEN not set' });
  if (!process.env.TELEGRAM_CHAT_ID) {
    const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, { signal: AbortSignal.timeout(10000) });
    const j = await r.json();
    const chats = new Map();
    for (const u of j.result || []) {
      const c = (u.message || u.edited_message || u.channel_post || u.my_chat_member || {}).chat;
      if (c) chats.set(c.id, { id: c.id, type: c.type, name: c.username || c.title || [c.first_name, c.last_name].filter(Boolean).join(' ') });
    }
    return send(res, 200, { ok: j.ok, chats: [...chats.values()], hint: chats.size ? 'set TELEGRAM_CHAT_ID to your id' : 'open t.me/rentparserhkbot and send /start, then reload' });
  }
  send(res, 200, { sent: await notify('✅ HK Home Finder: Telegram alerts are working.') });
}
