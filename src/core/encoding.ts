export const MEDIA_CHUNK_SIZE = 24 * 1024; // stays below Nearby BYTES payload limits after JSON overhead

const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function utf8ToBytes(str: string): Uint8Array {
  return encoder.encode(str);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  return decoder.decode(bytes);
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, Math.min(i + step, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function base64UrlToBytes(str: string): Uint8Array {
  const clean = str.trim().replace(/-/g, '+').replace(/_/g, '/');
  const pad = clean.length % 4 === 0 ? '' : '='.repeat(4 - (clean.length % 4));
  const binary = atob(clean + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToHex(bytes: Uint8Array, maxBytes?: number): string {
  const len = maxBytes ? Math.min(bytes.length, maxBytes) : bytes.length;
  let hex = '';
  for (let i = 0; i < len; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

export function randomBytes(length: number): Uint8Array {
  const buf = new Uint8Array(length);
  crypto.getRandomValues(buf);
  return buf;
}

export function concatBytes(...arrays: Uint8Array[]): Uint8Array {
  const total = arrays.reduce((sum, a) => sum + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

export function splitIntoChunks(data: Uint8Array, chunkSize = MEDIA_CHUNK_SIZE): Uint8Array[] {
  if (data.length === 0) return [new Uint8Array(0)];
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < data.length; i += chunkSize) {
    chunks.push(data.subarray(i, Math.min(i + chunkSize, data.length)));
  }
  return chunks;
}

export function joinChunks(chunks: Uint8Array[]): Uint8Array {
  return concatBytes(...chunks);
}

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export function toFaDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

export function formatTimeFa(ts: number): string {
  const d = new Date(ts);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return toFaDigits(`${hh}:${mm}`);
}

export function formatDateLabelFa(ts: number): string {
  const now = new Date();
  const target = new Date(ts);
  const startNow = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime();
  const diffDays = Math.round((startNow - startTarget) / 86400000);
  if (diffDays === 0) return 'امروز';
  if (diffDays === 1) return 'دیروز';
  try {
    return new Intl.DateTimeFormat('fa-IR', { day: 'numeric', month: 'long' }).format(target);
  } catch {
    return toFaDigits(`${target.getMonth() + 1}/${target.getDate()}`);
  }
}

export function formatChatListTimeFa(ts: number): string {
  if (!ts) return '';
  const now = new Date();
  const target = new Date(ts);
  if (
    now.getFullYear() === target.getFullYear() &&
    now.getMonth() === target.getMonth() &&
    now.getDate() === target.getDate()
  ) {
    return formatTimeFa(ts);
  }
  return formatDateLabelFa(ts);
}

export function formatBytesFa(bytes: number): string {
  if (bytes < 1024) return `${toFaDigits(bytes)} بایت`;
  if (bytes < 1024 * 1024) return `${toFaDigits((bytes / 1024).toFixed(1))} کیلوبایت`;
  return `${toFaDigits((bytes / (1024 * 1024)).toFixed(2))} مگابایت`;
}

export function formatDurationFa(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return toFaDigits(`${m}:${String(s).padStart(2, '0')}`);
}

export const AVATAR_GRADIENTS = [
  'linear-gradient(135deg, #4fa8f6 0%, #247bd7 100%)',
  'linear-gradient(135deg, #56c271 0%, #2b9848 100%)',
  'linear-gradient(135deg, #9a7bf6 0%, #6849d6 100%)',
  'linear-gradient(135deg, #f59c42 0%, #dc6b19 100%)',
  'linear-gradient(135deg, #ec6f94 0%, #cc3d68 100%)',
  'linear-gradient(135deg, #3ec1c9 0%, #1d8f99 100%)',
  'linear-gradient(135deg, #e76f6f 0%, #c63e3e 100%)',
  'linear-gradient(135deg, #6382f4 0%, #3d5ad1 100%)',
];

export function pickAvatarColor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_GRADIENTS[hash % AVATAR_GRADIENTS.length];
}

const FA_TO_LATIN: Record<string, string> = {
  ا: 'a', آ: 'a', ب: 'b', پ: 'p', ت: 't', ث: 's', ج: 'j', چ: 'ch',
  ح: 'h', خ: 'kh', د: 'd', ذ: 'z', ر: 'r', ز: 'z', ژ: 'zh', س: 's',
  ش: 'sh', ص: 's', ض: 'z', ط: 't', ظ: 'z', ع: 'a', غ: 'gh', ف: 'f',
  ق: 'gh', ک: 'k', ك: 'k', گ: 'g', ل: 'l', م: 'm', ن: 'n', و: 'v',
  ه: 'h', ی: 'y', ي: 'y',
};

export function makeHandle(displayName: string, idHex: string): string {
  const trimmed = displayName.trim().split(/\s+/)[0] || 'user';
  let slug = '';
  for (const ch of trimmed.toLowerCase()) {
    if (/[a-z0-9]/.test(ch)) slug += ch;
    else if (FA_TO_LATIN[ch]) slug += FA_TO_LATIN[ch];
  }
  slug = (slug || 'gereh').slice(0, 14);
  const tagNum = (parseInt(idHex.slice(0, 6), 16) % 9000) + 1000;
  return `${slug}·${tagNum}`;
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'گ';
  if (parts.length === 1) return parts[0].slice(0, 2);
  return `${parts[0][0]}${parts[1][0]}`;
}
