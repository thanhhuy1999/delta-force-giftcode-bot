// Xem thử bot đọc được gì từ từng trang, không cần Telegram: node check.mjs
import { SOURCES, fetchSource } from './sources.mjs';
await Promise.all(SOURCES.map(async (s) => {
  try {
    const r = await fetchSource(s);
    console.log(`\n${s.name}: ${r.active.length} code, ${r.expired.length} hết hạn\n` + r.active.map((c) => `  ${c.code}  →  ${c.reward}`).join('\n')
      + (r.expired.length ? `\n  [hết hạn] ${r.expired.join(' ')}` : ''));
  } catch (e) { console.log(`\n${s.name}: LỖI ${e.message}`); }
}));
