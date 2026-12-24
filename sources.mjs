// Danh sách trang theo dõi + bộ lọc giftcode. Thêm trang mới: thêm 1 dòng vào SOURCES.
export const SOURCES = [
  { id: 'tgdd', name: 'Thế Giới Di Động', region: 'VN', url: 'https://www.thegioididong.com/game-app/code-delta-force-garena-moi-nhat-1585264' },
  { id: '24hstore', name: '24hStore', region: 'VN', url: 'https://24hstore.vn/huong-dan-ky-thuat/code-delta-force-n10087' },
  { id: 'viettel', name: 'Viettel Store', region: 'VN', url: 'https://viettelstore.vn/tin-tuc/code-delta-force-moi-nhat' },
  { id: 'cellphones', name: 'CellphoneS', region: 'VN', url: 'https://cellphones.com.vn/sforum/code-delta-force-garena' },
  { id: 'fpt', name: 'FPT Shop', region: 'VN', url: 'https://fptshop.com.vn/tin-tuc/giai-tri/code-delta-force-184570' },
  { id: 'phongvu', name: 'Phong Vũ', region: 'VN', url: 'https://phongvu.vn/cong-nghe/code-delta-force-pc/' },
  { id: 'gearvn', name: 'GearVN', region: 'VN', url: 'https://gearvn.com/blogs/game-hay/tong-hop-code-game-delta-force' },
  { id: 'dtv', name: 'Điện Thoại Vui', region: 'VN', url: 'https://dienthoaivui.com.vn/tin-tuc/code-delta-force' },
  { id: 'hoangha', name: 'Hoàng Hà Mobile', region: 'VN', url: 'https://hoanghamobile.com/tin-tuc/code-delta-force/' },
  { id: 'lapak', name: 'Lapakgaming', region: 'Quốc tế', url: 'https://www.lapakgaming.com/blog/en-my/fps-delta-force-garena-redeem-codes/' },
  { id: 'pcgamesn', name: 'PCGamesN', region: 'Quốc tế', url: 'https://www.pcgamesn.com/delta-force/codes' },
  { id: 'allthings', name: 'AllThings.How', region: 'Quốc tế', url: 'https://allthings.how/delta-force-codes/' },
];

const EXPIRED = /hết hạn|hết hiệu lực|expired/i;
const ACTIVE = /còn hạn|còn hiệu lực|mới nhất|mới cập nhật|sao chép|copy code|\(new!?\)|\bactive\b/i;
const STATUS_ONLY = /^(còn hạn|còn hiệu lực|hết hạn|đã hết hạn|mới nhất|mới cập nhật|mới|sao chép|copy( code)?|active|expired|new!?)$/i;

const ACCENT = { acute: '\u0301', grave: '\u0300', circ: '\u0302', tilde: '\u0303', uml: '\u0308' };
const decode = (s) => s
  .replace(/&([a-z])(acute|grave|circ|tilde|uml);/gi, (m, c, a) => (c + ACCENT[a]).normalize('NFC'))
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(x?)([0-9a-f]+);/gi, (m, x, n) => { try { return String.fromCodePoint(parseInt(n, x ? 16 : 10)); } catch { return m; } });

// HTML -> danh sách mẩu chữ (mỗi ô bảng / đoạn / dòng là một mẩu)
export function toSegments(html) {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<h[1-6]\b[^>]*>/gi, '\n\u0001')
    .replace(/<\/?(p|li|tr|td|th|h[1-6]|div|br|table|ul|ol|section|button)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '');
  return decode(text).split('\n')
    .map((s) => ({ heading: s.includes('\u0001'), text: s.replace(/[\u0001\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim() }))
    .filter((s) => s.text);
}

// Chuỗi 6L... là mã thiết lập súng (loadout), không phải giftcode
const isToken = (t) => /^[A-Za-z0-9]+(-[A-Za-z0-9]+)?$/.test(t) && t.length >= 5 && t.length <= 24
  && /[A-Za-z]/.test(t) && !/^6L[A-Z0-9]{15,}$/.test(t);
const strong = (t) => /^(DF|GARENADF|DELTAFORCE)/.test(t);
const shape = (t) => /\d/.test(t) || (/^[A-Z-]+$/.test(t) && t.length >= 6)
  || (t.length >= 15 && (t.match(/[A-Z]/g) || []).length >= 3); // vd: fvzeLrxYajwVviFSTSZ

// Mẩu chữ là "CODE" hoặc "CODE - phần thưởng"
function readCode(text) {
  const m = text.replace(/\s*copy code$/i, '').match(/^([A-Za-z0-9-]+)(?:\s*[–—:]\s*|\s+-\s+|$)(.*)$/);
  return m && isToken(m[1]) && (shape(m[1]) || strong(m[1])) ? { code: m[1], rest: m[2] } : null;
}

export function extractCodes(html) {
  const segs = toSegments(html);
  const active = new Map();
  const expired = new Set();
  let expiredSection = false;

  for (let i = 0; i < segs.length; i++) {
    const { heading, text } = segs[i];
    const label = text.length < 70 && !STATUS_ONLY.test(text) && !readCode(text);
    if (label && EXPIRED.test(text) && /code|mã/i.test(text) && !/active/i.test(text)) expiredSection = true;
    else if (heading) expiredSection = false;

    // Danh sách code hết hạn viết liền một dòng: "Expired codes: A, B, C"
    if (expiredSection || /^expired codes?:/i.test(text)) {
      const parts = text.replace(/^expired codes?:/i, '').split(/[|,]/).map((s) => s.trim());
      if (parts.length > 2) parts.filter(isToken).forEach((c) => expired.add(c.toUpperCase()));
    }

    const hit = readCode(text);
    if (!hit) continue;
    const after = [];
    for (let j = i + 1; j < segs.length && j <= i + 6 && !segs[j].heading && !readCode(segs[j].text); j++) after.push(segs[j].text);
    const near = [text, ...after.filter((s) => s.length < 60)].join(' | ');
    if (!strong(hit.code) && !ACTIVE.test(near) && !EXPIRED.test(near) && !expiredSection
      && !(/\d/.test(hit.code) && hit.code.length >= 8)) continue;

    const key = hit.code.toUpperCase();
    if (expiredSection || (EXPIRED.test(near) && !ACTIVE.test(near))) { expired.add(key); continue; }
    const reward = (hit.rest || after.find((s) => !STATUS_ONLY.test(s) && s.length < 120) || '').replace(/\(new!?\)/i, '').trim();
    if (!active.has(key)) active.set(key, { code: hit.code, reward });
  }
  for (const k of active.keys()) expired.delete(k);
  return { active: [...active.values()], expired: [...expired] };
}

export async function fetchSource(src) {
  const res = await fetch(src.url, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; giftcode-watcher/1.0)', 'accept-language': 'vi,en;q=0.8' },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const out = extractCodes(await res.text());
  if (!out.active.length && !out.expired.length) throw new Error('không đọc được code nào (trang có thể đã đổi giao diện)');
  return out;
}
