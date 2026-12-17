import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  bytesToHex,
  bytesToUtf8,
  concatBytes,
  randomBytes,
  utf8ToBytes,
} from './encoding';

const SHORT_CACHE_KEY = 'gereh_short_links_v1';
// Unambiguous lowercase base32 alphabet (no 0/o/1/i/l) — easy to read & type
const ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

export const SHORT_TOPIC_PREFIX = 'gereh/v2/s/';
export const SHORT_QUERY_PREFIX = 'gereh/v2/q/';

function toShortBase(bytes: Uint8Array, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i % bytes.length] % ALPHABET.length];
  }
  return out;
}

/**
 * Deterministic 8-char code for public cards/channels (u... / c...),
 * or 10-char code for groups (g...) where the last 5 chars act as the
 * decryption secret so a blind relay cannot read the group sender key.
 */
export function makeShortCode(kind: 'u' | 'c' | 'g', seed: string): string {
  const digest = sha256(utf8ToBytes(`gereh-short-v1:${kind}:${seed}`));
  const len = kind === 'g' ? 9 : 7;
  return `${kind}${toShortBase(digest, len)}`;
}

export function normalizeShortCode(raw: string): string | null {
  const clean = raw.trim().replace(/^@+/, '').replace(/[\s\-_]/g, '').toLowerCase();
  if (/^[uc][23456789abcdefghjkmnpqrstuvwxyz]{7}$/.test(clean)) return clean;
  if (/^g[23456789abcdefghjkmnpqrstuvwxyz]{9}$/.test(clean)) return clean;
  return null;
}

/**
 * Blind topic tag published to the relay (only derived from the first 5 chars
 * for groups so the secret suffix never leaves the invite code).
 */
export function shortCodeTopicTag(code: string): string {
  const lookupPart = code.startsWith('g') ? code.slice(0, 5) : code;
  return bytesToHex(sha256(utf8ToBytes(`gereh-short-topic:${lookupPart}`)), 8);
}

/**
 * Wraps a compact payload for storage on the blind relay.
 * Group payloads are encrypted with SHA-256(fullCode).
 */
export function sealShortLinkPayload(code: string, compactPayload: string): string {
  if (!code.startsWith('g')) {
    return `GS1:${compactPayload}`;
  }
  const key = sha256(utf8ToBytes(`gereh-short-key:${code}`));
  const nonce = randomBytes(12);
  const ct = chacha20poly1305(key, nonce).encrypt(utf8ToBytes(compactPayload));
  return `GSE1:${bytesToBase64Url(concatBytes(nonce, ct))}`;
}

export function unsealShortLinkPayload(code: string, wire: string): string | null {
  try {
    if (wire.startsWith('GS1:')) {
      return wire.slice(4);
    }
    if (wire.startsWith('GSE1:')) {
      const buf = base64UrlToBytes(wire.slice(5));
      if (buf.length < 28) return null;
      const key = sha256(utf8ToBytes(`gereh-short-key:${code}`));
      const pt = chacha20poly1305(key, buf.subarray(0, 12)).decrypt(buf.subarray(12));
      return bytesToUtf8(pt);
    }
    return null;
  } catch {
    return null;
  }
}

export function saveShortLinkLocal(code: string, compactPayload: string): void {
  try {
    const raw = localStorage.getItem(SHORT_CACHE_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    map[code] = compactPayload;
    const keys = Object.keys(map);
    if (keys.length > 200) {
      for (const k of keys.slice(0, keys.length - 200)) delete map[k];
    }
    localStorage.setItem(SHORT_CACHE_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage quota */
  }
}

export function readShortLinkLocal(code: string): string | null {
  try {
    const raw = localStorage.getItem(SHORT_CACHE_KEY);
    if (!raw) return null;
    const map = JSON.parse(raw) as Record<string, string>;
    return map[code] || null;
  } catch {
    return null;
  }
}

function baseAppUrl(): string {
  if (typeof window === 'undefined') return '';
  // Capacitor's WebView origin (capacitor://localhost) is local to one APK
  // and cannot be opened on another phone. Use the public web app URL for
  // shareable links whenever the app is running inside the native WebView.
  const configuredPublicUrl = String(
    import.meta.env.VITE_PUBLIC_APP_URL || 'https://aydin343789-design.github.io/PasarGuard'
  )
    .trim()
    .replace(/\/+$/, '');
  const isNativeWebView = /^(capacitor|ionic|https?):\/\/localhost(?::\d+)?$/i.test(window.location.origin);
  if (isNativeWebView && configuredPublicUrl) return configuredPublicUrl;
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  return `${window.location.origin}${path === '/' ? '' : path}`;
}

/** Short shareable web link, e.g. `https://example.com/#j=u7k9m2p4` */
export function buildShortWebLink(code: string): string {
  const base = baseAppUrl();
  return base ? `${base}/#j=${code}` : code;
}

/** Self-contained compact offline web link, e.g. `https://example.com/#u~...` (~55 chars) */
export function buildCompactWebLink(compactPayload: string): string {
  const base = baseAppUrl();
  return base ? `${base}/#${compactPayload}` : compactPayload;
}

/**
 * Extracts either a short code or a compact/legacy invite payload from any user input or URL.
 */
export function extractInviteToken(input: string):
  | { kind: 'short'; code: string }
  | { kind: 'payload'; payload: string }
  | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  // Full URL (http/https)
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const hash = url.hash.replace(/^#/, '');
      if (hash.startsWith('j=')) {
        const sc = normalizeShortCode(hash.slice(2));
        if (sc) return { kind: 'short', code: sc };
      }
      if (/^[ucg]~/.test(hash)) {
        return { kind: 'payload', payload: hash };
      }
      const qj = url.searchParams.get('j');
      if (qj) {
        const sc = normalizeShortCode(qj);
        if (sc) return { kind: 'short', code: sc };
      }
      const qi = url.searchParams.get('invite') || url.searchParams.get('d');
      if (qi) {
        const sc = normalizeShortCode(qi);
        if (sc) return { kind: 'short', code: sc };
        return { kind: 'payload', payload: qi };
      }
      if (hash) {
        const sc = normalizeShortCode(hash);
        if (sc) return { kind: 'short', code: sc };
      }
      return null;
    } catch {
      return null;
    }
  }

  // Raw hash token or j=code
  const noHash = trimmed.replace(/^#/, '');
  if (noHash.startsWith('j=')) {
    const sc = normalizeShortCode(noHash.slice(2));
    if (sc) return { kind: 'short', code: sc };
  }
  const directShort = normalizeShortCode(noHash);
  if (directShort) return { kind: 'short', code: directShort };

  return { kind: 'payload', payload: noHash };
}

/** Reads any invite token present in the current browser URL (hash or query). */
export function readInviteFromLocation(): string | null {
  if (typeof window === 'undefined') return null;
  const hash = window.location.hash.replace(/^#/, '');
  if (hash.startsWith('j=') || /^[ucg]~/.test(hash)) return hash;
  const params = new URLSearchParams(window.location.search);
  return params.get('j') || params.get('invite') || null;
}

export function clearInviteFromLocation(): void {
  if (typeof window === 'undefined') return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('invite');
    url.searchParams.delete('j');
    if (url.hash.startsWith('#j=') || /^#[ucg]~/.test(url.hash)) {
      url.hash = '';
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    /* noop */
  }
}
