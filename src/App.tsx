import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MessageCircle, Settings, Users } from 'lucide-react';
import {
  createChannelKeyPair,
  createSenderKey,
  decodeChannelInvite,
  decodeContactCard,
  decodeGroupInvite,
  decodeWirePacket,
  deriveFingerprint,
  deriveMailboxTag,
  encodeChannelInvite,
  encodeContactCard,
  encodeGroupInvite,
  generateIdentity,
  identityToCard,
  initDoubleRatchet,
  sealDirectMessage,
  sealGroupMessage,
  sealLocalNoteProof,
  signChannelPost,
  unsealDirectMessage,
  unsealGroupMessage,
  verifyChannelPost,
} from './core/crypto';
import { bytesToHex, makeHandle, pickAvatarColor, randomBytes, toFaDigits } from './core/encoding';
import { PublicMqttRelay, type RelayConnectionSnapshot } from './core/mqttRelay';
import { buildInitialState, upgradeStateIfNeeded } from './core/seed';
import {
  buildShortWebLink,
  clearInviteFromLocation,
  extractInviteToken,
  makeShortCode,
  readInviteFromLocation,
  readShortLinkLocal,
  saveShortLinkLocal,
  sealShortLinkPayload,
  SHORT_QUERY_PREFIX,
  SHORT_TOPIC_PREFIX,
  shortCodeTopicTag,
  unsealShortLinkPayload,
} from './core/shortLinks';
import {
  depositToBlindRelay,
  PluggableTransportBus,
  pullFromBlindRelay,
  readBlindRelayPool,
} from './core/transport';
import type {
  AppSettings,
  ChannelInvitePayload,
  ChannelSettings,
  Chat,
  ChatMessage,
  Contact,
  ContactCard,
  GerehAppState,
  GroupInvitePayload,
  LocalIdentity,
  MediaAttachment,
  MessageReplyRef,
  NearbyPeerAnnouncement,
  TransportMode,
} from './core/types';
import {
  enableIsolatedDeviceTab,
  exportEncryptedBackup,
  importEncryptedBackup,
  inspectVaultStatus,
  isIsolatedDeviceTab,
  loadVault,
  saveVault,
  wipeVaultCompletely,
} from './core/vault';
import { AddContactModal } from './components/AddContactModal';
import { ChatInfoDrawer } from './components/ChatInfoDrawer';
import { ChatWindow } from './components/ChatWindow';
import { ContactsModal } from './components/ContactsModal';
import { CreateGroupChannelModal } from './components/CreateGroupChannelModal';
import { IdentityModal } from './components/IdentityModal';
import { ImageLightbox } from './components/ImageLightbox';
import { LockScreen } from './components/LockScreen';
import { NavDrawer } from './components/NavDrawer';
import { Onboarding } from './components/Onboarding';
import { SecondDeviceModal } from './components/SecondDeviceModal';
import { SettingsModal } from './components/SettingsModal';
import { ShareInviteModal } from './components/ShareInviteModal';
import { Sidebar } from './components/Sidebar';
import { getTelegramUpdates, sendTelegramMessage, telegramErrorMessage, telegramMessageToMedia, testTelegramBot, type TelegramMessage } from './core/telegram';

const RELAY_PREFIX = 'gereh/v2';

/** هر بسته روی موضوع جداگانه و retained منتشر می‌شود تا گیرنده‌ی آفلاین بعداً همه را تحویل بگیرد. */
const wireTopic = (kind: 'dm' | 'g' | 'ch', mb: string, envId: string) =>
  `${RELAY_PREFIX}/${kind}/${mb}/${envId.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40)}`;
let autoGuestBooted = false;

const EMPTY_RELAY: RelayConnectionSnapshot = {
  connected: false,
  connecting: false,
  brokerUrl: '',
  brokersTried: 0,
  publishedCount: 0,
  receivedCount: 0,
  topics: [],
};

function detectIsolated(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (params.get('device') === '2' || params.get('isolated') === '1') {
    enableIsolatedDeviceTab();
    return true;
  }
  return isIsolatedDeviceTab();
}

function buildOwnedShortLinks(state: GerehAppState): Array<{ code: string; payload: string }> {
  if (!state.identity) return [];
  const entries: Array<{ code: string; payload: string }> = [];
  const myCard = encodeContactCard({ ...identityToCard(state.identity), avatarUrl: undefined });
  entries.push({ code: makeShortCode('u', state.identity.ed25519Public), payload: myCard });

  for (const chat of state.chats) {
    if (chat.kind === 'channel' && chat.channelId && chat.channelPubKey) {
      const payload = encodeChannelInvite({
        v: 1,
        kind: 'channel-invite',
        channelId: chat.channelId,
        title: chat.title,
        avatarColor: chat.avatarColor,
        channelPubKey: chat.channelPubKey,
        channelHandle: chat.channelHandle,
        estimatedSubscribers: chat.estimatedSubscribers || 1,
        channelRole: chat.channelRole,
        allowMemberPosts: chat.channelSettings?.onlyAdminsPost === false,
      });
      entries.push({ code: makeShortCode('c', chat.channelPubKey), payload });
    } else if (chat.kind === 'group' && chat.senderKey) {
      const payload = encodeGroupInvite({
        v: 1,
        kind: 'group-invite',
        groupId: chat.id,
        title: chat.title,
        avatarColor: chat.avatarColor,
        senderKey: chat.senderKey,
        members: [],
        inviteApproval: chat.inviteApproval,
      });
      entries.push({ code: makeShortCode('g', `${chat.id}:${chat.senderKey.keyId}`), payload });
    }
  }
  return entries;
}

function relayTopics(state: GerehAppState): string[] {
  if (!state.identity) return [];
  const topics = [
    `${RELAY_PREFIX}/dm/${state.identity.mailboxTag}/+`,
    `${RELAY_PREFIX}/ack/${state.identity.mailboxTag}`,
  ];
  for (const chat of state.chats) {
    if (chat.kind === 'group') {
      topics.push(`${RELAY_PREFIX}/g/${deriveMailboxTag(`group:${chat.id}`)}/+`);
    }
    if (chat.kind === 'channel' && chat.channelId) {
      topics.push(`${RELAY_PREFIX}/ch/${deriveMailboxTag(`channel:${chat.channelId}`)}/+`);
    }
  }
  // Listen for live short-link lookup queries for our own cards/channels/groups
  for (const item of buildOwnedShortLinks(state)) {
    topics.push(`${SHORT_QUERY_PREFIX}${shortCodeTopicTag(item.code)}`);
  }
  if (state.settings?.nearbyDiscovery && state.settings?.nearbyRoomCode) {
    topics.push(`${RELAY_PREFIX}/nearby/${state.settings.nearbyRoomCode}`);
  }
  return [...new Set(topics)];
}

function buildChatInvite(chat: Chat): { code: string; payload: string; shortUrl: string } | null {
  if (chat.kind === 'group' && chat.senderKey) {
    const payload = encodeGroupInvite({
      v: 1,
      kind: 'group-invite',
      groupId: chat.id,
      title: chat.title,
      avatarColor: chat.avatarColor,
      senderKey: chat.senderKey,
      members: [],
      inviteApproval: chat.inviteApproval,
    });
    const code = makeShortCode('g', `${chat.id}:${chat.senderKey.keyId}`);
    return { code, payload, shortUrl: buildShortWebLink(code) };
  }
  if (chat.kind === 'channel' && chat.channelId && chat.channelPubKey) {
    const payload = encodeChannelInvite({
      v: 1,
      kind: 'channel-invite',
      channelId: chat.channelId,
      title: chat.title,
      avatarColor: chat.avatarColor,
      channelPubKey: chat.channelPubKey,
      channelHandle: chat.channelHandle,
      estimatedSubscribers: chat.estimatedSubscribers || 1,
      channelRole: chat.channelRole,
      allowMemberPosts: chat.channelSettings?.onlyAdminsPost === false,
    });
    const code = makeShortCode('c', chat.channelPubKey);
    return { code, payload, shortUrl: buildShortWebLink(code) };
  }
  return null;
}

export function App() {
  const [isolatedMode, setIsolatedMode] = useState<boolean>(() => detectIsolated());
  const [locked, setLocked] = useState<boolean>(() => inspectVaultStatus().locked);
  const [state, setState] = useState<GerehAppState | null>(() => {
    const status = inspectVaultStatus();
    if (status.locked) return null;
    if (!status.exists) {
      if (isIsolatedDeviceTab()) {
        autoGuestBooted = true;
        const n = String(Math.floor(1000 + Math.random() * 9000));
        return buildInitialState(generateIdentity(`مهمان ${n}`), { isGuest: true });
      }
      return null;
    }
    const loaded = loadVault();
    return loaded ? upgradeStateIfNeeded(loaded) : null;
  });

  const stateRef = useRef<GerehAppState | null>(state);
  stateRef.current = state;
  const passcodeRef = useRef<string | undefined>(undefined);
  const relayRef = useRef<PublicMqttRelay | null>(null);
  const busRef = useRef<PluggableTransportBus | null>(null);
  const dismissedDupRef = useRef(false);
  const outboxRef = useRef<Record<string, number>>({});
  const inviteConsumedRef = useRef(false);
  const shortWaitersRef = useRef<Map<string, Array<(wire: string) => void>>>(new Map());

  const [activeChatId, setActiveChatId] = useState<string | null>(null);
  const activeChatIdRef = useRef<string | null>(null);
  activeChatIdRef.current = activeChatId;
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [identityOpen, setIdentityOpen] = useState(false);
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [addContactTab, setAddContactTab] = useState<'code' | 'nearby' | 'phone'>('code');
  const [createMode, setCreateMode] = useState<'group' | 'channel' | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [contactsOpen, setContactsOpen] = useState(false);
  const [shareInviteChatId, setShareInviteChatId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ media: MediaAttachment; caption: string } | null>(null);
  const [nearby, setNearby] = useState<NearbyPeerAnnouncement[]>([]);
  const [relayPool, setRelayPool] = useState(() => readBlindRelayPool());
  const [relayStatus, setRelayStatus] = useState<RelayConnectionSnapshot>(EMPTY_RELAY);
  const [dupDetected, setDupDetected] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [pendingInvite, setPendingInvite] = useState<string | null>(() => readInviteFromLocation());
  const toastTimer = useRef<number | null>(null);

  const notify = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3000);
  }, []);

  // Publish a short-link record locally and as a retained MQTT message
  const publishShortLink = useCallback((code: string, payload: string) => {
    saveShortLinkLocal(code, payload);
    const tag = shortCodeTopicTag(code);
    const wire = sealShortLinkPayload(code, payload);
    relayRef.current?.publish(`${SHORT_TOPIC_PREFIX}${tag}`, wire, true);
  }, []);

  // Resolve an 8-10 char short invite code (localStorage -> MQTT retained + live query)
  const resolveShortCode = useCallback(async (code: string): Promise<string | null> => {
    const local = readShortLinkLocal(code);
    if (local) return local;

    const tag = shortCodeTopicTag(code);
    const topic = `${SHORT_TOPIC_PREFIX}${tag}`;
    const queryTopic = `${SHORT_QUERY_PREFIX}${tag}`;

    return await new Promise<string | null>((resolve) => {
      let settled = false;
      const finish = (value: string | null) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        window.clearInterval(poll);
        const list = shortWaitersRef.current.get(tag) || [];
        shortWaitersRef.current.set(
          tag,
          list.filter((fn) => fn !== onWire)
        );
        relayRef.current?.removeSubscription(topic);
        resolve(value);
      };

      const onWire = (wire: string) => {
        const payload = unsealShortLinkPayload(code, wire);
        if (payload) {
          saveShortLinkLocal(code, payload);
          finish(payload);
        }
      };

      const list = shortWaitersRef.current.get(tag) || [];
      shortWaitersRef.current.set(tag, [...list, onWire]);

      const request = () => {
        relayRef.current?.addSubscription(topic);
        relayRef.current?.publish(queryTopic, '1');
      };
      request();
      const poll = window.setInterval(request, 1800);
      const timer = window.setTimeout(() => finish(null), 5500);
    });
  }, []);

  // Select initial chat on desktop
  useEffect(() => {
    if (state && (!activeChatId || !state.chats.some((c) => c.id === activeChatId)) && state.chats.length) {
      setActiveChatId(state.chats[0].id);
    }
  }, [state, activeChatId]);

  // Apply theme & wallpaper
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', state?.theme || 'light');
    document.documentElement.setAttribute('data-wallpaper', state?.settings?.wallpaper || 'gereh');
  }, [state?.theme, state?.settings?.wallpaper]);

  // Persist encrypted vault
  useEffect(() => {
    if (state?.identity && !locked) {
      try {
        saveVault(state, passcodeRef.current);
      } catch {
        notify('فضای ذخیره محلی پر شده است.');
      }
    }
  }, [state, locked, notify]);

  // Guest second device opens Nearby automatically
  useEffect(() => {
    if (isolatedMode && autoGuestBooted) {
      setAddContactTab('nearby');
      setAddContactOpen(true);
    }
  }, [isolatedMode]);

  // Open invite modal when URL contains #j=... or #u~... or ?invite=...
  useEffect(() => {
    if (state?.identity && pendingInvite && !inviteConsumedRef.current) {
      inviteConsumedRef.current = true;
      setAddContactTab('code');
      setAddContactOpen(true);
    }
  }, [state?.identity, pendingInvite]);

  useEffect(() => {
    const onHash = () => {
      const token = readInviteFromLocation();
      if (token) {
        inviteConsumedRef.current = false;
        setPendingInvite(token);
      }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  // Auto-lock timer
  useEffect(() => {
    const minutes = state?.settings?.autoLockMinutes || 0;
    if (!state?.passcodeEnabled || minutes <= 0) return;
    let timer = window.setTimeout(() => setLocked(true), minutes * 60_000);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setLocked(true), minutes * 60_000);
    };
    window.addEventListener('pointerdown', reset);
    window.addEventListener('keydown', reset);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', reset);
      window.removeEventListener('keydown', reset);
    };
  }, [state?.passcodeEnabled, state?.settings?.autoLockMinutes]);

  const markDelivered = useCallback((envelopeId: string) => {
    setState((prev) => {
      if (!prev) return prev;
      let changed = false;
      const messages: Record<string, ChatMessage[]> = {};
      for (const [id, list] of Object.entries(prev.messages)) {
        messages[id] = list.map((m) => {
          if (m.proof?.envelopeId === envelopeId && m.status !== 'delivered') {
            changed = true;
            return { ...m, status: 'delivered' };
          }
          return m;
        });
      }
      return changed ? { ...prev, messages } : prev;
    });
  }, []);

  const ingest = useCallback(
    (wire: string, transport: TransportMode) => {
      const current = stateRef.current;
      if (!current?.identity) return { ok: false, detail: 'هویت آماده نیست.' };
      const env = decodeWirePacket(wire);
      if (!env) return { ok: false, detail: 'قالب بسته معتبر نیست.' };
      if (current.seenEnvelopeIds.includes(env.id)) return { ok: false, detail: 'تکراری' };

      if (env.t === 'dm') {
        const res = unsealDirectMessage({
          recipient: current.identity,
          wireOrEnvelope: wire,
          contacts: current.contacts,
          seenEnvelopeIds: new Set(current.seenEnvelopeIds),
          transport,
        });
        if (!res.ok) return { ok: false, detail: res.code };
        const data = res.data;
        const chatId = `dm-${data.contact.id}`;
        const viewing = activeChatIdRef.current === chatId;
        const message: ChatMessage = {
          id: data.msgId,
          chatId,
          senderId: data.contact.id,
          senderName: data.contact.displayName,
          senderColor: data.contact.avatarColor,
          outgoing: false,
          text: data.text,
          media: data.media,
          replyTo: data.replyTo,
          timestamp: data.timestamp,
          status: 'delivered',
          transport,
          proof: data.proof,
        };
        setState((prev) => {
          if (!prev) return prev;
          const contacts = prev.contacts.map((c) =>
            c.id === data.contact.id
              ? { ...c, ratchet: data.nextRatchet, lastSeenAt: Date.now(), isNearbyOnline: transport === 'nearby' ? true : c.isNearbyOnline }
              : c
          );
          const chats = prev.chats.some((c) => c.id === chatId)
            ? prev.chats.map((c) =>
                c.id === chatId
                  ? { ...c, lastMessageAt: Math.max(c.lastMessageAt, data.timestamp), unreadCount: viewing ? 0 : c.unreadCount + 1 }
                  : c
              )
            : [
                {
                  id: chatId,
                  kind: 'direct' as const,
                  title: data.contact.displayName,
                  subtitle: data.contact.handle,
                  avatarColor: data.contact.avatarColor,
                  avatarUrl: data.contact.avatarUrl,
                  contactId: data.contact.id,
                  unreadCount: viewing ? 0 : 1,
                  lastMessageAt: data.timestamp,
                },
                ...prev.chats,
              ];
          return {
            ...prev,
            contacts,
            chats,
            messages: { ...prev.messages, [chatId]: [...(prev.messages[chatId] || []), message] },
            seenEnvelopeIds: [...prev.seenEnvelopeIds.slice(-450), data.envelopeId],
          };
        });
        busRef.current?.sendAck(data.envelopeId);
        if (transport === 'relay') {
          relayRef.current?.publish(`${RELAY_PREFIX}/ack/${data.contact.mailboxTag}`, data.envelopeId);
        }
        if (current.settings.notifications && !viewing) {
          notify(
            current.settings.notificationPreview
              ? `${data.contact.displayName}: ${data.text || 'رسانه جدید'}`
              : 'پیام جدید دریافت شد.'
          );
        }
        return { ok: true, chatId };
      }

      if (env.t === 'group') {
        const chat = current.chats.find(
          (c) => c.kind === 'group' && deriveMailboxTag(`group:${c.id}`) === env.mb
        );
        if (!chat?.senderKey) return { ok: false, detail: 'گروه یافت نشد' };
        const res = unsealGroupMessage({
          groupId: chat.id,
          senderKey: chat.senderKey,
          wireOrEnvelope: wire,
          seenEnvelopeIds: new Set(current.seenEnvelopeIds),
          transport,
        });
        if (!res.ok) return { ok: false, detail: res.code };
        const d = res.data;
        const viewing = activeChatIdRef.current === chat.id;
        setState((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            chats: prev.chats.map((c) =>
              c.id === chat.id
                ? {
                    ...c,
                    senderKey: d.nextSenderKey,
                    lastMessageAt: Math.max(c.lastMessageAt, d.timestamp),
                    unreadCount: viewing ? 0 : c.unreadCount + 1,
                  }
                : c
            ),
            messages: {
              ...prev.messages,
              [chat.id]: [
                ...(prev.messages[chat.id] || []),
                {
                  id: d.msgId,
                  chatId: chat.id,
                  senderId: d.senderId,
                  senderName: d.senderName,
                  senderColor: d.senderColor,
                  outgoing: d.senderId === current.identity?.id,
                  text: d.text,
                  media: d.media,
                  replyTo: d.replyTo,
                  timestamp: d.timestamp,
                  status: 'delivered',
                  transport,
                  proof: d.proof,
                },
              ],
            },
            seenEnvelopeIds: [...prev.seenEnvelopeIds.slice(-450), d.envelopeId],
          };
        });
        busRef.current?.sendAck(d.envelopeId);
        return { ok: true, chatId: chat.id };
      }

      if (env.t === 'channel') {
        const chat = current.chats.find(
          (c) => c.kind === 'channel' && c.channelId && deriveMailboxTag(`channel:${c.channelId}`) === env.mb
        );
        if (!chat?.channelPubKey) return { ok: false, detail: 'کانال یافت نشد' };
        const adminPubKeys = (chat.adminIds || [])
          .map((id) => current.contacts.find((c) => c.id === id)?.ed25519Public)
          .filter((k): k is string => Boolean(k));
        const allowAnySigner = chat.channelSettings?.onlyAdminsPost === false;

        const res = verifyChannelPost({
          expectedPubKey: chat.channelPubKey,
          allowedPubKeys: adminPubKeys,
          allowAnySigner,
          wireOrEnvelope: wire,
          seenEnvelopeIds: new Set(current.seenEnvelopeIds),
          transport,
        });
        if (!res.ok) return { ok: false, detail: res.code };
        const d = res.data;
        const viewing = activeChatIdRef.current === chat.id;
        const isMine = d.senderPubKey === current.identity.ed25519Public;
        setState((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            chats: prev.chats.map((c) =>
              c.id === chat.id
                ? {
                    ...c,
                    lastMessageAt: Math.max(c.lastMessageAt, d.timestamp),
                    unreadCount: viewing ? 0 : c.unreadCount + 1,
                  }
                : c
            ),
            messages: {
              ...prev.messages,
              [chat.id]: [
                ...(prev.messages[chat.id] || []),
                {
                  id: d.msgId,
                  chatId: chat.id,
                  senderId: d.isOfficialPublisher ? chat.id : deriveFingerprint(d.senderPubKey),
                  senderName: d.isOfficialPublisher ? chat.title : d.senderName || 'عضو کانال',
                  outgoing: isMine,
                  text: d.text,
                  media: d.media,
                  timestamp: d.timestamp,
                  status: 'delivered',
                  transport,
                  views: d.isOfficialPublisher ? 1 : undefined,
                  proof: d.proof,
                },
              ],
            },
            seenEnvelopeIds: [...prev.seenEnvelopeIds.slice(-450), d.envelopeId],
          };
        });
        return { ok: true, chatId: chat.id };
      }
      return { ok: false, detail: 'نوع نامشخص' };
    },
    [notify]
  );

  const syncRelay = useCallback(
    (loud = false) => {
      const current = stateRef.current;
      if (!current?.identity) return;
      const tags = [current.identity.mailboxTag];
      current.chats.forEach((c) => {
        if (c.kind === 'group') tags.push(deriveMailboxTag(`group:${c.id}`));
        if (c.kind === 'channel' && c.channelId) tags.push(deriveMailboxTag(`channel:${c.channelId}`));
      });
      const pulled = pullFromBlindRelay(tags, new Set(current.seenEnvelopeIds), current.identity.mailboxTag);
      let count = 0;
      pulled.forEach((env) => {
        if (ingest(env.wire, 'relay').ok) count += 1;
      });
      setRelayPool(readBlindRelayPool());
      if (loud) notify(count ? `${toFaDigits(count)} پیام جدید دریافت شد.` : 'پیام جدیدی نبود.');
    },
    [ingest, notify]
  );

  const mqttEnabled = Boolean(
    state?.identity &&
      state.transport.online &&
      state.transport.relayEnabled &&
      state.transport.internetPermissionGranted &&
      state.relays.some((r) => r.kind === 'mqtt-websocket' && r.enabled)
  );
  const brokerUrl = state?.relays.find((r) => r.kind === 'mqtt-websocket' && r.enabled)?.url;
  const topicsKey = state ? relayTopics(state).join('|') : '';

  useEffect(() => {
    if (!mqttEnabled) {
      relayRef.current?.close();
      relayRef.current = null;
      setRelayStatus(EMPTY_RELAY);
      return;
    }
    if (!relayRef.current) {
      relayRef.current = new PublicMqttRelay(
        {
          onStatus: setRelayStatus,
          onMessage: (topic, payload) => {
            if (!payload) return; // پاک‌شدن پیام retained
            // 1. Short-link retained response
            if (topic.startsWith(SHORT_TOPIC_PREFIX)) {
              const tag = topic.slice(SHORT_TOPIC_PREFIX.length);
              const waiters = shortWaitersRef.current.get(tag);
              if (waiters) waiters.forEach((fn) => fn(payload));
              return;
            }
            // 2. Live short-link lookup query from another device
            if (topic.startsWith(SHORT_QUERY_PREFIX)) {
              const tag = topic.slice(SHORT_QUERY_PREFIX.length);
              const cur = stateRef.current;
              if (!cur) return;
              for (const item of buildOwnedShortLinks(cur)) {
                if (shortCodeTopicTag(item.code) === tag) {
                  relayRef.current?.publish(
                    `${SHORT_TOPIC_PREFIX}${tag}`,
                    sealShortLinkPayload(item.code, item.payload),
                    true
                  );
                }
              }
              return;
            }
            // 3. Delivery ACK
            if (topic.includes('/ack/')) return markDelivered(payload.trim());
            // 4. Nearby discovery announcement
            if (payload.startsWith('GEREH-NEARBY:')) {
              try {
                const info = JSON.parse(payload.slice('GEREH-NEARBY:'.length)) as {
                  card: ContactCard;
                  medium?: 'wifi-direct' | 'bluetooth-le';
                };
                const cur = stateRef.current;
                if (!cur || info.card.ed25519Public === cur.identity?.ed25519Public) return;
                setNearby((prev) => [
                  ...prev.filter((p) => p.card.ed25519Public !== info.card.ed25519Public),
                  {
                    tabId: `relay-${info.card.ed25519Public.slice(0, 10)}`,
                    card: info.card,
                    mailboxTag: deriveMailboxTag(info.card.x25519Public),
                    medium: info.medium || 'wifi-direct',
                    signalDbm: -48,
                    seenAt: Date.now(),
                  },
                ]);
              } catch {
                /* ignore */
              }
              return;
            }
            // 5. Encrypted / signed message envelope
            if (payload.startsWith('GEREH1:')) {
              const r = ingest(payload, 'relay');
              // پیام مستقیم تحویل گرفته شد: نسخه‌ی retained را از بروکر عمومی پاک می‌کنیم
              if (topic.startsWith(`${RELAY_PREFIX}/dm/`) && (r.ok || r.detail === 'تکراری')) {
                relayRef.current?.publish(topic, '', true);
              }
            }
          },
        },
        brokerUrl
      );
    }
    relayRef.current.connect();
    const cur = stateRef.current;
    if (cur) relayRef.current.setSubscriptions(relayTopics(cur));
  }, [mqttEnabled, brokerUrl, locked, markDelivered, ingest]);

  useEffect(() => {
    if (relayRef.current && topicsKey) {
      const cur = stateRef.current;
      if (cur) relayRef.current.setSubscriptions(relayTopics(cur));
    }
  }, [topicsKey]);

  // Publish all owned short-link records whenever connected or identity/chats change
  const shortLinksSignature = state
    ? buildOwnedShortLinks(state)
        .map((x) => `${x.code}:${x.payload}`)
        .join('|')
    : '';
  useEffect(() => {
    if (!stateRef.current) return;
    for (const item of buildOwnedShortLinks(stateRef.current)) {
      saveShortLinkLocal(item.code, item.payload);
      if (relayStatus.connected) {
        relayRef.current?.publish(
          `${SHORT_TOPIC_PREFIX}${shortCodeTopicTag(item.code)}`,
          sealShortLinkPayload(item.code, item.payload),
          true
        );
      }
    }
  }, [relayStatus.connected, shortLinksSignature]);

  useEffect(() => {
    return () => {
      relayRef.current?.close();
      relayRef.current = null;
    };
  }, []);

  // BroadcastChannel bus for instant same-browser multi-tab delivery & nearby discovery
  useEffect(() => {
    const bus = new PluggableTransportBus({
      onPeerAnnouncement: (peer) =>
        setNearby((prev) => [...prev.filter((p) => p.card.ed25519Public !== peer.card.ed25519Public), peer]),
      onSameIdentityDetected: () => {
        if (!isIsolatedDeviceTab() && !dismissedDupRef.current) setDupDetected(true);
      },
      onIncomingEnvelope: (frame) => {
        ingest(frame.wire, frame.transport);
      },
      onDeliveryAck: markDelivered,
      onNativePeers: (count) => {
        const cur = stateRef.current;
        if (count > 0 && cur?.identity) {
          bus.announcePresence(identityToCard(cur.identity), cur.identity.mailboxTag);
          notify(`${toFaDigits(String(count))} دستگاه نزدیک وصل شد (بدون اینترنت).`);
        }
      },
      onPresenceQuery: () => {
        const cur = stateRef.current;
        if (cur?.identity) bus.announcePresence(identityToCard(cur.identity), cur.identity.mailboxTag);
      },
    });
    busRef.current = bus;

    const onStorage = (ev: StorageEvent) => {
      if (ev.key === 'gereh_blind_relay_pool_v1') {
        setRelayPool(readBlindRelayPool());
        syncRelay(false);
      }
    };
    window.addEventListener('storage', onStorage);

    const heartbeat = window.setInterval(() => {
      const cur = stateRef.current;
      if (cur?.identity) {
        bus.setMyEdPub(cur.identity.ed25519Public);
        bus.announcePresence(identityToCard(cur.identity), cur.identity.mailboxTag);
        if (cur.settings.nearbyRoomCode && cur.transport.online) {
          relayRef.current?.publish(
            `${RELAY_PREFIX}/nearby/${cur.settings.nearbyRoomCode}`,
            `GEREH-NEARBY:${JSON.stringify({ card: { ...identityToCard(cur.identity), avatarUrl: undefined }, at: Date.now() })}`
          );
        }
      }
      setNearby((prev) => prev.filter((p) => p.seenAt > Date.now() - 12_000));
    }, 4000);

    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('storage', onStorage);
      bus.close();
      busRef.current = null;
    };
  }, [ingest, markDelivered, syncRelay, notify]);

  // لینک نزدیک بومی (بلوتوث / Wi‑Fi Direct): با روشن‌بودن «نزدیک» فعال می‌شود
  useEffect(() => {
    if (!state?.identity || locked) return;
    if (state.transport.nearbyEnabled) {
      busRef.current?.startNative().then((r) => {
        if (r.ok || r.reason === 'unsupported') return;
        if (r.reason === 'no-play-services') notify('لینک نزدیک به Google Play Services نیاز دارد؛ در این گوشی نیست.');
        else if (r.reason === 'permission-denied') notify('مجوز بلوتوث/مکان برای لینک نزدیک داده نشد.');
        else notify('راه‌اندازی لینک نزدیک ناموفق بود.');
      });
    } else {
      busRef.current?.stopNative();
    }
  }, [state?.identity?.id, state?.transport.nearbyEnabled, locked, notify]);

  // Persistent outbox retry
  useEffect(() => {
    if (!relayStatus.connected) return;
    const flush = () => {
      const cur = stateRef.current;
      if (!cur?.identity) return;
      const cutoff = Date.now() - 6 * 60 * 60 * 1000;
      Object.entries(cur.messages).forEach(([chatId, list]) => {
        const chat = cur.chats.find((c) => c.id === chatId);
        if (!chat) return;
        list.forEach((m) => {
          if (!m.outgoing || m.status === 'delivered' || m.timestamp < cutoff) return;
          if (!m.proof?.wirePacket.startsWith('GEREH1:')) return;
          if ((outboxRef.current[m.id] || 0) >= 6) return;
          let topic: string | null = null;
          const envId = decodeWirePacket(m.proof.wirePacket)?.id;
          if (envId) {
            if (chat.kind === 'direct' && chat.contactId) {
              const c = cur.contacts.find((x) => x.id === chat.contactId);
              if (c && !c.isSimulatedPeer) topic = wireTopic('dm', c.mailboxTag, envId);
            } else if (chat.kind === 'group') {
              topic = wireTopic('g', m.proof.mailboxTag, envId);
            } else if (chat.kind === 'channel' && chat.channelId) {
              topic = wireTopic('ch', m.proof.mailboxTag, envId);
            }
          }
          if (topic && relayRef.current?.publish(topic, m.proof.wirePacket, true)) {
            outboxRef.current[m.id] = (outboxRef.current[m.id] || 0) + 1;
          }
        });
      });
    };
    flush();
    const timer = window.setInterval(flush, 20_000);
    return () => window.clearInterval(timer);
  }, [relayStatus.connected]);

  const activeChat = useMemo(
    () => state?.chats.find((c) => c.id === activeChatId) || null,
    [state, activeChatId]
  );
  const activeContact = useMemo(
    () => (activeChat?.contactId && state ? state.contacts.find((c) => c.id === activeChat.contactId) : undefined),
    [activeChat, state]
  );

  const completeOnboarding = (identity: LocalIdentity) => {
    const initial = buildInitialState(identity, { isGuest: isolatedMode });
    setState(initial);
    setActiveChatId(initial.chats[0]?.id || null);
    notify(`خوش آمدید ${identity.displayName}!`);
  };

  const unlock = (code: string) => {
    const loaded = loadVault(code);
    if (!loaded) return false;
    passcodeRef.current = code;
    const migrated = upgradeStateIfNeeded(loaded);
    setState(migrated);
    setLocked(false);
    setActiveChatId(migrated.chats[0]?.id || null);
    return true;
  };

  const wipeAll = () => {
    wipeVaultCompletely();
    passcodeRef.current = undefined;
    setState(null);
    setActiveChatId(null);
    setSettingsOpen(false);
    setLocked(false);
  };

  const selectChat = (chatId: string) => {
    setActiveChatId(chatId);
    setMobileShowChat(true);
    setState((prev) =>
      prev ? { ...prev, chats: prev.chats.map((c) => (c.id === chatId ? { ...c, unreadCount: 0 } : c)) } : prev
    );
  };

  const addContactCard = (card: ContactCard, verified = false) => {
    const cur = stateRef.current;
    if (!cur?.identity) return;
    if (card.ed25519Public === cur.identity.ed25519Public) return;
    const existing = cur.contacts.find((c) => c.ed25519Public === card.ed25519Public);
    if (existing) {
      selectChat(`dm-${existing.id}`);
      return;
    }
    const id = deriveFingerprint(card.ed25519Public);
    const contact: Contact = {
      id,
      displayName: card.displayName,
      handle: card.handle,
      avatarColor: card.avatarColor,
      avatarUrl: card.avatarUrl,
      ed25519Public: card.ed25519Public,
      x25519Public: card.x25519Public,
      mailboxTag: deriveMailboxTag(card.x25519Public),
      verified,
      isNearbyOnline: nearby.some((p) => p.card.ed25519Public === card.ed25519Public),
      addedAt: Date.now(),
      ratchet: initDoubleRatchet(cur.identity, card.ed25519Public, card.x25519Public),
    };
    const chatId = `dm-${id}`;
    const chat: Chat = {
      id: chatId,
      kind: 'direct',
      title: card.displayName,
      subtitle: card.handle,
      avatarColor: card.avatarColor,
      avatarUrl: card.avatarUrl,
      contactId: id,
      unreadCount: 0,
      lastMessageAt: Date.now(),
    };
    setState((prev) =>
      prev
        ? {
            ...prev,
            contacts: [contact, ...prev.contacts],
            chats: [chat, ...prev.chats],
            messages: { ...prev.messages, [chatId]: [] },
          }
        : prev
    );
    selectChat(chatId);
    notify(`${card.displayName} به مخاطبان اضافه شد.`);
  };

  const sendMessage = (payload: { text: string; media?: MediaAttachment; replyTo?: MessageReplyRef }) => {
    const cur = stateRef.current;
    if (!cur?.identity || !activeChat) return;
    const identity = cur.identity;
    const msgId = `msg-${bytesToHex(randomBytes(6))}`;
    const now = Date.now();
    const base = {
      id: msgId,
      chatId: activeChat.id,
      outgoing: true,
      text: payload.text,
      media: payload.media,
      replyTo: payload.replyTo,
      timestamp: now,
      transport: 'relay' as TransportMode,
    };

    if (activeChat.kind === 'saved') {
      const msg: ChatMessage = {
        ...base,
        senderId: identity.id,
        senderName: 'پیام‌های ذخیره‌شده',
        status: 'delivered',
        transport: 'manual',
        proof: sealLocalNoteProof(payload.text, payload.media),
      };
      setState((prev) =>
        prev
          ? {
              ...prev,
              chats: prev.chats.map((c) => (c.id === activeChat.id ? { ...c, lastMessageAt: now } : c)),
              messages: { ...prev.messages, [activeChat.id]: [...(prev.messages[activeChat.id] || []), msg] },
            }
          : prev
      );
      return;
    }

    if (activeChat.kind === 'direct' && activeContact) {
      const sealed = sealDirectMessage({
        sender: identity,
        recipientX25519Pub: activeContact.x25519Public,
        ratchet: activeContact.ratchet,
        msgId,
        timestamp: now,
        text: payload.text,
        replyTo: payload.replyTo,
        media: payload.media,
        transport: 'relay',
      });
      depositToBlindRelay({
        id: sealed.envelope.id,
        mailboxTag: sealed.envelope.mb,
        relayId: 'relay-local-blind',
        wire: sealed.wirePacket,
        previewHex: sealed.proof.ciphertextPreviewHex,
      });
      busRef.current?.broadcastEnvelope(sealed.envelope.id, sealed.envelope.mb, sealed.wirePacket, 'nearby');
      relayRef.current?.publish(wireTopic('dm', activeContact.mailboxTag, sealed.envelope.id), sealed.wirePacket, true);
      setState((prev) =>
        prev
          ? {
              ...prev,
              contacts: prev.contacts.map((c) =>
                c.id === activeContact.id ? { ...c, ratchet: sealed.nextRatchet } : c
              ),
              chats: prev.chats.map((c) => (c.id === activeChat.id ? { ...c, lastMessageAt: now } : c)),
              messages: {
                ...prev.messages,
                [activeChat.id]: [
                  ...(prev.messages[activeChat.id] || []),
                  {
                    ...base,
                    senderId: identity.id,
                    senderName: identity.displayName,
                    senderColor: identity.avatarColor,
                    status: 'relayed' as const,
                    proof: sealed.proof,
                  },
                ],
              },
              seenEnvelopeIds: [...prev.seenEnvelopeIds.slice(-450), sealed.envelope.id],
            }
          : prev
      );
      return;
    }

    if (activeChat.kind === 'group' && activeChat.senderKey) {
      const sealed = sealGroupMessage({
        groupId: activeChat.id,
        senderKey: activeChat.senderKey,
        sender: identity,
        msgId,
        timestamp: now,
        text: payload.text,
        replyTo: payload.replyTo,
        media: payload.media,
        transport: 'relay',
      });
      depositToBlindRelay({
        id: sealed.envelope.id,
        mailboxTag: sealed.envelope.mb,
        relayId: 'relay-local-blind',
        wire: sealed.wirePacket,
        previewHex: sealed.proof.ciphertextPreviewHex,
      });
      busRef.current?.broadcastEnvelope(sealed.envelope.id, sealed.envelope.mb, sealed.wirePacket, 'mesh');
      relayRef.current?.publish(wireTopic('g', sealed.envelope.mb, sealed.envelope.id), sealed.wirePacket, true);
      setState((prev) =>
        prev
          ? {
              ...prev,
              chats: prev.chats.map((c) =>
                c.id === activeChat.id ? { ...c, senderKey: sealed.nextSenderKey, lastMessageAt: now } : c
              ),
              messages: {
                ...prev.messages,
                [activeChat.id]: [
                  ...(prev.messages[activeChat.id] || []),
                  {
                    ...base,
                    senderId: identity.id,
                    senderName: identity.displayName,
                    senderColor: identity.avatarColor,
                    status: 'relayed' as const,
                    proof: sealed.proof,
                  },
                ],
              },
              seenEnvelopeIds: [...prev.seenEnvelopeIds.slice(-450), sealed.envelope.id],
            }
          : prev
      );
      return;
    }

    if (activeChat.telegramExternal && activeChat.telegramChatId) {
      const config = telegramConfig();
      if (!config) { notify('اتصال Telegram تنظیم نشده است.'); return; }
      void sendTelegramMessage({ ...config, chatId: activeChat.telegramChatId }, payload.text, payload.media)
        .then(async (sent) => {
          const media = await telegramMessageToMedia(config, sent).catch(() => payload.media);
          setState((prev) => prev ? { ...prev, chats: prev.chats.map((c) => c.id === activeChat.id ? { ...c, lastMessageAt: now } : c), messages: { ...prev.messages, [activeChat.id]: [...(prev.messages[activeChat.id] || []), { ...base, senderId: identity.id, senderName: identity.displayName, senderColor: identity.avatarColor, media, status: 'delivered' as const, transport: 'relay' as const }] } } : prev);
        })
        .catch((error) => notify(telegramErrorMessage(error)));
      return;
    }

    if (activeChat.kind === 'channel' && activeChat.channelId) {
      const isOwner = Boolean(activeChat.isOwner && activeChat.channelPrivKey && activeChat.channelPubKey);
      const isAdmin = Boolean(activeChat.adminIds?.includes(identity.id));
      const isOpen = activeChat.channelSettings?.onlyAdminsPost === false;
      if (!isOwner && !isAdmin && !isOpen) return;

      const signPub = isOwner ? activeChat.channelPubKey! : identity.ed25519Public;
      const signPriv = isOwner ? activeChat.channelPrivKey! : identity.ed25519Private;
      const senderLabel = isOwner && !isOpen ? activeChat.title : identity.displayName;

      const signed = signChannelPost({
        channelId: activeChat.channelId,
        channelPubKey: signPub,
        channelPrivKey: signPriv,
        msgId,
        timestamp: now,
        text: payload.text,
        senderName: senderLabel,
        media: payload.media,
        transport: 'relay',
      });
      depositToBlindRelay({
        id: signed.envelope.id,
        mailboxTag: signed.envelope.mb,
        relayId: 'relay-local-blind',
        wire: signed.wirePacket,
        previewHex: signed.proof.ciphertextPreviewHex,
      });
      busRef.current?.broadcastEnvelope(signed.envelope.id, signed.envelope.mb, signed.wirePacket, 'mesh');
      relayRef.current?.publish(wireTopic('ch', signed.envelope.mb, signed.envelope.id), signed.wirePacket, true);
      setState((prev) =>
        prev
          ? {
              ...prev,
              chats: prev.chats.map((c) => (c.id === activeChat.id ? { ...c, lastMessageAt: now } : c)),
              messages: {
                ...prev.messages,
                [activeChat.id]: [
                  ...(prev.messages[activeChat.id] || []),
                  {
                    ...base,
                    senderId: isOwner ? activeChat.channelId! : identity.id,
                    senderName: senderLabel,
                    status: 'relayed' as const,
                    views: isOwner ? 1 : undefined,
                    proof: signed.proof,
                  },
                ],
              },
              seenEnvelopeIds: [...prev.seenEnvelopeIds.slice(-450), signed.envelope.id],
            }
          : prev
      );
    }
  };

  const createGroup = (params: {
    title: string;
    description: string;
    avatarColor: string;
    memberIds: string[];
    inviteApproval: boolean;
    avatarUrl?: string;
  }) => {
    const cur = stateRef.current;
    if (!cur?.identity) return;
    const id = `grp-${bytesToHex(randomBytes(6))}`;
    const now = Date.now();
    const senderKey = createSenderKey(cur.identity.displayName, 1);
    const chat: Chat = {
      id,
      kind: 'group',
      title: params.title,
      description: params.description,
      avatarColor: params.avatarColor,
      avatarUrl: params.avatarUrl,
      senderKey,
      members: [
        {
          id: cur.identity.id,
          displayName: cur.identity.displayName,
          handle: cur.identity.handle,
          avatarColor: cur.identity.avatarColor,
          avatarUrl: cur.identity.avatarUrl,
          ed25519Public: cur.identity.ed25519Public,
          x25519Public: cur.identity.x25519Public,
          role: 'owner',
          joinedAt: now,
        },
        ...cur.contacts
          .filter((c) => params.memberIds.includes(c.id))
          .map((c) => ({
            id: c.id,
            displayName: c.displayName,
            handle: c.handle,
            avatarColor: c.avatarColor,
            avatarUrl: c.avatarUrl,
            ed25519Public: c.ed25519Public,
            x25519Public: c.x25519Public,
            role: 'member' as const,
            joinedAt: now,
          })),
      ],
      inviteApproval: params.inviteApproval,
      isOwner: true,
      unreadCount: 0,
      lastMessageAt: now,
    };
    setState((prev) =>
      prev ? { ...prev, chats: [chat, ...prev.chats], messages: { ...prev.messages, [id]: [] } } : prev
    );
    setCreateMode(null);
    selectChat(id);
    notify(`گروه «${params.title}» ساخته شد.`);
  };

  const createChannel = (params: {
    title: string;
    handle: string;
    description: string;
    avatarColor: string;
    avatarUrl?: string;
    channelRole: 'announcement' | 'archive' | 'broadcast';
  }) => {
    const cur = stateRef.current;
    if (!cur?.identity) return;
    const keys = createChannelKeyPair();
    const now = Date.now();
    const isOpen = params.channelRole === 'broadcast';
    const chat: Chat = {
      id: keys.channelId,
      kind: 'channel',
      title: params.title,
      channelHandle: params.handle || undefined,
      description: params.description,
      avatarColor: params.avatarColor,
      avatarUrl: params.avatarUrl,
      channelId: keys.channelId,
      channelPubKey: keys.publicKey,
      channelPrivKey: keys.privateKey,
      isOwner: true,
      channelRole: params.channelRole,
      channelSettings: {
        onlyAdminsPost: !isOpen,
        slowModeSeconds: 0,
        commentsEnabled: isOpen,
        signatureEnabled: true,
        notifySubscribers: true,
        publicDirectory: true,
      },
      adminIds: [],
      estimatedSubscribers: 1,
      unreadCount: 0,
      lastMessageAt: now,
    };
    setState((prev) =>
      prev ? { ...prev, chats: [chat, ...prev.chats], messages: { ...prev.messages, [chat.id]: [] } } : prev
    );
    setCreateMode(null);
    selectChat(chat.id);
    notify(`کانال «${params.title}» ساخته شد.`);
  };

  const joinGroupInvite = (invite: GroupInvitePayload) => {
    const cur = stateRef.current;
    if (!cur?.identity) return;
    if (cur.chats.some((c) => c.id === invite.groupId)) return selectChat(invite.groupId);
    const me = cur.identity;
    const members = invite.members.some((m) => m.id === me.id)
      ? invite.members
      : [
          ...invite.members,
          {
            id: me.id,
            displayName: me.displayName,
            handle: me.handle,
            avatarColor: me.avatarColor,
            avatarUrl: me.avatarUrl,
            ed25519Public: me.ed25519Public,
            x25519Public: me.x25519Public,
            role: 'member' as const,
            joinedAt: Date.now(),
          },
        ];
    const chat: Chat = {
      id: invite.groupId,
      kind: 'group',
      title: invite.title,
      description: invite.description,
      avatarColor: invite.avatarColor || pickAvatarColor(invite.groupId),
      senderKey: invite.senderKey,
      members,
      inviteApproval: invite.inviteApproval,
      isOwner: false,
      unreadCount: 0,
      lastMessageAt: Date.now(),
    };
    setState((prev) =>
      prev ? { ...prev, chats: [chat, ...prev.chats], messages: { ...prev.messages, [chat.id]: [] } } : prev
    );
    setAddContactOpen(false);
    selectChat(chat.id);
    notify(`به گروه «${invite.title}» پیوستید.`);
    window.setTimeout(() => syncRelay(false), 150);
  };

  const joinChannelInvite = (invite: ChannelInvitePayload) => {
    const cur = stateRef.current;
    if (!cur?.identity) return;
    if (cur.chats.some((c) => c.id === invite.channelId)) return selectChat(invite.channelId);
    const allowMemberPosts = Boolean(invite.allowMemberPosts || invite.channelRole === 'broadcast');
    const chat: Chat = {
      id: invite.channelId,
      kind: 'channel',
      title: invite.title,
      channelHandle: invite.channelHandle,
      description: invite.description,
      avatarColor: invite.avatarColor || pickAvatarColor(invite.channelId),
      channelId: invite.channelId,
      channelPubKey: invite.channelPubKey,
      isOwner: false,
      channelRole: allowMemberPosts ? 'broadcast' : 'announcement',
      channelSettings: {
        onlyAdminsPost: !allowMemberPosts,
        slowModeSeconds: 0,
        commentsEnabled: allowMemberPosts,
        signatureEnabled: true,
        notifySubscribers: true,
        publicDirectory: true,
      },
      estimatedSubscribers: (invite.estimatedSubscribers || 1) + 1,
      unreadCount: 0,
      lastMessageAt: Date.now(),
    };
    setState((prev) =>
      prev ? { ...prev, chats: [chat, ...prev.chats], messages: { ...prev.messages, [chat.id]: [] } } : prev
    );
    setAddContactOpen(false);
    selectChat(chat.id);
    notify(`عضو کانال «${invite.title}» شدید.`);
    window.setTimeout(() => syncRelay(false), 150);
  };

  const joinByPayload = async (raw: string) => {
    const token = extractInviteToken(raw);
    if (!token) {
      notify('لینک دعوت معتبر نیست.');
      return;
    }
    let payload: string | null = null;
    if (token.kind === 'short') {
      notify('در حال دریافت اطلاعات دعوت…');
      payload = await resolveShortCode(token.code);
      if (!payload) {
        notify('این کد کوتاه پیدا نشد.');
        return;
      }
    } else {
      payload = token.payload;
    }
    const group = decodeGroupInvite(payload);
    if (group) return joinGroupInvite(group);
    const channel = decodeChannelInvite(payload);
    if (channel) return joinChannelInvite(channel);
    const card = decodeContactCard(payload);
    if (card) return addContactCard(card, false);
    notify('لینک دعوت معتبر نیست.');
  };

  const shareInvite = (chatId: string, contactIds: string[]) => {
    const cur = stateRef.current;
    const target = cur?.chats.find((c) => c.id === chatId);
    const me = cur?.identity;
    if (!cur || !me || !target) return;
    const meta = buildChatInvite(target);
    if (!meta) return;

    publishShortLink(meta.code, meta.payload);
    const inviteText =
      target.kind === 'group'
        ? `دعوت به گروه «${target.title}»\n${meta.shortUrl}`
        : `دعوت به کانال «${target.title}»\n${meta.shortUrl}`;

    let chats = [...cur.chats];
    let contacts = [...cur.contacts];
    const messages = { ...cur.messages };
    const seen = [...cur.seenEnvelopeIds];
    const now = Date.now();

    contactIds.forEach((contactId) => {
      const contact = contacts.find((c) => c.id === contactId);
      if (!contact) return;
      const dmId = `dm-${contactId}`;
      if (!chats.some((c) => c.id === dmId)) {
        chats = [
          {
            id: dmId,
            kind: 'direct',
            title: contact.displayName,
            subtitle: contact.handle,
            avatarColor: contact.avatarColor,
            avatarUrl: contact.avatarUrl,
            contactId,
            unreadCount: 0,
            lastMessageAt: now,
          },
          ...chats,
        ];
      }

      const sealed = sealDirectMessage({
        sender: me,
        recipientX25519Pub: contact.x25519Public,
        ratchet: contact.ratchet,
        msgId: `msg-${bytesToHex(randomBytes(6))}`,
        timestamp: now,
        text: inviteText,
        transport: 'relay',
      });
      contacts = contacts.map((c) => (c.id === contactId ? { ...c, ratchet: sealed.nextRatchet } : c));
      seen.push(sealed.envelope.id);
      depositToBlindRelay({
        id: sealed.envelope.id,
        mailboxTag: sealed.envelope.mb,
        relayId: 'relay-local-blind',
        wire: sealed.wirePacket,
        previewHex: sealed.proof.ciphertextPreviewHex,
      });
      busRef.current?.broadcastEnvelope(sealed.envelope.id, sealed.envelope.mb, sealed.wirePacket, 'nearby');
      relayRef.current?.publish(wireTopic('dm', contact.mailboxTag, sealed.envelope.id), sealed.wirePacket, true);

      messages[dmId] = [
        ...(messages[dmId] || []),
        {
          id: `share-${now}-${contactId}`,
          chatId: dmId,
          senderId: me.id,
          senderName: me.displayName,
          senderColor: me.avatarColor,
          outgoing: true,
          text: inviteText,
          timestamp: now,
          status: 'relayed',
          transport: 'relay',
          proof: sealed.proof,
          invite: {
            kind: target.kind === 'group' ? 'group' : 'channel',
            title: target.title,
            subtitle: target.subtitle || '',
            membersLabel:
              target.kind === 'group'
                ? `${toFaDigits(target.members?.length || 1)} عضو`
                : `${toFaDigits(target.estimatedSubscribers || 1)} مشترک`,
            avatarColor: target.avatarColor,
            payload: meta.payload,
            inviterName: me.displayName,
          },
        },
      ];
      chats = chats.map((c) => (c.id === dmId ? { ...c, lastMessageAt: now } : c));
    });

    setState((prev) => (prev ? { ...prev, chats, contacts, messages, seenEnvelopeIds: seen.slice(-450) } : prev));
    notify(`لینک کوتاه دعوت برای ${toFaDigits(contactIds.length)} مخاطب ارسال شد.`);
  };

  const updateSettings = (patch: Partial<AppSettings>) =>
    setState((prev) => (prev ? { ...prev, settings: { ...prev.settings, ...patch } } : prev));

  const telegramConfig = () => {
    const current = stateRef.current;
    if (!current?.settings.telegramBotToken?.trim() || !current.settings.telegramChatId?.trim()) return null;
    return { botToken: current.settings.telegramBotToken.trim(), chatId: current.settings.telegramChatId.trim(), apiBase: current.settings.telegramApiBase?.trim() || undefined };
  };

  const appendTelegramMessage = async (message: TelegramMessage) => {
    const config = telegramConfig();
    const current = stateRef.current;
    if (!config || !current?.identity) return;
    const configured = config.chatId.replace(/^@/, '');
    if (String(message.chat.id) !== config.chatId && message.chat.username !== configured) return;
    const chatId = `telegram-${message.chat.id}`;
    const media = await telegramMessageToMedia(config, message).catch(() => undefined);
    const timestamp = message.date * 1000;
    const text = message.text || message.caption || '';
    setState((prev) => {
      if (!prev || prev.messages[chatId]?.some((m) => m.id === `tg-${message.chat.id}-${message.message_id}`)) return prev;
      const existing = prev.chats.find((c) => c.id === chatId);
      const chat: Chat = existing || { id: chatId, kind: 'channel', title: message.chat.title || message.chat.username || 'کانال تلگرام', subtitle: message.chat.username ? `@${message.chat.username}` : 'Telegram', avatarColor: 'linear-gradient(135deg,#229ed9,#168acd)', channelHandle: message.chat.username, telegramChatId: String(message.chat.id), telegramUsername: message.chat.username, telegramExternal: true, unreadCount: 0, lastMessageAt: timestamp, channelSettings: { onlyAdminsPost: false, slowModeSeconds: 0, commentsEnabled: false, signatureEnabled: false, notifySubscribers: true, publicDirectory: false } };
      const viewing = activeChatIdRef.current === chatId;
      const nextMessage: ChatMessage = { id: `tg-${message.chat.id}-${message.message_id}`, chatId, senderId: `telegram-${message.chat.id}`, senderName: chat.title, outgoing: false, text, media, timestamp, status: 'delivered', transport: 'relay' };
      return { ...prev, chats: existing ? prev.chats.map((c) => c.id === chatId ? { ...c, title: message.chat.title || c.title, lastMessageAt: timestamp, unreadCount: viewing ? 0 : c.unreadCount + 1 } : c) : [chat, ...prev.chats], messages: { ...prev.messages, [chatId]: [...(prev.messages[chatId] || []), nextMessage] } };
    });
  };

  const testTelegramConnection = async () => {
    const config = telegramConfig();
    if (!config) { notify('توکن ربات و Chat ID را وارد کنید.'); return; }
    try { const result = await testTelegramBot(config); notify(`اتصال موفق است: @${result.username} → ${result.chat.title || result.chat.username || result.chat.id}`); } catch (error) { notify(telegramErrorMessage(error)); }
  };

  const connectTelegramChannel = async () => {
    const config = telegramConfig();
    if (!config) { notify('توکن ربات و Chat ID را وارد کنید.'); return; }
    try {
      const result = await testTelegramBot(config);
      const externalId = `telegram-${result.chat.id}`;
      setState((prev) => {
        if (!prev) return prev;
        const chat: Chat = { id: externalId, kind: 'channel', title: result.chat.title || result.chat.username || 'کانال تلگرام', subtitle: result.chat.username ? `@${result.chat.username}` : 'Telegram', avatarColor: 'linear-gradient(135deg,#229ed9,#168acd)', channelHandle: result.chat.username, telegramChatId: String(result.chat.id), telegramUsername: result.chat.username, telegramExternal: true, unreadCount: 0, lastMessageAt: prev.chats.find((c) => c.id === externalId)?.lastMessageAt || Date.now(), channelSettings: { onlyAdminsPost: false, slowModeSeconds: 0, commentsEnabled: false, signatureEnabled: false, notifySubscribers: true, publicDirectory: false } };
        return { ...prev, chats: [chat, ...prev.chats.filter((c) => c.id !== externalId)] };
      });
      setSettingsOpen(false); setActiveChatId(externalId); notify('کانال Telegram به صفحه اصلی اضافه شد.');
    } catch (error) { notify(telegramErrorMessage(error)); }
  };

  useEffect(() => {
    if (!state?.settings.telegramBotToken || !state.settings.telegramChatId || locked) return;
    let cancelled = false;
    const poll = async () => {
      const config = telegramConfig();
      if (!config || cancelled) return;
      try {
        const current = stateRef.current;
        const updates = await getTelegramUpdates(config, (current?.settings.telegramLastUpdateId || 0) + 1);
        for (const update of updates) {
          if (cancelled) return;
          if (update.channel_post) await appendTelegramMessage(update.channel_post);
          if (update.message?.chat.type === 'channel') await appendTelegramMessage(update.message);
          setState((prev) => prev ? { ...prev, settings: { ...prev.settings, telegramLastUpdateId: Math.max(prev.settings.telegramLastUpdateId || 0, update.update_id) } } : prev);
        }
      } catch { /* تلاش بعدی در polling بعدی */ }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), 4000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [state?.settings.telegramBotToken, state?.settings.telegramChatId, state?.settings.telegramApiBase, locked]);

  const savePhoneBook = (entries: { name: string; phone: string }[]) =>
    setState((prev) => {
      if (!prev) return prev;
      const existing = new Set(prev.phoneBook.map((p) => `${p.phone}|${p.name}`));
      const additions = entries
        .filter((e) => !existing.has(`${e.phone}|${e.name}`))
        .map((entry, i) => ({
          id: `pb-${Date.now()}-${i}`,
          name: entry.name,
          phone: entry.phone,
          source: 'device' as const,
        }));
      return { ...prev, phoneBook: [...prev.phoneBook, ...additions] };
    });

  const joinNearbyRoom = (code: string) => {
    const clean = code.replace(/\D/g, '').slice(0, 6);
    if (clean.length < 4) return;
    updateSettings({ nearbyDiscovery: true, nearbyRoomCode: clean });
    const cur = stateRef.current;
    if (cur?.identity) {
      relayRef.current?.publish(
        `${RELAY_PREFIX}/nearby/${clean}`,
        `GEREH-NEARBY:${JSON.stringify({ card: { ...identityToCard(cur.identity), avatarUrl: undefined }, at: Date.now() })}`
      );
      busRef.current?.announcePresence(identityToCard(cur.identity), cur.identity.mailboxTag);
    }
    notify(`به اتاق ${toFaDigits(clean)} پیوستید.`);
  };

  const switchToSecondDeviceHere = () => {
    enableIsolatedDeviceTab();
    setIsolatedMode(true);
    setDupDetected(false);
    passcodeRef.current = undefined;
    const n = String(Math.floor(1000 + Math.random() * 9000));
    const initial = buildInitialState(generateIdentity(`مهمان ${n}`), { isGuest: true });
    setState(initial);
    setActiveChatId(initial.chats[0]?.id || null);
    setAddContactTab('nearby');
    setAddContactOpen(true);
  };

  const identity = state?.identity;
  if (locked) return <LockScreen onUnlock={unlock} onWipe={wipeAll} />;
  if (!state || !identity) return <Onboarding isolatedMode={isolatedMode} onComplete={completeOnboarding} />;

  const myShortCode = makeShortCode('u', identity.ed25519Public);
  const myShortLink = buildShortWebLink(myShortCode);

  return (
    <div
      className="h-full w-full flex overflow-hidden relative"
      style={{ backgroundColor: 'var(--tg-bg)', color: 'var(--tg-text)' }}
      dir="rtl"
    >
      <div className={`${mobileShowChat ? 'hidden md:flex' : 'flex'} w-full md:w-auto h-full shrink-0`}>
        <Sidebar
          chats={state.chats}
          contacts={state.contacts}
          messages={state.messages}
          activeChatId={activeChatId}
          transport={state.transport}
          relayLive={relayStatus.connected}
          compact={state.settings.compactChats}
          duplicateTabDetected={dupDetected}
          isolatedMode={isolatedMode}
          onSelectChat={selectChat}
          onOpenDrawer={() => setDrawerOpen(true)}
          onOpenAddContact={() => {
            setAddContactTab('code');
            setAddContactOpen(true);
          }}
          onOpenCreateGroup={() => setCreateMode('group')}
          onOpenCreateChannel={() => setCreateMode('channel')}
          onSwitchToSecondDevice={switchToSecondDeviceHere}
          onDismissDuplicateBanner={() => {
            dismissedDupRef.current = true;
            setDupDetected(false);
          }}
        />
      </div>

      {/* Telegram-style mobile bottom navigation */}
      {!mobileShowChat && (
        <nav
          className="md:hidden fixed bottom-0 inset-x-0 z-30 flex items-center justify-around border-t backdrop-blur-sm"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--tg-bg) 94%, transparent)',
            borderColor: 'var(--tg-border)',
            paddingBottom: 'env(safe-area-inset-bottom)',
          }}
        >
          {[
            {
              id: 'chats',
              label: 'گفتگوها',
              active: !contactsOpen && !settingsOpen,
              icon: <MessageCircle size={21} strokeWidth={1.9} />,
              onClick: () => {
                setContactsOpen(false);
                setSettingsOpen(false);
              },
            },
            {
              id: 'contacts',
              label: 'مخاطبین',
              active: contactsOpen,
              icon: <Users size={21} strokeWidth={1.9} />,
              onClick: () => setContactsOpen(true),
            },
            {
              id: 'settings',
              label: 'تنظیمات',
              active: settingsOpen,
              icon: <Settings size={21} strokeWidth={1.9} />,
              onClick: () => setSettingsOpen(true),
            },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={item.onClick}
              className="flex-1 flex flex-col items-center gap-0.5 py-2 cursor-pointer transition-colors"
              style={{ color: item.active ? 'var(--tg-accent)' : 'var(--tg-text-secondary)' }}
            >
              {item.icon}
              <span className="text-[10px] font-semibold">{item.label}</span>
            </button>
          ))}
        </nav>
      )}

      <div className={`${mobileShowChat ? 'flex' : 'hidden md:flex'} flex-1 min-w-0 h-full`}>
        <ChatWindow
          identity={identity}
          chat={activeChat}
          contact={activeContact}
          messages={activeChat ? state.messages[activeChat.id] || [] : []}
          transport={state.transport}
          relayLive={relayStatus.connected}
          textSize={state.settings.textSize}
          isPeerTyping={false}
          onBack={() => {
            setMobileShowChat(false);
            setInfoOpen(false);
          }}
          onSendMessage={sendMessage}
          onDeleteMessage={(chatId, msgId) =>
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    messages: {
                      ...prev.messages,
                      [chatId]: (prev.messages[chatId] || []).filter((m) => m.id !== msgId),
                    },
                  }
                : prev
            )
          }
          onToggleReaction={(chatId, msgId, emoji) =>
            setState((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                messages: {
                  ...prev.messages,
                  [chatId]: (prev.messages[chatId] || []).map((m) => {
                    if (m.id !== msgId) return m;
                    const reactions = { ...(m.reactions || {}) };
                    const list = reactions[emoji] || [];
                    reactions[emoji] = list.includes(identity.id)
                      ? list.filter((u) => u !== identity.id)
                      : [...list, identity.id];
                    if (!reactions[emoji].length) delete reactions[emoji];
                    return { ...m, reactions };
                  }),
                },
              };
            })
          }
          onOpenInfo={() => setInfoOpen((v) => !v)}
          onToggleMute={(cid) =>
            setState((prev) =>
              prev ? { ...prev, chats: prev.chats.map((c) => (c.id === cid ? { ...c, muted: !c.muted } : c)) } : prev
            )
          }
          onTogglePin={(cid) =>
            setState((prev) =>
              prev ? { ...prev, chats: prev.chats.map((c) => (c.id === cid ? { ...c, pinned: !c.pinned } : c)) } : prev
            )
          }
          onClearHistory={(cid) =>
            setState((prev) => (prev ? { ...prev, messages: { ...prev.messages, [cid]: [] } } : prev))
          }
          onPreviewImage={(media, caption) => setLightbox({ media, caption })}
          onJoinInvite={(raw) => {
            void joinByPayload(raw);
          }}
          onNotify={notify}
        />

        <ChatInfoDrawer
          open={infoOpen}
          identity={identity}
          chat={activeChat}
          contact={activeContact}
          allContacts={state.contacts}
          onClose={() => setInfoOpen(false)}
          onToggleVerifyContact={(id) =>
            setState((prev) =>
              prev
                ? { ...prev, contacts: prev.contacts.map((c) => (c.id === id ? { ...c, verified: !c.verified } : c)) }
                : prev
            )
          }
          onToggleMute={(cid) =>
            setState((prev) =>
              prev ? { ...prev, chats: prev.chats.map((c) => (c.id === cid ? { ...c, muted: !c.muted } : c)) } : prev
            )
          }
          onAddMemberToGroup={(cid, contactId) =>
            setState((prev) => {
              if (!prev) return prev;
              const c = prev.contacts.find((x) => x.id === contactId);
              if (!c) return prev;
              return {
                ...prev,
                chats: prev.chats.map((ch) =>
                  ch.id === cid
                    ? {
                        ...ch,
                        members: [
                          ...(ch.members || []),
                          {
                            id: c.id,
                            displayName: c.displayName,
                            handle: c.handle,
                            avatarColor: c.avatarColor,
                            avatarUrl: c.avatarUrl,
                            ed25519Public: c.ed25519Public,
                            x25519Public: c.x25519Public,
                            role: 'member',
                            joinedAt: Date.now(),
                          },
                        ],
                      }
                    : ch
                ),
              };
            })
          }
          onRemoveMemberFromGroup={(cid, memberId) =>
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    chats: prev.chats.map((c) =>
                      c.id === cid
                        ? {
                            ...c,
                            senderKey: c.senderKey
                              ? createSenderKey(identity.displayName, c.senderKey.version + 1)
                              : c.senderKey,
                            members: (c.members || []).filter((m) => m.id !== memberId),
                          }
                        : c
                    ),
                  }
                : prev
            )
          }
          onUpdateChannelInfo={(cid, patch) =>
            setState((prev) =>
              prev ? { ...prev, chats: prev.chats.map((c) => (c.id === cid ? { ...c, ...patch } : c)) } : prev
            )
          }
          onUpdateChatAvatar={(cid, avatarUrl) =>
            setState((prev) =>
              prev ? { ...prev, chats: prev.chats.map((c) => (c.id === cid ? { ...c, avatarUrl } : c)) } : prev
            )
          }
          onUpdateChannelSettings={(cid, patch: Partial<ChannelSettings>) =>
            setState((prev) =>
              prev
                ? {
                    ...prev,
                    chats: prev.chats.map((c) =>
                      c.id === cid
                        ? {
                            ...c,
                            channelSettings: {
                              onlyAdminsPost: true,
                              slowModeSeconds: 0,
                              commentsEnabled: false,
                              signatureEnabled: true,
                              notifySubscribers: true,
                              publicDirectory: true,
                              ...(c.channelSettings || {}),
                              ...patch,
                            },
                          }
                        : c
                    ),
                  }
                : prev
            )
          }
          onToggleChannelAdmin={(cid, contactId) => {
            const target = state.contacts.find((c) => c.id === contactId);
            setState((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                chats: prev.chats.map((c) => {
                  if (c.id !== cid || !c.isOwner) return c;
                  const admins = c.adminIds || [];
                  const exists = admins.includes(contactId);
                  return {
                    ...c,
                    adminIds: exists ? admins.filter((id) => id !== contactId) : [...admins, contactId],
                  };
                }),
              };
            });
            if (target) notify(`دسترسی مدیریت ${target.displayName} به‌روزرسانی شد.`);
          }}
          onDeleteChat={(cid) => {
            setState((prev) => {
              if (!prev) return prev;
              const messages = { ...prev.messages };
              delete messages[cid];
              return { ...prev, chats: prev.chats.filter((c) => c.id !== cid), messages };
            });
            setActiveChatId(state.chats.find((c) => c.id !== cid)?.id || null);
          }}
          contactInvites={(activeChat ? state.messages[activeChat.id] || [] : [])
            .map((m) => m.invite)
            .filter((x): x is NonNullable<typeof x> => Boolean(x))}
          onJoinInviteCard={(raw) => {
            void joinByPayload(raw);
          }}
          onShareInvite={(cid) => setShareInviteChatId(cid)}
          onPublishShortLink={publishShortLink}
          onNotify={notify}
        />
      </div>

      <NavDrawer
        open={drawerOpen}
        identity={identity}
        theme={state.theme}
        online={state.transport.online}
        relayPoolCount={relayPool.length}
        nearbyCount={nearby.length}
        passcodeEnabled={state.passcodeEnabled}
        onClose={() => setDrawerOpen(false)}
        onToggleTheme={() =>
          setState((prev) => (prev ? { ...prev, theme: prev.theme === 'light' ? 'dark' : 'light' } : prev))
        }
        onCopyHandle={() => {
          const card = encodeContactCard({ ...identityToCard(identity), avatarUrl: undefined });
          publishShortLink(myShortCode, card);
          navigator.clipboard?.writeText(myShortLink);
          notify(`لینک کوتاه شما کپی شد (@${myShortCode}).`);
        }}
        onOpenIdentity={() => setIdentityOpen(true)}
        onOpenAddContact={() => {
          setAddContactTab('code');
          setAddContactOpen(true);
        }}
        onOpenCreateGroup={() => setCreateMode('group')}
        onOpenCreateChannel={() => setCreateMode('channel')}
        onOpenSettings={() => setSettingsOpen(true)}
        onLockNow={() => {
          passcodeRef.current = undefined;
          setLocked(true);
          setState(null);
        }}
      />

      <ContactsModal
        open={contactsOpen}
        contacts={state.contacts}
        chats={state.chats}
        onClose={() => setContactsOpen(false)}
        onOpenChat={(cid) => {
          setContactsOpen(false);
          selectChat(cid);
        }}
        onOpenContactChat={(id) => {
          setContactsOpen(false);
          selectChat(`dm-${id}`);
        }}
        onAddContact={() => {
          setContactsOpen(false);
          setAddContactTab('code');
          setAddContactOpen(true);
        }}
        onCreateGroup={() => {
          setContactsOpen(false);
          setCreateMode('group');
        }}
        onCreateChannel={() => {
          setContactsOpen(false);
          setCreateMode('channel');
        }}
        onInviteContact={(contact) => {
          const card = encodeContactCard({ ...identityToCard(identity), avatarUrl: undefined });
          publishShortLink(myShortCode, card);
          navigator.clipboard?.writeText(myShortLink);
          notify(`لینک کوتاه شما برای ${contact.displayName} کپی شد.`);
        }}
      />

      <IdentityModal
        open={identityOpen}
        identity={identity}
        onClose={() => setIdentityOpen(false)}
        onUpdateIdentity={(patch) =>
          setState((prev) =>
            prev?.identity
              ? {
                  ...prev,
                  identity: {
                    ...prev.identity,
                    ...patch,
                    ...(patch.displayName ? { handle: makeHandle(patch.displayName, prev.identity.id) } : {}),
                  },
                  chats:
                    'avatarUrl' in patch
                      ? prev.chats.map((c) => (c.kind === 'saved' ? { ...c, avatarUrl: patch.avatarUrl } : c))
                      : prev.chats,
                }
              : prev
          )
        }
        onPublishShortLink={publishShortLink}
        onNotify={notify}
      />

      <AddContactModal
        open={addContactOpen}
        identity={identity}
        contacts={state.contacts}
        nearbyPeers={nearby}
        phoneBook={state.phoneBook}
        initialInvite={pendingInvite || undefined}
        initialTab={addContactTab}
        nearbyRoomCode={state.settings.nearbyRoomCode}
        relayLive={relayStatus.connected}
        onClose={() => {
          setAddContactOpen(false);
          if (pendingInvite) {
            setPendingInvite(null);
            clearInviteFromLocation();
          }
        }}
        onScanNearby={() => {
          busRef.current?.queryNearbyPeers();
          busRef.current?.announcePresence(identityToCard(identity), identity.mailboxTag);
        }}
        onResolveShortCode={resolveShortCode}
        onPublishShortLink={publishShortLink}
        onAddContactCard={addContactCard}
        onJoinGroupInvite={joinGroupInvite}
        onJoinChannelInvite={joinChannelInvite}
        onSavePhoneBook={savePhoneBook}
        onInvitePhone={(entry) => {
          setState((prev) =>
            prev
              ? {
                  ...prev,
                  phoneBook: prev.phoneBook.map((p) =>
                    p.phone === entry.phone ? { ...p, invitedAt: Date.now() } : p
                  ),
                }
              : prev
          );
          notify(`لینک کوتاه دعوت برای ${entry.name} کپی شد.`);
        }}
        onJoinNearbyRoom={joinNearbyRoom}
        onLeaveNearbyRoom={() => updateSettings({ nearbyRoomCode: undefined })}
        onOpenSecondDevice={() => window.open(`${window.location.pathname}?device=2`, '_blank')}
        onNotify={notify}
      />

      <CreateGroupChannelModal
        mode={createMode}
        contacts={state.contacts}
        onClose={() => setCreateMode(null)}
        onCreateGroup={createGroup}
        onCreateChannel={createChannel}
      />

      <ShareInviteModal
        chat={state.chats.find((c) => c.id === shareInviteChatId) || null}
        contacts={state.contacts}
        onClose={() => setShareInviteChatId(null)}
        onShare={(ids) => {
          if (shareInviteChatId) shareInvite(shareInviteChatId, ids);
        }}
        onCopyLink={() => {
          const target = state.chats.find((c) => c.id === shareInviteChatId);
          if (!target) return;
          const meta = buildChatInvite(target);
          if (!meta) return;
          publishShortLink(meta.code, meta.payload);
          navigator.clipboard?.writeText(meta.shortUrl);
          notify(`لینک کوتاه کپی شد (${meta.code}).`);
        }}
      />

      <SettingsModal
        open={settingsOpen}
        settings={state.settings}
        theme={state.theme}
        passcodeEnabled={state.passcodeEnabled}
        vaultBytes={inspectVaultStatus().sizeBytes}
        relayLive={relayStatus.connected}
        phoneBookCount={state.phoneBook.length}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={updateSettings}
        onToggleTheme={() =>
          setState((prev) => (prev ? { ...prev, theme: prev.theme === 'light' ? 'dark' : 'light' } : prev))
        }
        onSetPasscode={(pass) => {
          if (pass) {
            passcodeRef.current = pass;
            const next = { ...state, passcodeEnabled: true };
            saveVault(next, pass);
            setState(next);
          } else {
            passcodeRef.current = undefined;
            const next = { ...state, passcodeEnabled: false };
            saveVault(next, undefined);
            setState(next);
          }
        }}
        onSyncNow={() => syncRelay(true)}
        onExportBackup={(pass) => {
          const raw = exportEncryptedBackup(state, pass);
          const url = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
          const a = document.createElement('a');
          a.href = url;
          a.download = 'gereh-backup.gereh';
          a.click();
          URL.revokeObjectURL(url);
          notify('فایل پشتیبان ساخته شد.');
        }}
        onImportBackup={(file, pass) => {
          const reader = new FileReader();
          reader.onload = () => {
            const restored = importEncryptedBackup(String(reader.result || ''), pass);
            if (!restored) return notify('رمز یا فایل پشتیبان معتبر نیست.');
            const migrated = upgradeStateIfNeeded(restored);
            saveVault(migrated, passcodeRef.current);
            setState(migrated);
            setSettingsOpen(false);
            notify('پشتیبان بازیابی شد.');
          };
          reader.readAsText(file);
        }}
        onWipeAll={wipeAll}
        onNotify={notify}
        onTestTelegram={testTelegramConnection}
        onConnectTelegram={connectTelegramChannel}
      />

      <ImageLightbox item={lightbox} onClose={() => setLightbox(null)} />

      <SecondDeviceModal
        open={dupDetected}
        relayLive={relayStatus.connected}
        onClose={() => {
          dismissedDupRef.current = true;
          setDupDetected(false);
        }}
        onCreateHere={switchToSecondDeviceHere}
        onOpenNewTab={() => window.open(`${window.location.pathname}?device=2`, '_blank')}
        onOpenInvite={() => {
          setDupDetected(false);
          setIdentityOpen(true);
        }}
      />

      {toast && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-[60] pointer-events-none px-4">
          <div className="px-4 py-2.5 rounded-2xl text-xs font-semibold text-white bg-slate-900/90 shadow-xl backdrop-blur text-center anim-modal">
            {toast}
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
