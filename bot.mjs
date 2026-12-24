// Bot Telegram báo giftcode Delta Force mới. Cần Node 20.12+.
//   node bot.mjs         chạy liên tục trên máy (token trong .env)
//   node bot.mjs --once  trả lời lệnh đang chờ, quét một lượt rồi thoát (GitHub Actions)
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { SOURCES, fetchSource } from './sources.mjs';

const DIR = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(DIR, '.env')); } catch { /* dùng biến môi trường có sẵn */ }

// Mặc định Node chỉ chờ 250ms cho mỗi địa chỉ IP, dễ báo "fetch failed" khi mạng chậm
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);

const ONCE = process.argv.includes('--once');
const TOKEN = (process.env.BOT_TOKEN || '').trim();
const MINUTES = Math.max(5, Number(process.env.CHECK_MINUTES) || 15);
const API = process.env.TELEGRAM_API || 'https://api.telegram.org';
const STATE_FILE = process.env.STATE_FILE || path.join(DIR, ONCE ? 'state.enc' : 'state.json');
const REDEEM = 'https://redeem.df.garena.sg/vi/cdkgarena.html';
if (!/^\d+:[\w-]{20,}$/.test(TOKEN)) {
  console.error('Chưa có BOT_TOKEN hợp lệ. Dán token lấy từ @BotFather vào file .env (hoặc vào Secrets của repo nếu chạy trên GitHub).');
  process.exit(1);
}

const log = (...a) => console.log(new Date().toLocaleString('vi-VN'), ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const nameOf = (id) => SOURCES.find((s) => s.id === id)?.name || id;

// ---------- Trạng thái ----------
// done: chat -> thời điểm bấm /done, code thấy từ lúc đó trở về trước coi như đã nhập
// codes: mọi code từng thấy; baselined: trang đã đọc lần đầu; outbox: tin chờ gửi (không mất khi rớt mạng)
let state = { offset: 0, subscribers: [], codes: {}, baselined: [], outbox: [], done: {}, health: {}, lastScan: null, downAlerted: false };

// Trên GitHub file trạng thái nằm trong repo, nên mã hóa bằng khóa suy ra từ token để không lộ chat ID
const KEY = crypto.createHash('sha256').update('state:' + TOKEN).digest();
function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function decrypt(b64) {
  const b = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12), { authTagLength: 16 });
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

if (fs.existsSync(STATE_FILE)) {
  const raw = fs.readFileSync(STATE_FILE, 'utf8');
  try { state = { ...state, ...JSON.parse(ONCE ? decrypt(raw) : raw) }; } catch (e) {
    if (!ONCE) throw e;
    log('Không giải mã được state.enc (token đã đổi?). Bắt đầu lại từ đầu, mọi người cần gõ /start lại.');
  }
}
function write() {
  fs.writeFileSync(STATE_FILE + '.tmp', ONCE ? encrypt(JSON.stringify(state)) : JSON.stringify(state, null, 1));
  fs.renameSync(STATE_FILE + '.tmp', STATE_FILE);
}
const save = () => { if (!ONCE) write(); }; // chế độ một lượt chỉ ghi một lần ở cuối

// ---------- Telegram ----------
async function tg(method, body, timeout = 30_000) {
  const res = await fetch(`${API}/bot${TOKEN}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(timeout),
  });
  const data = await res.json();
  if (!data.ok) throw Object.assign(new Error(`${method}: ${data.error_code} ${data.description}`), { code: data.error_code, retry: data.parameters?.retry_after });
  return data.result;
}

function queue(chat, lines) {
  let buf = '';
  const push = () => { if (buf) state.outbox.push({ chat, text: buf }); buf = ''; };
  for (const l of lines) { if (buf.length + l.length > 3800) push(); buf += (buf ? '\n' : '') + l; }
  push();
}
const broadcast = (lines) => state.subscribers.forEach((c) => queue(c, lines));

let flushing = false;
async function flush() {
  if (flushing) return;
  flushing = true;
  try {
    while (state.outbox.length) {
      const m = state.outbox[0];
      try {
        await tg('sendMessage', { chat_id: m.chat, text: m.text, parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
      } catch (e) {
        if (e.code === 403) { // người dùng đã chặn bot
          state.subscribers = state.subscribers.filter((c) => c !== m.chat);
          state.outbox = state.outbox.filter((x) => x.chat !== m.chat);
          save(); continue;
        }
        if (e.code !== 400) { log('Chưa gửi được, sẽ thử lại:', e.message); if (e.retry) await sleep(e.retry * 1000); break; }
        log('Bỏ tin lỗi:', e.message);
      }
      state.outbox.shift(); save();
      await sleep(60);
    }
  } finally { flushing = false; }
}

// ---------- Quét code ----------
let scanning = null;
const scan = () => (scanning ??= doScan().finally(() => { scanning = null; }));

async function doScan() {
  const results = await Promise.all(SOURCES.map(async (src) => {
    try { return { src, ...(await fetchSource(src)) }; } catch (e) { return { src, error: e.message }; }
  }));
  const now = new Date().toISOString();
  const ok = results.filter((r) => !r.error);
  const fresh = new Map();

  // Code đã nằm trong mục "hết hạn" ở trang nào đó thì không phải code mới
  for (const r of ok) for (const key of r.expired) {
    const c = (state.codes[key] ??= { code: key, reward: '', first: now, sources: [], expiredAt: [] });
    if (!c.expiredAt.includes(r.src.id)) c.expiredAt.push(r.src.id);
    c.sources = c.sources.filter((x) => x !== r.src.id);
  }
  for (const r of ok) {
    const firstRead = !state.baselined.includes(r.src.id); // lần đầu đọc trang: chỉ ghi nhớ, không báo
    const listed = new Set(r.active.map((c) => c.code.toUpperCase()));
    for (const { code, reward } of r.active) {
      const key = code.toUpperCase();
      if (!state.codes[key]) {
        state.codes[key] = { code, reward, first: now, sources: [], expiredAt: [] };
        if (!firstRead) fresh.set(key, state.codes[key]);
      }
      const c = state.codes[key];
      if (c.code === key) c.code = code; // ưu tiên bản có đúng chữ hoa/thường
      if (!c.reward) c.reward = reward;
      if (!c.sources.includes(r.src.id)) c.sources.push(r.src.id);
      c.expiredAt = c.expiredAt.filter((x) => x !== r.src.id);
    }
    for (const [key, c] of Object.entries(state.codes)) if (!listed.has(key)) c.sources = c.sources.filter((x) => x !== r.src.id);
    if (firstRead) state.baselined.push(r.src.id);
  }
  for (const r of results) state.health[r.src.id] = r.error ? { error: r.error } : { count: r.active.length };
  state.lastScan = now;

  if (fresh.size) broadcast([`🎁 <b>Có ${fresh.size} giftcode Delta Force mới!</b>`, '', ...[...fresh.values()].map(line), '',
    ...(fresh.size > 1 ? ['📎 <b>Chép tất cả:</b>', joined([...fresh.values()]), ''] : []), footer]);
  if (!ok.length && !state.downAlerted) {
    state.downAlerted = true;
    broadcast(['⚠️ Bot không đọc được trang nào cả. Gõ /status để xem lỗi.']);
  } else if (ok.length) state.downAlerted = false;
  save();
  log(`Quét xong: ${ok.length}/${SOURCES.length} trang, ${fresh.size} code mới`, ...results.filter((r) => r.error).map((r) => `| ${r.src.name}: ${r.error}`));
  await flush();
  return { fresh: fresh.size, ok: ok.length };
}

const footer = `👉 <a href="${REDEEM}">Trang đổi code Garena</a>`;
// Một dòng gồm nhiều code cách nhau bởi dấu cách, chạm một lần là chép hết
const joined = (list) => `<code>${esc(list.map((c) => c.code).join(' '))}</code>`;
function line(c) {
  const intl = c.sources.length && c.sources.every((id) => SOURCES.find((s) => s.id === id)?.region !== 'VN');
  return `<code>${esc(c.code)}</code>${c.reward ? ' – ' + esc(c.reward) : ''}\n   <i>${c.sources.map(nameOf).map(esc).join(', ')}</i>`
    + (intl ? '\n   ⚠️ Chỉ thấy ở trang quốc tế, có thể không dùng được ở server Garena' : '')
    + (c.expiredAt.length ? `\n   ⚠️ ${c.expiredAt.map(nameOf).map(esc).join(', ')} ghi đã hết hạn` : '');
}

// ---------- Lệnh ----------
const WHEN = ONCE ? 'Khoảng 20 phút một lần' : `Mỗi ${MINUTES} phút`;
const HELP = ['/codes – các code bạn chưa nhập', '/done – đánh dấu đã nhập hết, không nhắc lại', '/all – mọi code đang được đăng', '/check – quét ngay', '/status – tình trạng các trang', '/stop – tắt thông báo'];
let lastManual = 0;

async function onMessage(msg) {
  const chat = msg.chat.id;
  const cmd = (msg.text || '').trim().split(/[\s@]/)[0].toLowerCase();
  if (cmd === '/start') {
    if (!state.subscribers.includes(chat)) state.subscribers.push(chat);
    queue(chat, [`✅ Đã bật thông báo. ${WHEN} mình quét ${SOURCES.length} trang, có giftcode mới là báo.`,
      ...(ONCE ? ['Các lệnh cũng chỉ được trả lời ở lần quét kế tiếp.'] : []), '', ...HELP]);
  } else if (cmd === '/stop') {
    state.subscribers = state.subscribers.filter((c) => c !== chat);
    queue(chat, ['🔕 Đã tắt thông báo. Gõ /start để bật lại.']);
  } else if (cmd === '/done') {
    state.done[chat] = new Date().toISOString();
    queue(chat, ['✅ Đã đánh dấu nhập hết. Từ giờ /codes chỉ hiện code mới hơn. Gõ /all nếu muốn xem lại tất cả.']);
  } else if (cmd === '/codes' || cmd === '/all') {
    const since = cmd === '/codes' ? state.done[chat] || '' : '';
    const all = Object.values(state.codes).filter((c) => c.sources.length && c.first > since)
      .sort((a, b) => a.expiredAt.length - b.expiredAt.length || b.first.localeCompare(a.first) || b.sources.length - a.sources.length);
    const list = all.slice(0, 30);
    const usable = all.filter((c) => !c.expiredAt.length).slice(0, 120); // giữ dòng gộp dưới giới hạn 4096 ký tự của Telegram
    queue(chat, list.length ? [`📋 <b>${list.length} code đang được đăng</b> (chưa chắc còn hạn, chạm để chép)`, '', ...list.map(line), '',
      ...(usable.length ? [`📎 <b>Chép tất cả ${usable.length} code chưa bị ghi hết hạn:</b>`, joined(usable), ''] : []), footer] : [since ? '👍 Chưa có code nào mới từ lần bạn đánh dấu đã nhập hết. Gõ /all để xem lại code cũ.' : 'Chưa có dữ liệu, thử lại sau ít phút.']);
  } else if (cmd === '/check') {
    if (Date.now() - lastManual < 60_000) queue(chat, ['⏳ Vừa quét xong, đợi 1 phút rồi thử lại.']);
    else {
      lastManual = Date.now();
      scan().then((r) => { queue(chat, checkReply(r)); save(); return flush(); })
        .catch((e) => log('Lỗi /check:', e.message));
    }
  } else if (cmd === '/status') {
    queue(chat, [`🕒 Lần quét cuối: ${state.lastScan ? new Date(state.lastScan).toLocaleString('vi-VN') : 'chưa có'}`,
      ...SOURCES.map((s) => { const h = state.health[s.id]; return !h ? `⏳ ${s.name}` : h.error ? `❌ ${s.name}: ${esc(h.error)}` : `✅ ${s.name}: ${h.count} code`; })]);
  } else if (msg.chat.type === 'private') queue(chat, ['Các lệnh:', '/start – bật thông báo', ...HELP]);
}

const checkReply = (r) => [`🔎 Đã quét ${r.ok}/${SOURCES.length} trang: ${r.fresh ? r.fresh + ' code mới' : 'chưa có code mới'}.`];

async function runOnce() {
  const durable = () => JSON.stringify({ ...state, lastScan: 0, health: 0 });
  const before = durable();
  const lastSaved = state.lastScan;
  let messages = [];
  try {
    // Không xác nhận với Telegram ngay: offset chỉ có hiệu lực ở lượt sau, khi trạng thái đã lưu xong
    let updates;
    for (let attempt = 1; !updates; attempt++) {
      try { updates = await tg('getUpdates', { offset: state.offset, timeout: 0, allowed_updates: ['message'] }); } catch (e) {
        if (attempt === 5 || e.code === 401 || e.code === 404) throw e;
        log(`Telegram lỗi, thử lại lần ${attempt}:`, e.message, e.cause?.code || '');
        await sleep(attempt * 2000);
      }
    }
    for (const u of updates) { state.offset = u.update_id + 1; if (u.message) messages.push(u.message); }
  } catch (e) {
    if (e.code === 401 || e.code === 404) { console.error('Telegram từ chối token. Kiểm tra lại secret BOT_TOKEN.'); process.exit(1); }
    log('Không lấy được lệnh:', e.message);
  }
  const isSub = (m) => /^\/(start|stop|done)\b/i.test(m.text || '');
  for (const m of messages.filter(isSub)) await onMessage(m); // xử lý trước khi quét, để code mới của lượt này vẫn được báo và không bị tính là đã nhập
  const result = await scan();
  for (const m of messages.filter((m) => !isSub(m))) {
    if (/^\/check\b/i.test(m.text || '')) queue(m.chat.id, checkReply(result)); else await onMessage(m);
  }
  await flush();
  for (let i = 1; state.outbox.length && i <= 4; i++) { await sleep(i * 2000); await flush(); }
  // Chỉ ghi khi có gì đáng lưu, hoặc 7 ngày một lần để GitHub không tắt lịch vì repo im lặng 60 ngày
  if (durable() !== before || !lastSaved || Date.now() - Date.parse(lastSaved) > 7 * 86_400_000) write();
}

async function pollForever() {
  for (;;) {
    try {
      const updates = await tg('getUpdates', { offset: state.offset, timeout: 50, allowed_updates: ['message'] }, 65_000);
      for (const u of updates) {
        state.offset = u.update_id + 1;
        if (u.message) await onMessage(u.message);
      }
      if (updates.length) save();
      await flush();
    } catch (e) {
      if (e.code === 401 || e.code === 404) { console.error('Telegram từ chối token. Kiểm tra lại BOT_TOKEN trong .env.'); process.exit(1); }
      log(e.code === 409 ? 'Có một bản bot khác đang chạy cùng token, hãy tắt bớt.' : 'Lỗi kết nối Telegram: ' + e.message);
      await sleep(10_000);
    }
  }
}

async function scanForever() {
  for (;;) {
    try { await scan(); } catch (e) { log('Lỗi khi quét:', e.message); }
    await sleep(MINUTES * 60_000);
  }
}

if (ONCE) await runOnce();
else {
  log(`Bot đang chạy, quét mỗi ${MINUTES} phút. Mở bot trên Telegram và gõ /start.`);
  pollForever();
  scanForever();
}
