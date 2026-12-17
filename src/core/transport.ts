import { bytesToHex, randomBytes, utf8ToBytes } from './encoding';
import { nearbyNative } from './nearbyNative';
import type {
  BlindRelayEnvelope,
  BlindRelayNode,
  ContactCard,
  NearbyPeerAnnouncement,
  TransportMode,
} from './types';

const MESH_CHANNEL_NAME = 'gereh_p2p_mesh_bus_v1';
const BLIND_RELAY_POOL_KEY = 'gereh_blind_relay_pool_v1';
const RELAY_TTL_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_RELAYS: BlindRelayNode[] = [
  {
    id: 'relay-mqtt-hivemq',
    name: 'رله عمومی اصلی (HiveMQ)',
    url: 'wss://broker.hivemq.com:8884/mqtt',
    kind: 'mqtt-websocket',
    isPublic: true,
    enabled: true,
    latencyMs: 85,
    storedCount: 0,
    note: 'رله عمومی با پشتیبانی از لینک‌های کوتاه و تحویل فوری بین دستگاه‌ها.',
  },
  {
    id: 'relay-public-mqtt',
    name: 'رله عمومی پشتیبان (EMQX)',
    url: 'wss://broker.emqx.io:8084/mqtt',
    kind: 'mqtt-websocket',
    isPublic: true,
    enabled: true,
    latencyMs: 95,
    storedCount: 0,
    note: 'رله پشتیبان بین دستگاه‌های مختلف روی اینترنت.',
  },
  {
    id: 'relay-mqtt-hivemq-alt',
    name: 'رله عمومی پشتیبان دوم (HiveMQ)',
    url: 'wss://broker.hivemq.com:8000/mqtt',
    kind: 'mqtt-websocket',
    isPublic: true,
    enabled: true,
    latencyMs: 105,
    storedCount: 0,
    note: 'مسیر جایگزین HiveMQ برای زمانی که پورت امن در دسترس نباشد.',
  },
  {
    id: 'relay-public-mqtt-alt',
    name: 'رله عمومی پشتیبان دوم (EMQX)',
    url: 'wss://broker.emqx.io:8083/mqtt',
    kind: 'mqtt-websocket',
    isPublic: true,
    enabled: true,
    latencyMs: 115,
    storedCount: 0,
    note: 'مسیر جایگزین EMQX برای افزایش احتمال اتصال آنلاین.',
  },
  {
    id: 'relay-local-blind',
    name: 'رله کور محلی (صندوق اشتراکی مرورگر)',
    url: 'blind://local-pool.gereh',
    kind: 'local-blind-pool',
    isPublic: true,
    enabled: true,
    latencyMs: 14,
    storedCount: 0,
    note: 'تحویل فوری بین تب‌های همین دستگاه؛ فقط بایت‌های مهرشده را نگه می‌دارد و برای تحویل آفلاین هم استفاده می‌شود.',
  },
  {
    id: 'relay-google-sample',
    name: 'رله گوگل شخصی (Apps Script)',
    url: 'https://script.google.com/macros/s/YOUR-RELAY-ID/exec',
    kind: 'google-apps-script',
    isPublic: false,
    enabled: false,
    latencyMs: 185,
    storedCount: 0,
    note: 'الهام‌گرفته از گره: صندوق کوچک در حساب گوگل خودتان (برای ایرانسل/همراه‌اول). گوگل فقط هگز رمزشده می‌بیند.',
  },
  ...Array.from({ length: 5 }, (_, index) => ({
    id: `relay-google-slot-${index + 1}`,
    name: `رله گوگل پشتیبان ${index + 1} (Apps Script)`,
    url: `https://script.google.com/macros/s/YOUR-RELAY-${index + 1}/exec`,
    kind: 'google-apps-script' as 'google-apps-script',
    isPublic: false,
    enabled: false,
    latencyMs: 180 + index * 20,
    storedCount: 0,
    note: 'جایگزین آماده: نشانی رله Google Apps Script خودتان را اینجا بگذارید تا در صورت شلوغی یا مسدودی رله اصلی، پیام‌ها از این مسیر هم بروند.',
  })),
  {
    id: 'relay-mqtt-mosquitto',
    name: 'رله عمومی پشتیبان (Mosquitto)',
    url: 'wss://test.mosquitto.org:8081/mqtt',
    kind: 'mqtt-websocket',
    isPublic: true,
    enabled: true,
    latencyMs: 130,
    storedCount: 0,
    note: 'بروکر پشتیبان سوم برای پایداری بیشتر.',
  },
  {
    id: 'relay-volunteer-eu',
    name: 'رله کور داوطلب (WebSocket)',
    url: 'wss://relay.example.invalid/gereh',
    kind: 'websocket',
    isPublic: true,
    enabled: false,
    latencyMs: 92,
    storedCount: 0,
    note: 'آدرس نمونه است؛ با فعال‌کردن مجوز اینترنت می‌توانید نشانی رله واقعی خود را جایگزین کنید.',
  },
];

// =====================================================
// Blind Relay Shared Mailbox Pool (Zero Metadata)
// =====================================================

export function readBlindRelayPool(): BlindRelayEnvelope[] {
  try {
    const raw = localStorage.getItem(BLIND_RELAY_POOL_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as BlindRelayEnvelope[];
    const now = Date.now();
    return list.filter((item) => item && item.expiresAt > now);
  } catch {
    return [];
  }
}

function writeBlindRelayPool(items: BlindRelayEnvelope[]): void {
  try {
    // Keep at most 120 recent sealed envelopes so storage stays light
    const trimmed = items.slice(-120);
    localStorage.setItem(BLIND_RELAY_POOL_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota overflow without leaking plaintext
  }
}

export function depositToBlindRelay(params: {
  id: string;
  mailboxTag: string;
  relayId: string;
  wire: string;
  previewHex: string;
}): BlindRelayEnvelope {
  const pool = readBlindRelayPool();
  const existing = pool.find((item) => item.id === params.id);
  if (existing) return existing;

  const entry: BlindRelayEnvelope = {
    id: params.id,
    mailboxTag: params.mailboxTag,
    relayId: params.relayId,
    wire: params.wire,
    sizeBytes: utf8ToBytes(params.wire).length,
    storedAt: Date.now(),
    expiresAt: Date.now() + RELAY_TTL_MS,
    previewHex: params.previewHex.slice(0, 64),
  };
  writeBlindRelayPool([...pool, entry]);
  return entry;
}

export function pullFromBlindRelay(
  mailboxTags: string[],
  excludeIds: Set<string>,
  consumeDirectTag?: string
): BlindRelayEnvelope[] {
  const tagSet = new Set(mailboxTags);
  const pool = readBlindRelayPool();
  const matched: BlindRelayEnvelope[] = [];
  const remaining: BlindRelayEnvelope[] = [];

  for (const item of pool) {
    if (tagSet.has(item.mailboxTag) && !excludeIds.has(item.id)) {
      matched.push(item);
      // Direct mailbox items can be dropped from blind queue once collected; group/channel remain for peers
      if (consumeDirectTag && item.mailboxTag === consumeDirectTag) {
        continue;
      }
    }
    remaining.push(item);
  }

  if (remaining.length !== pool.length) {
    writeBlindRelayPool(remaining);
  }
  return matched;
}

export function clearBlindRelayPool(): void {
  try {
    localStorage.removeItem(BLIND_RELAY_POOL_KEY);
  } catch {
    // noop
  }
}

// Optional real external relay push when user explicitly configures an endpoint & grants permission
export async function pushToExternalRelay(
  relay: BlindRelayNode,
  envelope: { id: string; mailboxTag: string; wire: string }
): Promise<boolean> {
  if (relay.kind === 'local-blind-pool') return true;
  if (relay.url.includes('YOUR-RELAY-ID') || relay.url.includes('.invalid')) {
    return false;
  }
  try {
    if (relay.kind === 'google-apps-script' && relay.url.startsWith('https://')) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(relay.url, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'put', ...envelope }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      return res.ok;
    }
    if (relay.kind === 'websocket' && (relay.url.startsWith('wss://') || relay.url.startsWith('ws://'))) {
      return await new Promise<boolean>((resolve) => {
        const ws = new WebSocket(relay.url);
        const timer = setTimeout(() => {
          ws.close();
          resolve(false);
        }, 4500);
        ws.onopen = () => {
          ws.send(JSON.stringify({ type: 'gereh_put', ...envelope }));
          clearTimeout(timer);
          setTimeout(() => ws.close(), 150);
          resolve(true);
        };
        ws.onerror = () => {
          clearTimeout(timer);
          resolve(false);
        };
      });
    }
  } catch {
    return false;
  }
  return false;
}

// =====================================================
// Pluggable Nearby / Mesh Broadcast Bus (Live P2P Tabs)
// =====================================================

type BusFrame =
  | {
      kind: 'presence';
      tabId: string;
      card: ContactCard;
      mailboxTag: string;
      medium: 'wifi-direct' | 'bluetooth-le';
      sentAt: number;
    }
  | {
      kind: 'presence-query';
      tabId: string;
    }
  | {
      kind: 'envelope-chunk';
      fromTabId: string;
      envelopeId: string;
      mailboxTag: string;
      chunkIndex: number;
      chunkCount: number;
      chunk: string;
      transport: TransportMode;
    }
  | {
      kind: 'envelope';
      fromTabId: string;
      envelopeId: string;
      mailboxTag: string;
      wire: string;
      transport: TransportMode;
    }
  | {
      kind: 'ack';
      fromTabId: string;
      envelopeId: string;
    };

export interface TransportBusHandlers {
  onPeerAnnouncement: (peer: NearbyPeerAnnouncement) => void;
  onSameIdentityDetected: (otherTabId: string) => void;
  onIncomingEnvelope: (frame: {
    envelopeId: string;
    mailboxTag: string;
    wire: string;
    transport: TransportMode;
  }) => void;
  onDeliveryAck: (envelopeId: string) => void;
  onPresenceQuery: () => void;
  onNativePeers?: (count: number) => void;
}

const isStr = (v: unknown, max = 512): v is string => typeof v === 'string' && v.length <= max;
const MAX_BUS_CHUNK_CHARS = 24 * 1024;
const MAX_BUS_WIRE_CHARS = 32 * 1024 * 1024;

/** فریم‌های رسیده از دستگاه‌های ناشناس را قبل از پردازش اعتبارسنجی می‌کند. */
export function sanitizeRemoteFrame(o: unknown): BusFrame | null {
  if (!o || typeof o !== 'object') return null;
  const f = o as Record<string, unknown>;
  if (f.kind === 'presence') {
    const c = f.card as Record<string, unknown> | undefined;
    if (!c || !isStr(f.tabId, 32) || !isStr(f.mailboxTag, 64)) return null;
    if (!isStr(c.displayName, 80) || !isStr(c.handle, 80) || !isStr(c.avatarColor, 32)) return null;
    if (!isStr(c.ed25519Public, 64) || !isStr(c.x25519Public, 64)) return null;
    return {
      kind: 'presence',
      tabId: f.tabId,
      card: {
        v: 1,
        displayName: c.displayName,
        handle: c.handle,
        avatarColor: c.avatarColor,
        ed25519Public: c.ed25519Public,
        x25519Public: c.x25519Public,
      },
      mailboxTag: f.mailboxTag,
      medium: f.medium === 'bluetooth-le' ? 'bluetooth-le' : 'wifi-direct',
      sentAt: Date.now(),
    };
  }
  if (f.kind === 'presence-query') return isStr(f.tabId, 32) ? { kind: 'presence-query', tabId: f.tabId } : null;
  if (f.kind === 'envelope-chunk') {
    if (!isStr(f.fromTabId, 32) || !isStr(f.envelopeId, 96) || !isStr(f.mailboxTag, 64)) return null;
    const chunkIndex = f.chunkIndex;
    const chunkCount = f.chunkCount;
    if (typeof chunkIndex !== 'number' || typeof chunkCount !== 'number' || !Number.isInteger(chunkIndex) || !Number.isInteger(chunkCount) || chunkIndex < 0 || chunkCount < 1 || chunkIndex >= chunkCount || chunkCount > 4096) return null;
    if (!isStr(f.chunk, MAX_BUS_CHUNK_CHARS)) return null;
    const t = f.transport === 'mesh' ? 'mesh' : 'nearby';
    return { kind: 'envelope-chunk', fromTabId: f.fromTabId, envelopeId: f.envelopeId, mailboxTag: f.mailboxTag, chunkIndex, chunkCount, chunk: f.chunk, transport: t };
  }
  if (f.kind === 'envelope') {
    if (!isStr(f.fromTabId, 32) || !isStr(f.envelopeId, 96) || !isStr(f.mailboxTag, 64)) return null;
    if (typeof f.wire !== 'string' || f.wire.length > MAX_BUS_WIRE_CHARS) return null;
    const t = f.transport === 'mesh' ? 'mesh' : 'nearby';
    return { kind: 'envelope', fromTabId: f.fromTabId, envelopeId: f.envelopeId, mailboxTag: f.mailboxTag, wire: f.wire, transport: t };
  }
  if (f.kind === 'ack') {
    return isStr(f.fromTabId, 32) && isStr(f.envelopeId, 96)
      ? { kind: 'ack', fromTabId: f.fromTabId, envelopeId: f.envelopeId }
      : null;
  }
  return null;
}

export class PluggableTransportBus {
  readonly tabId: string;
  private channel: BroadcastChannel | null = null;
  private myEdPub: string | null = null;
  private handlers: TransportBusHandlers;
  private incomingChunks = new Map<string, { mailboxTag: string; chunks: Array<string | undefined>; received: number; transport: TransportMode; expiresAt: number }>();

  constructor(handlers: TransportBusHandlers) {
    this.tabId = bytesToHex(randomBytes(6));
    this.handlers = handlers;

    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(MESH_CHANNEL_NAME);
      this.channel.onmessage = (ev: MessageEvent<BusFrame>) => {
        this.handleFrame(ev.data);
      };
    }
    // لینک واقعی نزدیک (فقط در APK): بلوتوث / Wi‑Fi Direct بدون اینترنت
    nearbyNative.attach(this, {
      onFrame: (raw) => {
        try {
          const f = sanitizeRemoteFrame(JSON.parse(raw));
          if (f) this.handleFrame(f);
        } catch { /* ignore malformed */ }
      },
      onPeers: (count) => this.handlers.onNativePeers?.(count),
    });
  }

  startNative(): Promise<{ ok: boolean; reason?: string }> {
    return nearbyNative.start();
  }

  stopNative(): void {
    void nearbyNative.stop();
  }

  setMyEdPub(edPub: string | null) {
    this.myEdPub = edPub;
  }

  private post(frame: BusFrame) {
    try {
      this.channel?.postMessage(frame);
    } catch {
      // Channel might be closed
    }
    try {
      nearbyNative.send(JSON.stringify(frame));
    } catch {
      // native link unavailable
    }
  }

  announcePresence(card: ContactCard, mailboxTag: string, medium: 'wifi-direct' | 'bluetooth-le' = 'wifi-direct') {
    this.post({
      kind: 'presence',
      tabId: this.tabId,
      card,
      mailboxTag,
      medium,
      sentAt: Date.now(),
    });
  }

  queryNearbyPeers() {
    this.post({ kind: 'presence-query', tabId: this.tabId });
  }

  broadcastEnvelope(
    envelopeId: string,
    mailboxTag: string,
    wire: string,
    transport: TransportMode
  ) {
    const chunkCount = Math.max(1, Math.ceil(wire.length / MAX_BUS_CHUNK_CHARS));
    for (let index = 0; index < chunkCount; index += 1) {
      this.post({
        kind: 'envelope-chunk',
        fromTabId: this.tabId,
        envelopeId,
        mailboxTag,
        chunkIndex: index,
        chunkCount,
        chunk: wire.slice(index * MAX_BUS_CHUNK_CHARS, (index + 1) * MAX_BUS_CHUNK_CHARS),
        transport,
      });
    }
  }

  sendAck(envelopeId: string) {
    this.post({
      kind: 'ack',
      fromTabId: this.tabId,
      envelopeId,
    });
  }

  private handleFrame(frame: BusFrame) {
    if (!frame || typeof frame !== 'object') return;
    if (frame.kind === 'presence') {
      if (frame.tabId === this.tabId) return;
      if (this.myEdPub && frame.card.ed25519Public === this.myEdPub) {
        this.handlers.onSameIdentityDetected(frame.tabId);
        return;
      }
      this.handlers.onPeerAnnouncement({
        tabId: frame.tabId,
        card: frame.card,
        mailboxTag: frame.mailboxTag,
        medium: frame.medium,
        signalDbm: -42 - (parseInt(frame.tabId.slice(0, 2), 16) % 24),
        seenAt: Date.now(),
      });
    } else if (frame.kind === 'presence-query') {
      if (frame.tabId === this.tabId) return;
      this.handlers.onPresenceQuery();
    } else if (frame.kind === 'envelope-chunk') {
      if (frame.fromTabId === this.tabId) return;
      const key = `${frame.fromTabId}:${frame.envelopeId}`;
      const now = Date.now();
      for (const [oldKey, value] of this.incomingChunks) {
        if (value.expiresAt <= now) this.incomingChunks.delete(oldKey);
      }
      const existing = this.incomingChunks.get(key) || { mailboxTag: frame.mailboxTag, chunks: Array<string | undefined>(frame.chunkCount), received: 0, transport: frame.transport, expiresAt: now + 120_000 };
      if (existing.chunks.length !== frame.chunkCount) return;
      if (existing.chunks[frame.chunkIndex] === undefined) {
        existing.chunks[frame.chunkIndex] = frame.chunk;
        existing.received += 1;
      }
      this.incomingChunks.set(key, existing);
      if (existing.received === frame.chunkCount) {
        this.incomingChunks.delete(key);
        const wire = existing.chunks.join('');
        if (wire.length <= MAX_BUS_WIRE_CHARS) this.handlers.onIncomingEnvelope({ envelopeId: frame.envelopeId, mailboxTag: existing.mailboxTag, wire, transport: existing.transport });
      }
    } else if (frame.kind === 'envelope') {
      if (frame.fromTabId === this.tabId) return;
      this.handlers.onIncomingEnvelope({
        envelopeId: frame.envelopeId,
        mailboxTag: frame.mailboxTag,
        wire: frame.wire,
        transport: frame.transport,
      });
    } else if (frame.kind === 'ack') {
      if (frame.fromTabId === this.tabId) return;
      this.handlers.onDeliveryAck(frame.envelopeId);
    }
  }

  close() {
    nearbyNative.detach(this);
    this.channel?.close();
    this.channel = null;
  }
}
