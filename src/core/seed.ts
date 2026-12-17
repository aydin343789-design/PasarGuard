import {
  createChannelKeyPair,
  sealLocalNoteProof,
  signChannelPost,
} from './crypto';
import { bytesToHex, randomBytes } from './encoding';
import { DEFAULT_RELAYS } from './transport';
import type {
  AppSettings,
  Chat,
  ChatMessage,
  GerehAppState,
  LocalIdentity,
  MessageMediaKind,
} from './types';

export const OFFICIAL_PUBLIC_TITLE = 'کانال عمومی گره';
export const OFFICIAL_NEWS_TITLE = 'کانال رسمی گره';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  textSize: 14,
  wallpaper: 'gereh',
  readReceipts: true,
  typingIndicator: true,
  notifications: true,
  notificationPreview: true,
  autoLockMinutes: 0,
  mediaAutoDownload: true,
  nearbyDiscovery: true,
  relayAutoRetry: true,
  compactChats: false,
  archiveKeepMedia: true,
};

const CURRENT_MIGRATIONS = [
  'v2-owned-channel',
  'v2-public-relay',
  'v2-online',
  'v3-owner-channels',
  'v4-peer-communities',
  'v5-simplified',
  'v6-only-two-channels-no-arash',
];

function createOfficialChannelBundle(
  identity: LocalIdentity,
  kind: 'public' | 'official',
  timestamp: number,
  isOwner: boolean
): { chat: Chat; message: ChatMessage; envelopeId: string } {
  const keys = createChannelKeyPair();
  const isPublic = kind === 'public';
  const title = isPublic ? OFFICIAL_PUBLIC_TITLE : OFFICIAL_NEWS_TITLE;
  const handle = isPublic ? 'gereh_public' : 'gereh_official';
  const description = isPublic
    ? 'کانال عمومی برای گفتگوی مخاطبان گره. مدیریت و تنظیمات فقط در اختیار مالک و مدیران منتخب است.'
    : 'کانال رسمی اطلاع‌رسانی گره. فقط مالک و مدیران منتخب می‌توانند پیام منتشر کنند.';
  const text = isPublic
    ? `به ${OFFICIAL_PUBLIC_TITLE} خوش آمدید.\n\nاینجا فضای گفتگوی عمومی همه مخاطبان است. برای دعوت دیگران، از بخش «مدیریت کانال» لینک کوتاه را کپی و ارسال کنید.`
    : `به ${OFFICIAL_NEWS_TITLE} خوش آمدید.\n\nاطلاعیه‌ها و پیام‌های مهم فقط توسط ${identity.displayName} (مالک) و مدیران منتخب در این کانال منتشر می‌شود.`;

  const signed = signChannelPost({
    channelId: keys.channelId,
    channelPubKey: keys.publicKey,
    channelPrivKey: keys.privateKey,
    msgId: `seed-${kind}-${bytesToHex(randomBytes(4))}`,
    timestamp,
    text,
    senderName: title,
    transport: 'relay',
  });

  const chat: Chat = {
    id: keys.channelId,
    kind: 'channel',
    title,
    channelHandle: handle,
    description,
    avatarColor: isPublic
      ? 'linear-gradient(135deg, #34c77b 0%, #1b9b8e 100%)'
      : 'linear-gradient(135deg, #3390ec 0%, #1c6cc0 100%)',
    avatarUrl: isPublic ? '/images/channel-public.jpg' : '/images/channel-announcement.jpg',
    channelId: keys.channelId,
    channelPubKey: keys.publicKey,
    // Only the owner's vault keeps the publisher private key. Every other
    // installation still gets the channel in its UI, but cannot publish as
    // the official owner.
    ...(isOwner ? { channelPrivKey: keys.privateKey } : {}),
    isOwner,
    pinned: true,
    channelRole: isPublic ? 'broadcast' : 'announcement',
    adminIds: [],
    channelSettings: {
      onlyAdminsPost: !isPublic,
      slowModeSeconds: 0,
      commentsEnabled: isPublic,
      signatureEnabled: true,
      notifySubscribers: true,
      publicDirectory: true,
    },
    estimatedSubscribers: 1,
    unreadCount: 0,
    lastMessageAt: timestamp,
  };

  const message: ChatMessage = {
    id: `seed-${kind}-msg-${bytesToHex(randomBytes(4))}`,
    chatId: keys.channelId,
    senderId: keys.channelId,
    senderName: title,
    outgoing: true,
    text,
    timestamp,
    status: 'delivered',
    transport: 'relay',
    views: 1,
    proof: signed.proof,
  };

  return { chat, message, envelopeId: signed.envelope.id };
}

export function buildInitialState(
  identity: LocalIdentity,
  options?: { isGuest?: boolean; isOwner?: boolean }
): GerehAppState {
  const now = Date.now();
  const seenEnvelopeIds: string[] = [];
  const chats: Chat[] = [];
  const messages: Record<string, ChatMessage[]> = {};

  // A fresh installation must not manufacture a new "official" channel and
  // mark itself as its owner. The owner is the installation that already has
  // the channel private keys in its encrypted vault; other devices join via
  // an invite and remain subscribers/members.
  // Both official channels are visible on every installation. Ownership is
  // not inferred from installation: only a vault explicitly carrying the
  // publisher private key may be marked as owner.
  const official = createOfficialChannelBundle(
    identity,
    'official',
    now - 1000 * 60 * 2,
    Boolean(options?.isOwner) && !options?.isGuest
  );
  const pub = createOfficialChannelBundle(
    identity,
    'public',
    now - 1000 * 60,
    Boolean(options?.isOwner) && !options?.isGuest
  );
  chats.push(pub.chat, official.chat);
  messages[pub.chat.id] = [pub.message];
  messages[official.chat.id] = [official.message];
  seenEnvelopeIds.push(pub.envelopeId, official.envelopeId);

  // Saved Messages (private on-device notepad — not a channel)
  const savedId = 'saved-local';
  const savedText = 'یادداشت‌های شخصی خود را اینجا نگه دارید. این پیام‌ها فقط روی دستگاه شما ذخیره می‌شوند.';
  chats.push({
    id: savedId,
    kind: 'saved',
    title: 'پیام‌های ذخیره‌شده',
    description: 'فضای شخصی روی همین دستگاه',
    avatarColor: 'linear-gradient(135deg, #4fa8f6 0%, #247bd7 100%)',
    avatarUrl: identity.avatarUrl,
    unreadCount: 0,
    lastMessageAt: now - 1000 * 60 * 10,
  });
  messages[savedId] = [
    {
      id: 'seed-saved-1',
      chatId: savedId,
      senderId: identity.id,
      senderName: 'پیام‌های ذخیره‌شده',
      outgoing: true,
      text: savedText,
      timestamp: now - 1000 * 60 * 10,
      status: 'delivered',
      transport: 'manual',
      proof: sealLocalNoteProof(savedText),
    },
  ];

  return {
    version: 1,
    migrations: [...CURRENT_MIGRATIONS],
    identity,
    contacts: [],
    chats,
    messages,
    seenEnvelopeIds,
    simPeers: {},
    relays: DEFAULT_RELAYS.map((r) => ({ ...r })),
    phoneBook: [],
    settings: { ...DEFAULT_APP_SETTINGS },
    transport: {
      online: true,
      nearbyEnabled: true,
      meshVolunteerEnabled: true,
      relayEnabled: true,
      internetPermissionGranted: true,
    },
    theme: 'light',
    passcodeEnabled: false,
    rejectedCount: {
      tampered: 0,
      unknownSender: 0,
      replayed: 0,
    },
  };
}

/**
 * Migrates previously saved vaults:
 * - Removes Arash, Maryam, demo group, and all legacy/extra channels.
 * - Keeps strictly the two owner channels: «کانال عمومی گره» and «کانال رسمی گره»
 *   (preserving any posts already written in them).
 * - Preserves real user-added contacts and real conversations.
 * - Places HiveMQ first so retained short invite links work across devices.
 */
export function upgradeStateIfNeeded(input: GerehAppState): GerehAppState {
  if (!input.identity) return input;
  const identity = input.identity;
  let state: GerehAppState = input;
  const applied = new Set(state.migrations || []);

  if (!applied.has('v6-only-two-channels-no-arash')) {
    // 1. Remove Arash & Maryam contacts and their simulated peer secrets
    const removedContactIds = new Set(
      state.contacts
        .filter(
          (c) =>
            c.displayName.includes('آرش') ||
            c.displayName.includes('مریم') ||
            c.isSimulatedPeer
        )
        .map((c) => c.id)
    );
    const contacts = state.contacts.filter((c) => !removedContactIds.has(c.id));
    const simPeers = { ...state.simPeers };
    for (const id of removedContactIds) delete simPeers[id];

    // 2. Clean up chats & messages
    const messages: Record<string, ChatMessage[]> = { ...state.messages };
    const isLegacyDemoChannel = (c: Chat) => {
      if (c.kind !== 'channel') return false;
      const t = c.title.trim();
      if (t.includes('آرش') || t.includes('MLMVPN')) return true;
      if (c.channelRole === 'archive') return true;
      if (t === `کانال ${identity.displayName}` && c.isOwner) return true;
      if (t === 'گره رسمی · MLMVPN') return true;
      return false;
    };
    const isLegacyDemoGroup = (c: Chat) =>
      c.kind === 'group' &&
      (c.title.trim() === 'تیم گره محلی' || c.title.includes('آرش'));

    let chats = state.chats.filter((c) => {
      if (c.kind === 'direct' && c.contactId && removedContactIds.has(c.contactId)) {
        delete messages[c.id];
        return false;
      }
      if (isLegacyDemoChannel(c) || isLegacyDemoGroup(c)) {
        delete messages[c.id];
        return false;
      }
      return true;
    });

    // Also remove Arash/Maryam from any remaining group member lists & messages
    chats = chats.map((c) =>
      c.kind === 'group' && c.members
        ? {
            ...c,
            members: c.members.filter(
              (m) =>
                !removedContactIds.has(m.id) &&
                !m.displayName.includes('آرش') &&
                !m.displayName.includes('مریم')
            ),
          }
        : c
    );
    for (const cid of Object.keys(messages)) {
      messages[cid] = messages[cid].filter(
        (m) =>
          !removedContactIds.has(m.senderId) &&
          !m.senderName.includes('آرش') &&
          !m.senderName.includes('مریم')
      );
    }

    // 3. Normalize the two official channels (rename «کانال اطلاع‌رسانی» -> «کانال رسمی گره»)
    let keptPublic: Chat | null = null;
    let keptOfficial: Chat | null = null;
    const otherChats: Chat[] = [];

    for (const c of chats) {
      if (c.kind === 'channel' && c.isOwner && c.title.trim() === OFFICIAL_PUBLIC_TITLE) {
        if (!keptPublic) {
          keptPublic = {
            ...c,
            channelHandle: 'gereh_public',
            channelRole: 'broadcast',
            pinned: true,
            avatarUrl: c.avatarUrl || '/images/channel-public.jpg',
            avatarColor: 'linear-gradient(135deg, #34c77b 0%, #1b9b8e 100%)',
            adminIds: c.adminIds || [],
            channelSettings: {
              onlyAdminsPost: false,
              slowModeSeconds: c.channelSettings?.slowModeSeconds ?? 0,
              commentsEnabled: true,
              signatureEnabled: c.channelSettings?.signatureEnabled ?? true,
              notifySubscribers: c.channelSettings?.notifySubscribers ?? true,
              publicDirectory: true,
            },
          };
        } else {
          delete messages[c.id];
        }
        continue;
      }
      if (
        c.kind === 'channel' &&
        c.isOwner &&
        (c.title.trim() === OFFICIAL_NEWS_TITLE || c.title.trim() === 'کانال اطلاع‌رسانی')
      ) {
        if (!keptOfficial) {
          keptOfficial = {
            ...c,
            title: OFFICIAL_NEWS_TITLE,
            channelHandle: 'gereh_official',
            channelRole: 'announcement',
            pinned: true,
            avatarUrl: c.avatarUrl || '/images/channel-announcement.jpg',
            avatarColor: 'linear-gradient(135deg, #3390ec 0%, #1c6cc0 100%)',
            description:
              'کانال رسمی اطلاع‌رسانی گره. فقط مالک و مدیران منتخب می‌توانند پیام منتشر کنند.',
            adminIds: c.adminIds || [],
            channelSettings: {
              onlyAdminsPost: true,
              slowModeSeconds: c.channelSettings?.slowModeSeconds ?? 0,
              commentsEnabled: false,
              signatureEnabled: c.channelSettings?.signatureEnabled ?? true,
              notifySubscribers: c.channelSettings?.notifySubscribers ?? true,
              publicDirectory: true,
            },
          };
        } else {
          delete messages[c.id];
        }
        continue;
      }
      otherChats.push(c);
    }

    const now = Date.now();
    const seen = [...state.seenEnvelopeIds];
    if (!keptPublic) {
      const bundle = createOfficialChannelBundle(identity, 'public', now - 1000 * 60, true);
      keptPublic = bundle.chat;
      messages[bundle.chat.id] = [bundle.message];
      seen.push(bundle.envelopeId);
    }
    if (!keptOfficial) {
      const bundle = createOfficialChannelBundle(identity, 'official', now - 1000 * 60 * 2, true);
      keptOfficial = bundle.chat;
      messages[bundle.chat.id] = [bundle.message];
      seen.push(bundle.envelopeId);
    }

    // Ensure saved messages exists
    if (!otherChats.some((c) => c.kind === 'saved')) {
      otherChats.push({
        id: 'saved-local',
        kind: 'saved',
        title: 'پیام‌های ذخیره‌شده',
        description: 'فضای شخصی روی همین دستگاه',
        avatarColor: 'linear-gradient(135deg, #4fa8f6 0%, #247bd7 100%)',
        avatarUrl: identity.avatarUrl,
        unreadCount: 0,
        lastMessageAt: now - 1000 * 60 * 10,
      });
      messages['saved-local'] = messages['saved-local'] || [];
    }

    state = {
      ...state,
      contacts,
      simPeers,
      chats: [keptPublic, keptOfficial, ...otherChats],
      messages,
      seenEnvelopeIds: seen,
    };

    for (const m of CURRENT_MIGRATIONS) applied.add(m);
  }

  // Ensure HiveMQ (supports retained short links) is present and prioritized first
  const existingRelays = state.relays || [];
  const hasHive = existingRelays.some((r) => r.url.includes('broker.hivemq.com'));
  let relays = existingRelays;
  if (!hasHive) {
    relays = [
      { ...DEFAULT_RELAYS[0] },
      ...existingRelays,
    ];
  } else {
    const hive = existingRelays.find((r) => r.url.includes('broker.hivemq.com'))!;
    relays = [
      { ...hive, enabled: true, kind: 'mqtt-websocket' as const },
      ...existingRelays.filter((r) => r !== hive),
    ];
  }

  // Merge any missing default relays (Google backup slots, EMQX, Mosquitto)
  const existingIds = new Set(relays.map((r) => r.id));
  const existingUrls = new Set(relays.map((r) => r.url));
  for (const def of DEFAULT_RELAYS) {
    if (!existingIds.has(def.id) && !existingUrls.has(def.url)) {
      relays.push({ ...def });
    }
  }

  return {
    ...state,
    migrations: [...applied],
    phoneBook: state.phoneBook || [],
    settings: { ...DEFAULT_APP_SETTINGS, ...(state.settings || {}) },
    relays,
    transport: {
      ...state.transport,
      online: true,
      relayEnabled: true,
      internetPermissionGranted: true,
    },
  };
}

export function craftPeerReplyText(
  text: string,
  mediaKind?: MessageMediaKind
): string {
  if (mediaKind === 'image') return 'عکس رسید، ممنون!';
  if (mediaKind === 'voice') return 'پیام صوتی‌ات رسید.';
  if (mediaKind === 'file') return 'فایل دریافت شد.';
  if (/سلام|درود|خوبی|چطوری|hi|hello/i.test(text.trim())) {
    return 'سلام! پیامت رسید.';
  }
  return 'دریافت شد ✓';
}
