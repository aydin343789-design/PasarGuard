import { ed25519, x25519 } from '@noble/curves/ed25519.js';
import { chacha20poly1305 } from '@noble/ciphers/chacha.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  base64UrlToBytes,
  bytesToBase64Url,
  bytesToHex,
  bytesToUtf8,
  concatBytes,
  joinChunks,
  makeHandle,
  MEDIA_CHUNK_SIZE,
  pickAvatarColor,
  randomBytes,
  splitIntoChunks,
  utf8ToBytes,
} from './encoding';
import type {
  ChannelInvitePayload,
  Contact,
  ContactCard,
  DoubleRatchetState,
  EnvelopeProof,
  GroupInvitePayload,
  LocalIdentity,
  MediaAttachment,
  MessageReplyRef,
  SealedEnvelopeWire,
  SenderKeyState,
  TransportMode,
} from './types';

const INFO_ROOT = utf8ToBytes('gereh-dr-root-v1');
const INFO_CHAIN_A = utf8ToBytes('gereh-dr-chain-a-v1');
const INFO_CHAIN_B = utf8ToBytes('gereh-dr-chain-b-v1');
const INFO_RK_STEP = utf8ToBytes('gereh-dr-rk-step-v1');
const INFO_CK_NEXT = utf8ToBytes('gereh-dr-ck-next-v1');
const INFO_MK_STEP = utf8ToBytes('gereh-dr-mk-step-v1');
const INFO_SEALED = utf8ToBytes('gereh-sealed-sender-v1');
const INFO_GROUP = utf8ToBytes('gereh-sender-key-v1');
const INFO_MAILBOX = utf8ToBytes('gereh-mailbox-v1');

export const WIRE_PREFIX = 'GEREH1:';
export const CARD_PREFIX = 'gereh://card?d=';
export const GROUP_INVITE_PREFIX = 'gereh://group?d=';
export const CHANNEL_INVITE_PREFIX = 'gereh://channel?d=';

// Compact binary invite prefixes (URL-safe, no percent-encoding, ~55-75 chars total)
export const COMPACT_CARD_PREFIX = 'u~';
export const COMPACT_GROUP_PREFIX = 'g~';
export const COMPACT_CHANNEL_PREFIX = 'c~';

function hexToBytes(hex: string): Uint8Array | null {
  if (!/^[0-9a-fA-F]+$/.test(hex) || hex.length % 2 !== 0) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function isDerivedX25519(edPubB64: string, xPubB64: string): boolean {
  try {
    const derived = ed25519.utils.toMontgomery(base64UrlToBytes(edPubB64));
    const actual = base64UrlToBytes(xPubB64);
    if (derived.length !== actual.length) return false;
    for (let i = 0; i < derived.length; i++) {
      if (derived[i] !== actual[i]) return false;
    }
    return true;
  } catch {
    return false;
  }
}

const SAFETY_EMOJIS = [
  '🔐', '🌿', '🧭', '🌙', '🏔️', '🕊️', '🔥', '🌊',
  '⭐', '🦊', '🦉', '🌵', '⚓', '💎', '🪷', '🪐',
  '🎯', '🪁', '🧩', '🛡️', '🔔', '🍋', '🌲', '🦋',
  '☀️', '❄️', '🪶', '🎺', '🏠', '🚲', '🌈', '🐝',
];

export type UnsealErrorCode =
  | 'INVALID_FORMAT'
  | 'REPLAY_ATTACK'
  | 'TAMPERED_ENVELOPE'
  | 'UNKNOWN_SENDER'
  | 'TAMPERED_SIGNATURE'
  | 'RATCHET_DECRYPT_FAILED'
  | 'WRONG_GROUP_KEY'
  | 'UNKNOWN_CHANNEL'
  | 'MEDIA_HASH_MISMATCH';

export type UnsealResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: UnsealErrorCode; reason: string };

export function deriveFingerprint(ed25519PubB64: string): string {
  const pub = base64UrlToBytes(ed25519PubB64);
  return bytesToHex(sha256(pub), 8);
}

export function deriveMailboxTag(x25519PubOrId: string): string {
  const digest = sha256(concatBytes(INFO_MAILBOX, utf8ToBytes(x25519PubOrId)));
  return bytesToHex(digest, 12);
}

export function generateIdentity(displayName: string): LocalIdentity {
  const edPriv = ed25519.utils.randomSecretKey();
  const edPub = ed25519.getPublicKey(edPriv);
  // Derive X25519 keypair from Ed25519 via the standard birational map (like libsodium/Session)
  // so a contact card only needs to carry ONE 32-byte public key instead of two.
  const xPriv = ed25519.utils.toMontgomerySecret(edPriv);
  const xPub = ed25519.utils.toMontgomery(edPub);
  const edPubB64 = bytesToBase64Url(edPub);
  const xPubB64 = bytesToBase64Url(xPub);
  const id = deriveFingerprint(edPubB64);
  const cleanName = displayName.trim() || 'کاربر گره';

  return {
    id,
    displayName: cleanName,
    handle: makeHandle(cleanName, id),
    avatarColor: pickAvatarColor(id),
    ed25519Private: bytesToBase64Url(edPriv),
    ed25519Public: edPubB64,
    x25519Private: bytesToBase64Url(xPriv),
    x25519Public: xPubB64,
    mailboxTag: deriveMailboxTag(xPubB64),
    createdAt: Date.now(),
  };
}

export function identityToCard(identity: LocalIdentity): ContactCard {
  return {
    v: 1,
    displayName: identity.displayName,
    handle: identity.handle,
    avatarColor: identity.avatarColor,
    avatarUrl: identity.avatarUrl,
    ed25519Public: identity.ed25519Public,
    x25519Public: identity.x25519Public,
  };
}

/**
 * Ultra-compact binary contact card (no JSON, no avatar, no redundant fields).
 * - v3 (33B + name): [0x03, edPub(32B), nameUtf8] — x25519 derived via birational map (~55 chars total!)
 * - v2 (65B + name): [0x02, edPub(32B), xPub(32B), nameUtf8] — for legacy independent x25519 keys
 */
export function encodeContactCard(card: ContactCard): string {
  const edBytes = base64UrlToBytes(card.ed25519Public);
  const nameBytes = utf8ToBytes((card.displayName || 'کاربر').trim().slice(0, 32));
  if (isDerivedX25519(card.ed25519Public, card.x25519Public)) {
    return COMPACT_CARD_PREFIX + bytesToBase64Url(concatBytes(new Uint8Array([3]), edBytes, nameBytes));
  }
  const xBytes = base64UrlToBytes(card.x25519Public);
  return COMPACT_CARD_PREFIX + bytesToBase64Url(concatBytes(new Uint8Array([2]), edBytes, xBytes, nameBytes));
}

export function decodeContactCard(raw: string): ContactCard | null {
  try {
    const trimmed = raw.trim();
    // Compact binary format (u~...)
    if (trimmed.startsWith(COMPACT_CARD_PREFIX)) {
      const buf = base64UrlToBytes(trimmed.slice(COMPACT_CARD_PREFIX.length));
      if (buf.length < 33) return null;
      const ver = buf[0];
      if (ver === 3) {
        const edBytes = buf.subarray(1, 33);
        const xBytes = ed25519.utils.toMontgomery(edBytes);
        const displayName = (bytesToUtf8(buf.subarray(33)).trim() || 'کاربر گره').slice(0, 48);
        const edPub = bytesToBase64Url(edBytes);
        const id = deriveFingerprint(edPub);
        return {
          v: 1,
          displayName,
          handle: makeHandle(displayName, id),
          avatarColor: pickAvatarColor(id),
          ed25519Public: edPub,
          x25519Public: bytesToBase64Url(xBytes),
        };
      }
      if (ver === 2 && buf.length >= 65) {
        const edBytes = buf.subarray(1, 33);
        const xBytes = buf.subarray(33, 65);
        const displayName = (bytesToUtf8(buf.subarray(65)).trim() || 'کاربر گره').slice(0, 48);
        const edPub = bytesToBase64Url(edBytes);
        const id = deriveFingerprint(edPub);
        return {
          v: 1,
          displayName,
          handle: makeHandle(displayName, id),
          avatarColor: pickAvatarColor(id),
          ed25519Public: edPub,
          x25519Public: bytesToBase64Url(xBytes),
        };
      }
      return null;
    }

    // Legacy JSON format (gereh://card?d=...)
    const payload = trimmed.startsWith(CARD_PREFIX)
      ? trimmed.slice(CARD_PREFIX.length)
      : trimmed;
    const parsed = JSON.parse(bytesToUtf8(base64UrlToBytes(payload))) as ContactCard;
    if (
      parsed.v !== 1 ||
      typeof parsed.displayName !== 'string' ||
      typeof parsed.ed25519Public !== 'string' ||
      typeof parsed.x25519Public !== 'string'
    ) {
      return null;
    }
    if (base64UrlToBytes(parsed.ed25519Public).length !== 32) return null;
    if (base64UrlToBytes(parsed.x25519Public).length !== 32) return null;
    const id = deriveFingerprint(parsed.ed25519Public);
    return {
      v: 1,
      displayName: parsed.displayName.slice(0, 48),
      handle: parsed.handle || makeHandle(parsed.displayName, id),
      avatarColor: parsed.avatarColor || pickAvatarColor(id),
      avatarUrl:
        typeof parsed.avatarUrl === 'string' && parsed.avatarUrl.startsWith('data:image/')
          ? parsed.avatarUrl.slice(0, 300_000)
          : undefined,
      ed25519Public: parsed.ed25519Public,
      x25519Public: parsed.x25519Public,
    };
  } catch {
    return null;
  }
}

/**
 * Compact binary group invite (~65-80 chars instead of 1200+ chars).
 * - v3 (when groupId is `grp-<12hex>` and keyId is `<12hex>`):
 *   [0x03, version(1B), grpBytes(6B), keyIdBytes(6B), chainKey(32B), titleUtf8]
 * - v2 (arbitrary ids):
 *   [0x02, version(1B), chainKey(32B), keyIdLen(1B), keyId, idLen(1B), groupId, titleUtf8]
 */
export function encodeGroupInvite(payload: GroupInvitePayload): string {
  const chainBytes = base64UrlToBytes(payload.senderKey.chainKey);
  const titleBytes = utf8ToBytes((payload.title || 'گروه').trim().slice(0, 40));
  const verByte = Math.max(1, Math.min(255, payload.senderKey.version || 1));

  const grpHex = payload.groupId.startsWith('grp-') ? payload.groupId.slice(4) : '';
  const grpBytes = grpHex.length === 12 ? hexToBytes(grpHex) : null;
  const keyBytes = payload.senderKey.keyId.length === 12 ? hexToBytes(payload.senderKey.keyId) : null;

  if (grpBytes && keyBytes && chainBytes.length === 32) {
    return (
      COMPACT_GROUP_PREFIX +
      bytesToBase64Url(concatBytes(new Uint8Array([3, verByte]), grpBytes, keyBytes, chainBytes, titleBytes))
    );
  }

  const keyIdUtf8 = utf8ToBytes(payload.senderKey.keyId.slice(0, 32));
  const idUtf8 = utf8ToBytes(payload.groupId.slice(0, 48));
  return (
    COMPACT_GROUP_PREFIX +
    bytesToBase64Url(
      concatBytes(
        new Uint8Array([2, verByte]),
        chainBytes.length === 32 ? chainBytes : sha256(chainBytes),
        new Uint8Array([keyIdUtf8.length]),
        keyIdUtf8,
        new Uint8Array([idUtf8.length]),
        idUtf8,
        titleBytes
      )
    )
  );
}

export function decodeGroupInvite(raw: string): GroupInvitePayload | null {
  try {
    const trimmed = raw.trim();
    if (trimmed.startsWith(COMPACT_GROUP_PREFIX)) {
      const buf = base64UrlToBytes(trimmed.slice(COMPACT_GROUP_PREFIX.length));
      if (buf.length < 36) return null;
      const fmt = buf[0];
      const version = buf[1] || 1;
      if (fmt === 3 && buf.length >= 46) {
        const groupId = `grp-${bytesToHex(buf.subarray(2, 8))}`;
        const keyId = bytesToHex(buf.subarray(8, 14));
        const chainKey = bytesToBase64Url(buf.subarray(14, 46));
        const title = (bytesToUtf8(buf.subarray(46)).trim() || 'گروه').slice(0, 48);
        return {
          v: 1,
          kind: 'group-invite',
          groupId,
          title,
          avatarColor: pickAvatarColor(groupId),
          senderKey: { keyId, version, chainKey, iteration: 0, createdAt: Date.now(), rotatedBy: '' },
          members: [],
          inviteApproval: false,
        };
      }
      if (fmt === 2 && buf.length >= 36) {
        const chainKey = bytesToBase64Url(buf.subarray(2, 34));
        const keyLen = buf[34];
        const keyEnd = 35 + keyLen;
        if (buf.length < keyEnd + 1) return null;
        const keyId = bytesToUtf8(buf.subarray(35, keyEnd));
        const idLen = buf[keyEnd];
        const idEnd = keyEnd + 1 + idLen;
        if (buf.length < idEnd) return null;
        const groupId = bytesToUtf8(buf.subarray(keyEnd + 1, idEnd));
        const title = (bytesToUtf8(buf.subarray(idEnd)).trim() || 'گروه').slice(0, 48);
        return {
          v: 1,
          kind: 'group-invite',
          groupId,
          title,
          avatarColor: pickAvatarColor(groupId),
          senderKey: { keyId, version, chainKey, iteration: 0, createdAt: Date.now(), rotatedBy: '' },
          members: [],
          inviteApproval: false,
        };
      }
      return null;
    }

    // Legacy JSON format
    if (!trimmed.startsWith(GROUP_INVITE_PREFIX)) return null;
    const parsed = JSON.parse(
      bytesToUtf8(base64UrlToBytes(trimmed.slice(GROUP_INVITE_PREFIX.length)))
    ) as GroupInvitePayload;
    if (parsed.v !== 1 || parsed.kind !== 'group-invite' || !parsed.groupId || !parsed.senderKey?.chainKey) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Compact binary channel invite (~55-68 chars instead of 500+ chars).
 * - flags byte: bit 0 = allowMemberPosts (public chat channel)
 * - v2 (standard `ch-<fingerprint>` id): [0x02, flags(1B), pubKey(32B), titleUtf8]
 * - v3 (custom id): [0x03, flags(1B), pubKey(32B), idLen(1B), idUtf8, titleUtf8]
 */
export function encodeChannelInvite(payload: ChannelInvitePayload): string {
  const pubBytes = base64UrlToBytes(payload.channelPubKey);
  const titleBytes = utf8ToBytes((payload.title || 'کانال').trim().slice(0, 40));
  const flags = payload.allowMemberPosts || payload.channelRole === 'broadcast' ? 1 : 0;
  const derivedId = `ch-${deriveFingerprint(payload.channelPubKey)}`;

  if (payload.channelId === derivedId) {
    return (
      COMPACT_CHANNEL_PREFIX +
      bytesToBase64Url(concatBytes(new Uint8Array([2, flags]), pubBytes, titleBytes))
    );
  }
  const idBytes = utf8ToBytes(payload.channelId.slice(0, 40));
  return (
    COMPACT_CHANNEL_PREFIX +
    bytesToBase64Url(
      concatBytes(new Uint8Array([3, flags]), pubBytes, new Uint8Array([idBytes.length]), idBytes, titleBytes)
    )
  );
}

export function decodeChannelInvite(raw: string): ChannelInvitePayload | null {
  try {
    const trimmed = raw.trim();
    if (trimmed.startsWith(COMPACT_CHANNEL_PREFIX)) {
      const buf = base64UrlToBytes(trimmed.slice(COMPACT_CHANNEL_PREFIX.length));
      if (buf.length < 34) return null;
      const fmt = buf[0];
      const flags = buf[1];
      const allowMemberPosts = (flags & 1) === 1;
      const pubB64 = bytesToBase64Url(buf.subarray(2, 34));
      if (fmt === 2) {
        const channelId = `ch-${deriveFingerprint(pubB64)}`;
        const title = (bytesToUtf8(buf.subarray(34)).trim() || 'کانال').slice(0, 48);
        return {
          v: 1,
          kind: 'channel-invite',
          channelId,
          title,
          avatarColor: pickAvatarColor(channelId),
          channelPubKey: pubB64,
          estimatedSubscribers: 1,
          channelRole: allowMemberPosts ? 'broadcast' : 'announcement',
          allowMemberPosts,
        };
      }
      if (fmt === 3 && buf.length >= 35) {
        const idLen = buf[34];
        const idEnd = 35 + idLen;
        if (buf.length < idEnd) return null;
        const channelId = bytesToUtf8(buf.subarray(35, idEnd));
        const title = (bytesToUtf8(buf.subarray(idEnd)).trim() || 'کانال').slice(0, 48);
        return {
          v: 1,
          kind: 'channel-invite',
          channelId,
          title,
          avatarColor: pickAvatarColor(channelId),
          channelPubKey: pubB64,
          estimatedSubscribers: 1,
          channelRole: allowMemberPosts ? 'broadcast' : 'announcement',
          allowMemberPosts,
        };
      }
      return null;
    }

    // Legacy JSON format
    if (!trimmed.startsWith(CHANNEL_INVITE_PREFIX)) return null;
    const parsed = JSON.parse(
      bytesToUtf8(base64UrlToBytes(trimmed.slice(CHANNEL_INVITE_PREFIX.length)))
    ) as ChannelInvitePayload;
    if (parsed.v !== 1 || parsed.kind !== 'channel-invite' || !parsed.channelId || !parsed.channelPubKey) {
      return null;
    }
    if (base64UrlToBytes(parsed.channelPubKey).length !== 32) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function computeSafetyEmojis(edPubA: string, edPubB: string): string[] {
  const ordered = [edPubA, edPubB].sort();
  const hash = sha256(utf8ToBytes(`gereh-safety:${ordered[0]}:${ordered[1]}`));
  return [
    SAFETY_EMOJIS[hash[0] % SAFETY_EMOJIS.length],
    SAFETY_EMOJIS[hash[1] % SAFETY_EMOJIS.length],
    SAFETY_EMOJIS[hash[2] % SAFETY_EMOJIS.length],
    SAFETY_EMOJIS[hash[3] % SAFETY_EMOJIS.length],
  ];
}

export function formatKeyShort(b64: string): string {
  const hex = bytesToHex(base64UrlToBytes(b64));
  return `${hex.slice(0, 8)}:${hex.slice(8, 16)}…${hex.slice(-8)}`.toUpperCase();
}

export function formatKeyBlocks(b64: string): string {
  const hex = bytesToHex(base64UrlToBytes(b64)).toUpperCase();
  return hex.match(/.{1,4}/g)?.join(' ') ?? hex;
}

// =====================================================
// Stage 2: Double Ratchet (Symmetric Chain + DH Step)
// =====================================================

function kdfRK(rootKey: Uint8Array, dhOut: Uint8Array): { rootKey: Uint8Array; chainKey: Uint8Array } {
  const okm = hkdf(sha256, dhOut, rootKey, INFO_RK_STEP, 64);
  return { rootKey: okm.slice(0, 32), chainKey: okm.slice(32, 64) };
}

function kdfCK(chainKey: Uint8Array): { nextChainKey: Uint8Array; messageKey: Uint8Array } {
  const nextChainKey = hkdf(sha256, chainKey, undefined, INFO_CK_NEXT, 32);
  const messageKey = hkdf(sha256, chainKey, undefined, INFO_MK_STEP, 32);
  return { nextChainKey, messageKey };
}

export function initDoubleRatchet(
  myIdentity: LocalIdentity,
  peerEdPub: string,
  peerX25519Pub: string
): DoubleRatchetState {
  const shared = x25519.getSharedSecret(
    base64UrlToBytes(myIdentity.x25519Private),
    base64UrlToBytes(peerX25519Pub)
  );
  const ordered = [myIdentity.ed25519Public, peerEdPub].sort();
  const salt = sha256(utf8ToBytes(`${ordered[0]}|${ordered[1]}`));
  const rootKey = hkdf(sha256, shared, salt, INFO_ROOT, 32);
  const chainA = hkdf(sha256, shared, salt, INFO_CHAIN_A, 32);
  const chainB = hkdf(sha256, shared, salt, INFO_CHAIN_B, 32);
  const amFirst = myIdentity.ed25519Public <= peerEdPub;

  return {
    rootKey: bytesToBase64Url(rootKey),
    sendChainKey: bytesToBase64Url(amFirst ? chainA : chainB),
    recvChainKey: bytesToBase64Url(amFirst ? chainB : chainA),
    dhSendPriv: myIdentity.x25519Private,
    dhSendPub: myIdentity.x25519Public,
    dhRecvPub: peerX25519Pub,
    sendCount: 0,
    recvCount: 0,
    prevSendCount: 0,
    skippedKeys: {},
  };
}

export function ratchetEncrypt(
  state: DoubleRatchetState,
  plaintext: Uint8Array,
  aad: Uint8Array
): {
  nextState: DoubleRatchetState;
  header: { dh: string; n: number; pn: number };
  nonce: string;
  ciphertext: string;
  messageKeyHexPreview: string;
} {
  const { nextChainKey, messageKey } = kdfCK(base64UrlToBytes(state.sendChainKey));
  const nonce = randomBytes(12);
  const ct = chacha20poly1305(messageKey, nonce, aad).encrypt(plaintext);
  const n = state.sendCount;

  const nextState: DoubleRatchetState = {
    ...state,
    sendChainKey: bytesToBase64Url(nextChainKey),
    sendCount: n + 1,
    skippedKeys: { ...state.skippedKeys },
  };

  return {
    nextState,
    header: { dh: state.dhSendPub, n, pn: state.prevSendCount },
    nonce: bytesToBase64Url(nonce),
    ciphertext: bytesToBase64Url(ct),
    messageKeyHexPreview: bytesToHex(messageKey, 8),
  };
}

function skipMessageKeys(state: DoubleRatchetState, until: number): DoubleRatchetState {
  if (until - state.recvCount > 64) {
    throw new Error('Too many skipped messages in ratchet chain');
  }
  let recvChainKey = base64UrlToBytes(state.recvChainKey);
  let recvCount = state.recvCount;
  const skippedKeys = { ...state.skippedKeys };

  while (recvCount < until) {
    const step = kdfCK(recvChainKey);
    skippedKeys[`${state.dhRecvPub}:${recvCount}`] = bytesToBase64Url(step.messageKey);
    recvChainKey = step.nextChainKey;
    recvCount += 1;
  }

  return {
    ...state,
    recvChainKey: bytesToBase64Url(recvChainKey),
    recvCount,
    skippedKeys,
  };
}

function advanceSendDhRatchet(state: DoubleRatchetState): DoubleRatchetState {
  const prevSendCount = state.sendCount;
  const newDhPriv = x25519.utils.randomSecretKey();
  const newDhPub = x25519.getPublicKey(newDhPriv);
  const dhSend = x25519.getSharedSecret(newDhPriv, base64UrlToBytes(state.dhRecvPub));
  const sendStep = kdfRK(base64UrlToBytes(state.rootKey), dhSend);

  return {
    ...state,
    rootKey: bytesToBase64Url(sendStep.rootKey),
    sendChainKey: bytesToBase64Url(sendStep.chainKey),
    dhSendPriv: bytesToBase64Url(newDhPriv),
    dhSendPub: bytesToBase64Url(newDhPub),
    sendCount: 0,
    prevSendCount,
    skippedKeys: { ...state.skippedKeys },
  };
}

function performDhRatchet(state: DoubleRatchetState, remoteDhPub: string): DoubleRatchetState {
  const prevSendCount = state.sendCount;
  const dhRecv = x25519.getSharedSecret(
    base64UrlToBytes(state.dhSendPriv),
    base64UrlToBytes(remoteDhPub)
  );
  const recvStep = kdfRK(base64UrlToBytes(state.rootKey), dhRecv);

  const newDhPriv = x25519.utils.randomSecretKey();
  const newDhPub = x25519.getPublicKey(newDhPriv);
  const dhSend = x25519.getSharedSecret(newDhPriv, base64UrlToBytes(remoteDhPub));
  const sendStep = kdfRK(recvStep.rootKey, dhSend);

  return {
    rootKey: bytesToBase64Url(sendStep.rootKey),
    sendChainKey: bytesToBase64Url(sendStep.chainKey),
    recvChainKey: bytesToBase64Url(recvStep.chainKey),
    dhSendPriv: bytesToBase64Url(newDhPriv),
    dhSendPub: bytesToBase64Url(newDhPub),
    dhRecvPub: remoteDhPub,
    sendCount: 0,
    recvCount: 0,
    prevSendCount,
    skippedKeys: { ...state.skippedKeys },
  };
}

export function ratchetDecrypt(
  state: DoubleRatchetState,
  header: { dh: string; n: number; pn: number },
  nonceB64: string,
  ciphertextB64: string,
  aad: Uint8Array
): { nextState: DoubleRatchetState; plaintext: Uint8Array } {
  const skipId = `${header.dh}:${header.n}`;
  const nonce = base64UrlToBytes(nonceB64);
  const ct = base64UrlToBytes(ciphertextB64);

  if (state.skippedKeys[skipId]) {
    const mk = base64UrlToBytes(state.skippedKeys[skipId]);
    const pt = chacha20poly1305(mk, nonce, aad).decrypt(ct);
    const skippedKeys = { ...state.skippedKeys };
    delete skippedKeys[skipId];
    return { nextState: { ...state, skippedKeys }, plaintext: pt };
  }

  let working: DoubleRatchetState = { ...state, skippedKeys: { ...state.skippedKeys } };
  if (header.dh !== working.dhRecvPub) {
    working = skipMessageKeys(working, header.pn);
    working = performDhRatchet(working, header.dh);
  }
  working = skipMessageKeys(working, header.n);

  const { nextChainKey, messageKey } = kdfCK(base64UrlToBytes(working.recvChainKey));
  const pt = chacha20poly1305(messageKey, nonce, aad).decrypt(ct);

  return {
    nextState: {
      ...working,
      recvChainKey: bytesToBase64Url(nextChainKey),
      recvCount: working.recvCount + 1,
    },
    plaintext: pt,
  };
}

// =====================================================
// Media Chunking Helper (Stage 5)
// =====================================================

interface WireMediaPayload {
  kind: MediaAttachment['kind'];
  name: string;
  mimeType: string;
  sizeBytes: number;
  chunkSize: number;
  sha256Hex: string;
  chunks: string[]; // chunked utf8 dataUrl slices split at MEDIA_CHUNK_SIZE
  width?: number;
  height?: number;
  durationSec?: number;
  waveform?: number[];
  syntheticTone?: boolean;
}

export function packMediaToChunks(media: MediaAttachment): WireMediaPayload {
  const raw = utf8ToBytes(media.dataUrl);
  const chunkSize = media.chunkSize || MEDIA_CHUNK_SIZE;
  const pieces = splitIntoChunks(raw, chunkSize);
  const hashHex = media.sha256Hex || bytesToHex(sha256(raw));
  return {
    kind: media.kind,
    name: media.name,
    mimeType: media.mimeType,
    sizeBytes: media.sizeBytes,
    chunkSize,
    sha256Hex: hashHex,
    chunks: pieces.map(bytesToBase64Url),
    width: media.width,
    height: media.height,
    durationSec: media.durationSec,
    waveform: media.waveform,
    syntheticTone: media.syntheticTone,
  };
}

export function unpackMediaFromChunks(payload: WireMediaPayload): MediaAttachment | null {
  const pieces = payload.chunks.map(base64UrlToBytes);
  const full = joinChunks(pieces);
  const computed = bytesToHex(sha256(full));
  if (computed !== payload.sha256Hex) {
    return null;
  }
  return {
    kind: payload.kind,
    name: payload.name,
    mimeType: payload.mimeType,
    sizeBytes: payload.sizeBytes,
    chunkCount: pieces.length,
    chunkSize: payload.chunkSize,
    sha256Hex: payload.sha256Hex,
    dataUrl: bytesToUtf8(full),
    width: payload.width,
    height: payload.height,
    durationSec: payload.durationSec,
    waveform: payload.waveform,
    syntheticTone: payload.syntheticTone,
  };
}

export function computeDataUrlHash(dataUrl: string): { sha256Hex: string; chunkCount: number } {
  const raw = utf8ToBytes(dataUrl);
  return {
    sha256Hex: bytesToHex(sha256(raw)),
    chunkCount: Math.max(1, Math.ceil(raw.length / MEDIA_CHUNK_SIZE)),
  };
}

// =====================================================
// Wire Packet Encoding (`GEREH1:...`)
// =====================================================

export function encodeWirePacket(env: SealedEnvelopeWire): string {
  return WIRE_PREFIX + bytesToBase64Url(utf8ToBytes(JSON.stringify(env)));
}

export function decodeWirePacket(wire: string): SealedEnvelopeWire | null {
  try {
    const clean = wire.trim();
    const body = clean.startsWith(WIRE_PREFIX) ? clean.slice(WIRE_PREFIX.length) : clean;
    const parsed = JSON.parse(bytesToUtf8(base64UrlToBytes(body))) as SealedEnvelopeWire;
    if (
      parsed.v !== 1 ||
      (parsed.t !== 'dm' && parsed.t !== 'group' && parsed.t !== 'channel') ||
      typeof parsed.id !== 'string' ||
      typeof parsed.mb !== 'string' ||
      typeof parsed.n !== 'string' ||
      typeof parsed.ct !== 'string'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

// =====================================================
// Stage 1 & 2: Sealed Sender Direct Message
// =====================================================

interface DirectBodyContent {
  msgId: string;
  ts: number;
  text: string;
  replyTo?: MessageReplyRef;
  media?: WireMediaPayload;
}

interface SealedInnerCertificate {
  senderEdPub: string;
  senderName: string;
  dh: string;
  n: number;
  pn: number;
  inNonce: string;
  inCt: string;
  sig: string; // Ed25519 signature over canonical metadata + inner ciphertext
}

function buildDirectSigInput(
  envId: string,
  mailboxTag: string,
  dh: string,
  n: number,
  pn: number,
  inNonce: string,
  inCt: string
): Uint8Array {
  return utf8ToBytes(`gereh-dm-sig:${envId}:${mailboxTag}:${dh}:${n}:${pn}:${inNonce}:${inCt}`);
}

export function sealDirectMessage(params: {
  sender: LocalIdentity;
  recipientX25519Pub: string;
  ratchet: DoubleRatchetState;
  msgId: string;
  timestamp: number;
  text: string;
  replyTo?: MessageReplyRef;
  media?: MediaAttachment;
  transport: TransportMode;
  rotateDhBeforeSend?: boolean;
}): {
  wirePacket: string;
  envelope: SealedEnvelopeWire;
  nextRatchet: DoubleRatchetState;
  proof: EnvelopeProof;
  messageKeyHexPreview: string;
} {
  const { sender, recipientX25519Pub, msgId, timestamp, text, replyTo, media, transport } = params;
  const workingRatchet = params.rotateDhBeforeSend
    ? advanceSendDhRatchet(params.ratchet)
    : params.ratchet;

  const envId = bytesToHex(randomBytes(12));
  const mailboxTag = deriveMailboxTag(recipientX25519Pub);
  const packedMedia = media ? packMediaToChunks(media) : undefined;
  const body: DirectBodyContent = { msgId, ts: timestamp, text, replyTo, media: packedMedia };
  const bodyBytes = utf8ToBytes(JSON.stringify(body));

  const innerAad = utf8ToBytes(`dm-in:${envId}:${mailboxTag}`);
  const encrypted = ratchetEncrypt(workingRatchet, bodyBytes, innerAad);

  const sigInput = buildDirectSigInput(
    envId,
    mailboxTag,
    encrypted.header.dh,
    encrypted.header.n,
    encrypted.header.pn,
    encrypted.nonce,
    encrypted.ciphertext
  );
  const sig = ed25519.sign(sigInput, base64UrlToBytes(sender.ed25519Private));

  const innerCert: SealedInnerCertificate = {
    senderEdPub: sender.ed25519Public,
    senderName: sender.displayName,
    dh: encrypted.header.dh,
    n: encrypted.header.n,
    pn: encrypted.header.pn,
    inNonce: encrypted.nonce,
    inCt: encrypted.ciphertext,
    sig: bytesToBase64Url(sig),
  };

  // Outer Sealed Sender encryption using a fresh single-use ephemeral X25519 keypair
  const ephPriv = x25519.utils.randomSecretKey();
  const ephPub = x25519.getPublicKey(ephPriv);
  const ephShared = x25519.getSharedSecret(ephPriv, base64UrlToBytes(recipientX25519Pub));
  const sealKey = hkdf(sha256, ephShared, ephPub, INFO_SEALED, 32);
  const outerNonce = randomBytes(12);
  const outerAad = utf8ToBytes(`dm-out:${envId}:${mailboxTag}:${bytesToBase64Url(ephPub)}`);
  const outerCt = chacha20poly1305(sealKey, outerNonce, outerAad).encrypt(
    utf8ToBytes(JSON.stringify(innerCert))
  );

  const envelope: SealedEnvelopeWire = {
    v: 1,
    t: 'dm',
    id: envId,
    mb: mailboxTag,
    ep: bytesToBase64Url(ephPub),
    n: bytesToBase64Url(outerNonce),
    ct: bytesToBase64Url(outerCt),
  };
  const wirePacket = encodeWirePacket(envelope);

  const proof: EnvelopeProof = {
    wirePacket,
    protocol: 'sealed-double-ratchet',
    cipher: 'ChaCha20-Poly1305',
    envelopeId: envId,
    mailboxTag,
    ephemeralPubHex: bytesToHex(ephPub, 16),
    nonceHex: bytesToHex(outerNonce),
    ciphertextPreviewHex: bytesToHex(outerCt, 48),
    totalBytes: outerCt.length,
    ratchetIndex: encrypted.header.n,
    dhPubShort: bytesToHex(base64UrlToBytes(encrypted.header.dh), 6),
    signatureShort: bytesToHex(sig, 10),
    signatureVerified: true,
    transportUsed: transport,
    sealedSenderHidden: true,
    chunkCount: packedMedia?.chunks.length,
  };

  return {
    wirePacket,
    envelope,
    nextRatchet: encrypted.nextState,
    proof,
    messageKeyHexPreview: encrypted.messageKeyHexPreview,
  };
}

export function unsealDirectMessage(params: {
  recipient: LocalIdentity;
  wireOrEnvelope: string | SealedEnvelopeWire;
  contacts: Contact[];
  seenEnvelopeIds: Set<string>;
  transport: TransportMode;
}): UnsealResult<{
  envelopeId: string;
  contact: Contact;
  nextRatchet: DoubleRatchetState;
  msgId: string;
  timestamp: number;
  text: string;
  replyTo?: MessageReplyRef;
  media?: MediaAttachment;
  proof: EnvelopeProof;
}> {
  const { recipient, wireOrEnvelope, contacts, seenEnvelopeIds, transport } = params;
  const envelope =
    typeof wireOrEnvelope === 'string' ? decodeWirePacket(wireOrEnvelope) : wireOrEnvelope;
  if (!envelope || envelope.t !== 'dm' || !envelope.ep) {
    return { ok: false, code: 'INVALID_FORMAT', reason: 'ساختار بسته رمزشده معتبر نیست.' };
  }

  // Protection 1: Replay Attack Rejection
  if (seenEnvelopeIds.has(envelope.id)) {
    return {
      ok: false,
      code: 'REPLAY_ATTACK',
      reason: `بسته تکراری (شناسه ${envelope.id.slice(0, 8)}…) شناسایی و دور ریخته شد.`,
    };
  }

  // Protection 2: Outer Sealed Sender AEAD Authentication (ChaCha20-Poly1305)
  let innerCert: SealedInnerCertificate;
  let outerCtBytes: Uint8Array;
  let ephPubBytes: Uint8Array;
  let outerNonceBytes: Uint8Array;
  try {
    ephPubBytes = base64UrlToBytes(envelope.ep);
    outerNonceBytes = base64UrlToBytes(envelope.n);
    outerCtBytes = base64UrlToBytes(envelope.ct);
    const ephShared = x25519.getSharedSecret(base64UrlToBytes(recipient.x25519Private), ephPubBytes);
    const sealKey = hkdf(sha256, ephShared, ephPubBytes, INFO_SEALED, 32);
    const outerAad = utf8ToBytes(`dm-out:${envelope.id}:${envelope.mb}:${envelope.ep}`);
    const innerBytes = chacha20poly1305(sealKey, outerNonceBytes, outerAad).decrypt(outerCtBytes);
    innerCert = JSON.parse(bytesToUtf8(innerBytes)) as SealedInnerCertificate;
  } catch {
    return {
      ok: false,
      code: 'TAMPERED_ENVELOPE',
      reason: 'برچسب احراز هویت ChaCha20-Poly1305 نامعتبر است؛ پیام دست‌کاری شده یا برای این کلید نیست.',
    };
  }

  // Protection 3: Reject Unknown Sender (sender identity revealed only inside sealed layer)
  const contact = contacts.find((c) => c.ed25519Public === innerCert.senderEdPub);
  if (!contact) {
    return {
      ok: false,
      code: 'UNKNOWN_SENDER',
      reason: 'فرستنده در فهرست مخاطبان تأییدشده شما نیست؛ بسته بدون نمایش دور ریخته شد.',
    };
  }

  // Verify Ed25519 signature of sender
  try {
    const sigInput = buildDirectSigInput(
      envelope.id,
      envelope.mb,
      innerCert.dh,
      innerCert.n,
      innerCert.pn,
      innerCert.inNonce,
      innerCert.inCt
    );
    const sigValid = ed25519.verify(
      base64UrlToBytes(innerCert.sig),
      sigInput,
      base64UrlToBytes(contact.ed25519Public)
    );
    if (!sigValid) {
      return {
        ok: false,
        code: 'TAMPERED_SIGNATURE',
        reason: 'امضای دیجیتال Ed25519 فرستنده با محتوا مطابقت ندارد.',
      };
    }
  } catch {
    return {
      ok: false,
      code: 'TAMPERED_SIGNATURE',
      reason: 'خطا در بررسی امضای دیجیتال Ed25519.',
    };
  }

  // Inner Double Ratchet Decryption
  let nextRatchet: DoubleRatchetState;
  let body: DirectBodyContent;
  try {
    const innerAad = utf8ToBytes(`dm-in:${envelope.id}:${envelope.mb}`);
    const decrypted = ratchetDecrypt(
      contact.ratchet,
      { dh: innerCert.dh, n: innerCert.n, pn: innerCert.pn },
      innerCert.inNonce,
      innerCert.inCt,
      innerAad
    );
    nextRatchet = decrypted.nextState;
    body = JSON.parse(bytesToUtf8(decrypted.plaintext)) as DirectBodyContent;
  } catch {
    return {
      ok: false,
      code: 'RATCHET_DECRYPT_FAILED',
      reason: 'رمزگشایی لایه Double Ratchet ناموفق بود (کلید زنجیره‌ای هم‌تراز نیست یا پیام دست‌کاری شده).',
    };
  }

  // Optional Media Reassembly & Integrity Verification
  let media: MediaAttachment | undefined;
  if (body.media) {
    const unpacked = unpackMediaFromChunks(body.media);
    if (!unpacked) {
      return {
        ok: false,
        code: 'MEDIA_HASH_MISMATCH',
        reason: 'هش SHA-256 قطعات فایل رسانه با مقدار اصلی هم‌خوان نیست.',
      };
    }
    media = unpacked;
  }

  const wirePacket =
    typeof wireOrEnvelope === 'string' ? wireOrEnvelope.trim() : encodeWirePacket(envelope);

  const proof: EnvelopeProof = {
    wirePacket,
    protocol: 'sealed-double-ratchet',
    cipher: 'ChaCha20-Poly1305',
    envelopeId: envelope.id,
    mailboxTag: envelope.mb,
    ephemeralPubHex: bytesToHex(ephPubBytes, 16),
    nonceHex: bytesToHex(outerNonceBytes),
    ciphertextPreviewHex: bytesToHex(outerCtBytes, 48),
    totalBytes: outerCtBytes.length,
    ratchetIndex: innerCert.n,
    dhPubShort: bytesToHex(base64UrlToBytes(innerCert.dh), 6),
    signatureShort: bytesToHex(base64UrlToBytes(innerCert.sig), 10),
    signatureVerified: true,
    transportUsed: transport,
    sealedSenderHidden: true,
    chunkCount: media?.chunkCount,
  };

  return {
    ok: true,
    data: {
      envelopeId: envelope.id,
      contact,
      nextRatchet,
      msgId: body.msgId,
      timestamp: body.ts,
      text: body.text,
      replyTo: body.replyTo,
      media,
      proof,
    },
  };
}

// =====================================================
// Stage 3: Groups with Sender Keys
// =====================================================

export function createSenderKey(rotatedByName: string, version = 1): SenderKeyState {
  const raw = randomBytes(32);
  return {
    keyId: bytesToHex(randomBytes(6)),
    version,
    chainKey: bytesToBase64Url(raw),
    iteration: 0,
    createdAt: Date.now(),
    rotatedBy: rotatedByName,
  };
}

function deriveGroupMessageKey(senderKey: SenderKeyState, iteration: number): Uint8Array {
  const salt = utf8ToBytes(`${senderKey.keyId}:v${senderKey.version}:${iteration}`);
  return hkdf(sha256, base64UrlToBytes(senderKey.chainKey), salt, INFO_GROUP, 32);
}

interface GroupInnerPayload {
  groupId: string;
  keyId: string;
  version: number;
  iteration: number;
  senderId: string;
  senderEdPub: string;
  senderName: string;
  senderColor: string;
  msgId: string;
  ts: number;
  text: string;
  replyTo?: MessageReplyRef;
  media?: WireMediaPayload;
  sig: string;
}

export function sealGroupMessage(params: {
  groupId: string;
  senderKey: SenderKeyState;
  sender: LocalIdentity;
  msgId: string;
  timestamp: number;
  text: string;
  replyTo?: MessageReplyRef;
  media?: MediaAttachment;
  transport: TransportMode;
}): {
  wirePacket: string;
  envelope: SealedEnvelopeWire;
  nextSenderKey: SenderKeyState;
  proof: EnvelopeProof;
} {
  const { groupId, senderKey, sender, msgId, timestamp, text, replyTo, media, transport } = params;
  const iteration = senderKey.iteration + 1;
  const msgKey = deriveGroupMessageKey(senderKey, iteration);
  const envId = bytesToHex(randomBytes(12));
  const mailboxTag = deriveMailboxTag(`group:${groupId}`);
  const packedMedia = media ? packMediaToChunks(media) : undefined;

  const sigBytes = ed25519.sign(
    utf8ToBytes(`gereh-grp:${groupId}:${senderKey.keyId}:${iteration}:${msgId}:${timestamp}:${text}`),
    base64UrlToBytes(sender.ed25519Private)
  );

  const inner: GroupInnerPayload = {
    groupId,
    keyId: senderKey.keyId,
    version: senderKey.version,
    iteration,
    senderId: sender.id,
    senderEdPub: sender.ed25519Public,
    senderName: sender.displayName,
    senderColor: sender.avatarColor,
    msgId,
    ts: timestamp,
    text,
    replyTo,
    media: packedMedia,
    sig: bytesToBase64Url(sigBytes),
  };

  const nonce = randomBytes(12);
  const aad = utf8ToBytes(`grp:${envId}:${mailboxTag}:${senderKey.keyId}:${senderKey.version}:${iteration}`);
  const headerPrefix = utf8ToBytes(`${senderKey.keyId}:${senderKey.version}:${iteration}|`);
  const ctBody = chacha20poly1305(msgKey, nonce, aad).encrypt(utf8ToBytes(JSON.stringify(inner)));
  const combined = concatBytes(headerPrefix, ctBody);

  const envelope: SealedEnvelopeWire = {
    v: 1,
    t: 'group',
    id: envId,
    mb: mailboxTag,
    n: bytesToBase64Url(nonce),
    ct: bytesToBase64Url(combined),
  };
  const wirePacket = encodeWirePacket(envelope);

  return {
    wirePacket,
    envelope,
    nextSenderKey: { ...senderKey, iteration },
    proof: {
      wirePacket,
      protocol: 'sender-key-v1',
      cipher: 'ChaCha20-Poly1305',
      envelopeId: envId,
      mailboxTag,
      nonceHex: bytesToHex(nonce),
      ciphertextPreviewHex: bytesToHex(ctBody, 48),
      totalBytes: ctBody.length,
      senderKeyVersion: senderKey.version,
      senderKeyIteration: iteration,
      signatureShort: bytesToHex(sigBytes, 10),
      signatureVerified: true,
      transportUsed: transport,
      sealedSenderHidden: true,
      chunkCount: packedMedia?.chunks.length,
    },
  };
}

export function unsealGroupMessage(params: {
  groupId: string;
  senderKey: SenderKeyState;
  wireOrEnvelope: string | SealedEnvelopeWire;
  seenEnvelopeIds: Set<string>;
  transport: TransportMode;
}): UnsealResult<{
  envelopeId: string;
  senderId: string;
  senderName: string;
  senderColor: string;
  msgId: string;
  timestamp: number;
  text: string;
  replyTo?: MessageReplyRef;
  media?: MediaAttachment;
  nextSenderKey: SenderKeyState;
  proof: EnvelopeProof;
}> {
  const { groupId, senderKey, wireOrEnvelope, seenEnvelopeIds, transport } = params;
  const envelope =
    typeof wireOrEnvelope === 'string' ? decodeWirePacket(wireOrEnvelope) : wireOrEnvelope;
  if (!envelope || envelope.t !== 'group') {
    return { ok: false, code: 'INVALID_FORMAT', reason: 'بسته گروهی معتبر نیست.' };
  }
  if (seenEnvelopeIds.has(envelope.id)) {
    return { ok: false, code: 'REPLAY_ATTACK', reason: 'پیام گروهی تکراری دور ریخته شد.' };
  }

  try {
    const combined = base64UrlToBytes(envelope.ct);
    const sepIdx = combined.indexOf(124); // '|'
    if (sepIdx === -1) {
      return { ok: false, code: 'INVALID_FORMAT', reason: 'سرآیند کلید گروهی یافت نشد.' };
    }
    const meta = bytesToUtf8(combined.subarray(0, sepIdx));
    const [keyId, verStr, iterStr] = meta.split(':');
    const version = Number(verStr);
    const iteration = Number(iterStr);
    if (keyId !== senderKey.keyId || version !== senderKey.version) {
      return {
        ok: false,
        code: 'WRONG_GROUP_KEY',
        reason: `نسخه کلید گروهی (${keyId}/v${version}) با کلید فعلی شما (${senderKey.keyId}/v${senderKey.version}) هم‌خوان نیست.`,
      };
    }

    const ctBody = combined.subarray(sepIdx + 1);
    const msgKey = deriveGroupMessageKey(senderKey, iteration);
    const nonce = base64UrlToBytes(envelope.n);
    const aad = utf8ToBytes(`grp:${envelope.id}:${envelope.mb}:${keyId}:${version}:${iteration}`);
    const inner = JSON.parse(
      bytesToUtf8(chacha20poly1305(msgKey, nonce, aad).decrypt(ctBody))
    ) as GroupInnerPayload;

    const sigValid = ed25519.verify(
      base64UrlToBytes(inner.sig),
      utf8ToBytes(`gereh-grp:${groupId}:${keyId}:${iteration}:${inner.msgId}:${inner.ts}:${inner.text}`),
      base64UrlToBytes(inner.senderEdPub)
    );
    if (!sigValid) {
      return { ok: false, code: 'TAMPERED_SIGNATURE', reason: 'امضای فرستنده گروه معتبر نیست.' };
    }

    let media: MediaAttachment | undefined;
    if (inner.media) {
      const unpacked = unpackMediaFromChunks(inner.media);
      if (!unpacked) {
        return { ok: false, code: 'MEDIA_HASH_MISMATCH', reason: 'قطعات رسانه گروه دست‌کاری شده‌اند.' };
      }
      media = unpacked;
    }

    const wirePacket =
      typeof wireOrEnvelope === 'string' ? wireOrEnvelope.trim() : encodeWirePacket(envelope);

    return {
      ok: true,
      data: {
        envelopeId: envelope.id,
        senderId: inner.senderId,
        senderName: inner.senderName,
        senderColor: inner.senderColor,
        msgId: inner.msgId,
        timestamp: inner.ts,
        text: inner.text,
        replyTo: inner.replyTo,
        media,
        nextSenderKey: {
          ...senderKey,
          iteration: Math.max(senderKey.iteration, iteration),
        },
        proof: {
          wirePacket,
          protocol: 'sender-key-v1',
          cipher: 'ChaCha20-Poly1305',
          envelopeId: envelope.id,
          mailboxTag: envelope.mb,
          nonceHex: bytesToHex(nonce),
          ciphertextPreviewHex: bytesToHex(ctBody, 48),
          totalBytes: ctBody.length,
          senderKeyVersion: version,
          senderKeyIteration: iteration,
          signatureShort: bytesToHex(base64UrlToBytes(inner.sig), 10),
          signatureVerified: true,
          transportUsed: transport,
          sealedSenderHidden: true,
          chunkCount: media?.chunkCount,
        },
      },
    };
  } catch {
    return {
      ok: false,
      code: 'WRONG_GROUP_KEY',
      reason: 'کلید گروهی (Sender Key) نامعتبر یا بسته دست‌کاری شده است.',
    };
  }
}

// =====================================================
// Stage 4: Signed Channels (Ed25519 Publisher Broadcast)
// =====================================================

export function createChannelKeyPair(): { channelId: string; publicKey: string; privateKey: string } {
  const priv = ed25519.utils.randomSecretKey();
  const pub = ed25519.getPublicKey(priv);
  const pubB64 = bytesToBase64Url(pub);
  return {
    channelId: `ch-${deriveFingerprint(pubB64)}`,
    publicKey: pubB64,
    privateKey: bytesToBase64Url(priv),
  };
}

interface ChannelPostPayload {
  channelId: string;
  msgId: string;
  ts: number;
  text: string;
  senderName?: string;
  media?: WireMediaPayload;
}

export function signChannelPost(params: {
  channelId: string;
  channelPubKey: string;
  channelPrivKey: string;
  msgId: string;
  timestamp: number;
  text: string;
  senderName?: string;
  media?: MediaAttachment;
  transport: TransportMode;
}): { wirePacket: string; envelope: SealedEnvelopeWire; proof: EnvelopeProof } {
  const { channelId, channelPubKey, channelPrivKey, msgId, timestamp, text, senderName, media, transport } = params;
  const envId = bytesToHex(randomBytes(12));
  const mailboxTag = deriveMailboxTag(`channel:${channelId}`);
  const packedMedia = media ? packMediaToChunks(media) : undefined;
  const body: ChannelPostPayload = { channelId, msgId, ts: timestamp, text, senderName, media: packedMedia };
  const bodyBytes = utf8ToBytes(JSON.stringify(body));
  const bodyB64 = bytesToBase64Url(bodyBytes);
  const nonce = randomBytes(12);
  const nonceB64 = bytesToBase64Url(nonce);

  const canonical = utf8ToBytes(`gereh-ch:${envId}:${mailboxTag}:${nonceB64}:${bodyB64}`);
  const sig = ed25519.sign(canonical, base64UrlToBytes(channelPrivKey));

  const envelope: SealedEnvelopeWire = {
    v: 1,
    t: 'channel',
    id: envId,
    mb: mailboxTag,
    n: nonceB64,
    ct: bodyB64,
    pk: channelPubKey,
    sig: bytesToBase64Url(sig),
  };
  const wirePacket = encodeWirePacket(envelope);

  return {
    wirePacket,
    envelope,
    proof: {
      wirePacket,
      protocol: 'ed25519-broadcast',
      cipher: 'Ed25519',
      envelopeId: envId,
      mailboxTag,
      nonceHex: bytesToHex(nonce),
      ciphertextPreviewHex: bytesToHex(sig) + bytesToHex(bodyBytes, 24),
      totalBytes: bodyBytes.length,
      signatureShort: bytesToHex(sig, 10),
      signatureVerified: true,
      transportUsed: transport,
      sealedSenderHidden: false,
      chunkCount: packedMedia?.chunks.length,
    },
  };
}

export function verifyChannelPost(params: {
  expectedPubKey: string;
  allowedPubKeys?: string[];
  allowAnySigner?: boolean;
  wireOrEnvelope: string | SealedEnvelopeWire;
  seenEnvelopeIds: Set<string>;
  transport: TransportMode;
}): UnsealResult<{
  envelopeId: string;
  channelId: string;
  msgId: string;
  timestamp: number;
  text: string;
  senderPubKey: string;
  senderName?: string;
  isOfficialPublisher: boolean;
  media?: MediaAttachment;
  proof: EnvelopeProof;
}> {
  const { expectedPubKey, allowedPubKeys, allowAnySigner, wireOrEnvelope, seenEnvelopeIds, transport } = params;
  const envelope =
    typeof wireOrEnvelope === 'string' ? decodeWirePacket(wireOrEnvelope) : wireOrEnvelope;
  if (!envelope || envelope.t !== 'channel' || !envelope.pk || !envelope.sig) {
    return { ok: false, code: 'INVALID_FORMAT', reason: 'قالب پیام کانال معتبر نیست.' };
  }
  if (seenEnvelopeIds.has(envelope.id)) {
    return { ok: false, code: 'REPLAY_ATTACK', reason: 'پست کانال تکراری دور ریخته شد.' };
  }
  const isOfficialPublisher = envelope.pk === expectedPubKey;
  const isAllowedAdmin = Boolean(allowedPubKeys?.includes(envelope.pk));
  if (!isOfficialPublisher && !isAllowedAdmin && !allowAnySigner) {
    return {
      ok: false,
      code: 'TAMPERED_SIGNATURE',
      reason: 'کلید عمومی امضاکننده با کلید ناشر رسمی کانال مطابقت ندارد.',
    };
  }

  try {
    const canonical = utf8ToBytes(
      `gereh-ch:${envelope.id}:${envelope.mb}:${envelope.n}:${envelope.ct}`
    );
    const sigBytes = base64UrlToBytes(envelope.sig);
    const valid = ed25519.verify(sigBytes, canonical, base64UrlToBytes(envelope.pk));
    if (!valid) {
      return {
        ok: false,
        code: 'TAMPERED_SIGNATURE',
        reason: 'امضای دیجیتال Ed25519 ناشر کانال نامعتبر است؛ متن پست دست‌کاری شده است.',
      };
    }

    const bodyBytes = base64UrlToBytes(envelope.ct);
    const body = JSON.parse(bytesToUtf8(bodyBytes)) as ChannelPostPayload;

    let media: MediaAttachment | undefined;
    if (body.media) {
      const unpacked = unpackMediaFromChunks(body.media);
      if (!unpacked) {
        return { ok: false, code: 'MEDIA_HASH_MISMATCH', reason: 'قطعات رسانه کانال خراب یا دست‌کاری شده‌اند.' };
      }
      media = unpacked;
    }

    const wirePacket =
      typeof wireOrEnvelope === 'string' ? wireOrEnvelope.trim() : encodeWirePacket(envelope);

    return {
      ok: true,
      data: {
        envelopeId: envelope.id,
        channelId: body.channelId,
        msgId: body.msgId,
        timestamp: body.ts,
        text: body.text,
        senderPubKey: envelope.pk,
        senderName: body.senderName,
        isOfficialPublisher,
        media,
        proof: {
          wirePacket,
          protocol: 'ed25519-broadcast',
          cipher: 'Ed25519',
          envelopeId: envelope.id,
          mailboxTag: envelope.mb,
          nonceHex: bytesToHex(base64UrlToBytes(envelope.n)),
          ciphertextPreviewHex: bytesToHex(sigBytes) + bytesToHex(bodyBytes, 24),
          totalBytes: bodyBytes.length,
          signatureShort: bytesToHex(sigBytes, 10),
          signatureVerified: true,
          transportUsed: transport,
          sealedSenderHidden: false,
          chunkCount: media?.chunkCount,
        },
      },
    };
  } catch {
    return { ok: false, code: 'TAMPERED_SIGNATURE', reason: 'خطا در اعتبارسنجی امضای پست کانال.' };
  }
}

export function sealLocalNoteProof(text: string, media?: MediaAttachment): EnvelopeProof {
  const key = randomBytes(32);
  const nonce = randomBytes(12);
  const raw = utf8ToBytes(text || media?.name || 'note');
  const ct = chacha20poly1305(key, nonce).encrypt(raw);
  const id = bytesToHex(randomBytes(10));
  return {
    wirePacket: `${WIRE_PREFIX}LOCAL-VAULT-${id}`,
    protocol: 'local-vault',
    cipher: 'ChaCha20-Poly1305',
    envelopeId: id,
    mailboxTag: 'on-device-only',
    nonceHex: bytesToHex(nonce),
    ciphertextPreviewHex: bytesToHex(ct, 40),
    totalBytes: ct.length,
    transportUsed: 'manual',
    sealedSenderHidden: true,
    chunkCount: media?.chunkCount,
  };
}
