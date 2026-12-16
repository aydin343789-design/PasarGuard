import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bluetooth,
  BookUser,
  Check,
  Copy,
  Link2,
  Loader2,
  Phone,
  Radar,
  RefreshCw,
  Share2,
  Smartphone,
  UserPlus,
  Wifi,
  X,
} from 'lucide-react';
import {
  computeSafetyEmojis,
  decodeChannelInvite,
  decodeContactCard,
  decodeGroupInvite,
  encodeContactCard,
  identityToCard,
} from '../core/crypto';
import { toFaDigits } from '../core/encoding';
import { buildShortWebLink, extractInviteToken, makeShortCode } from '../core/shortLinks';
import type {
  ChannelInvitePayload,
  Contact,
  ContactCard,
  GroupInvitePayload,
  LocalIdentity,
  NearbyPeerAnnouncement,
  PhoneBookEntry,
} from '../core/types';
import { Avatar } from './Avatar';

interface DeviceContact {
  name: string;
  phone: string;
}

interface AddContactModalProps {
  open: boolean;
  identity: LocalIdentity;
  contacts: Contact[];
  nearbyPeers: NearbyPeerAnnouncement[];
  phoneBook: PhoneBookEntry[];
  initialInvite?: string;
  initialTab?: 'code' | 'nearby' | 'phone';
  nearbyRoomCode?: string;
  relayLive: boolean;
  onClose: () => void;
  onScanNearby: () => void;
  onResolveShortCode: (code: string) => Promise<string | null>;
  onPublishShortLink: (code: string, payload: string) => void;
  onAddContactCard: (card: ContactCard, verified?: boolean) => void;
  onJoinGroupInvite: (invite: GroupInvitePayload) => void;
  onJoinChannelInvite: (invite: ChannelInvitePayload) => void;
  onSavePhoneBook: (entries: DeviceContact[]) => void;
  onInvitePhone: (entry: DeviceContact) => void;
  onJoinNearbyRoom: (code: string) => void;
  onLeaveNearbyRoom: () => void;
  onOpenSecondDevice: () => void;
  onNotify: (msg: string) => void;
}

type ParsedInvite =
  | { kind: 'contact'; data: ContactCard }
  | { kind: 'group'; data: GroupInvitePayload }
  | { kind: 'channel'; data: ChannelInvitePayload }
  | { kind: 'invalid' };

function decodeAnyPayload(payload: string): ParsedInvite {
  const grp = decodeGroupInvite(payload);
  if (grp) return { kind: 'group', data: grp };
  const ch = decodeChannelInvite(payload);
  if (ch) return { kind: 'channel', data: ch };
  const card = decodeContactCard(payload);
  if (card) return { kind: 'contact', data: card };
  return { kind: 'invalid' };
}

export const AddContactModal: React.FC<AddContactModalProps> = ({
  open,
  identity,
  contacts,
  nearbyPeers,
  phoneBook,
  initialInvite,
  initialTab,
  nearbyRoomCode,
  relayLive,
  onClose,
  onScanNearby,
  onResolveShortCode,
  onPublishShortLink,
  onAddContactCard,
  onJoinGroupInvite,
  onJoinChannelInvite,
  onSavePhoneBook,
  onInvitePhone,
  onJoinNearbyRoom,
  onLeaveNearbyRoom,
  onOpenSecondDevice,
  onNotify,
}) => {
  const [tab, setTab] = useState<'code' | 'nearby' | 'phone'>('code');
  const [rawInput, setRawInput] = useState('');
  const [resolvedPayload, setResolvedPayload] = useState<string | null>(null);
  const [resolving, setResolving] = useState(false);
  const [resolveFailed, setResolveFailed] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [roomInput, setRoomInput] = useState(nearbyRoomCode || '');
  const [readingPhoneBook, setReadingPhoneBook] = useState(false);
  const [phoneError, setPhoneError] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualPhone, setManualPhone] = useState('');
  const [copiedEntryId, setCopiedEntryId] = useState<string | null>(null);
  const vcardRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open && initialTab) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    if (open && initialInvite) {
      setRawInput(initialInvite);
      setTab('code');
    }
  }, [open, initialInvite]);

  useEffect(() => {
    setRoomInput(nearbyRoomCode || '');
  }, [nearbyRoomCode]);

  const token = useMemo(() => extractInviteToken(rawInput), [rawInput]);

  // Automatically resolve short 8-10 char codes from local cache or online relay
  useEffect(() => {
    if (!open || !token || token.kind !== 'short') {
      setResolvedPayload(null);
      setResolving(false);
      setResolveFailed(false);
      return;
    }
    let cancelled = false;
    setResolving(true);
    setResolveFailed(false);
    setResolvedPayload(null);

    onResolveShortCode(token.code).then((payload) => {
      if (cancelled) return;
      setResolving(false);
      if (payload) {
        setResolvedPayload(payload);
      } else {
        setResolveFailed(true);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [open, token, onResolveShortCode]);

  const parsed = useMemo<ParsedInvite | null>(() => {
    if (!rawInput.trim()) return null;
    if (!token) return { kind: 'invalid' };
    if (token.kind === 'payload') return decodeAnyPayload(token.payload);
    if (resolvedPayload) return decodeAnyPayload(resolvedPayload);
    return null;
  }, [rawInput, token, resolvedPayload]);

  if (!open) return null;

  const myShortCode = makeShortCode('u', identity.ed25519Public);
  const myCompactCard = encodeContactCard({ ...identityToCard(identity), avatarUrl: undefined });
  const myShortLink = buildShortWebLink(myShortCode);

  const isExisting = (edPub: string) => contacts.some((c) => c.ed25519Public === edPub);
  const isSelf = (edPub: string) => identity.ed25519Public === edPub;

  const handleScan = () => {
    setScanning(true);
    onScanNearby();
    setTimeout(() => setScanning(false), 1200);
  };

  const readDeviceContacts = async () => {
    setPhoneError('');
    const nav = navigator as Navigator & {
      contacts?: {
        select: (
          props: string[],
          options?: { multiple?: boolean }
        ) => Promise<Array<{ name?: string[]; tel?: string[] }>>;
      };
    };
    if (!nav.contacts?.select) {
      setPhoneError(
        'این مرورگر اجازه دسترسی مستقیم به دفتر تلفن را نمی‌دهد (در کروم اندروید فعال است). از «فایل مخاطبین» یا افزودن دستی استفاده کنید.'
      );
      return;
    }
    setReadingPhoneBook(true);
    try {
      const picked = await nav.contacts.select(['name', 'tel'], { multiple: true });
      const entries: DeviceContact[] = [];
      for (const person of picked) {
        const name = person.name?.[0]?.trim() || 'مخاطب بدون نام';
        for (const phone of person.tel || []) {
          if (phone?.trim()) entries.push({ name, phone: phone.trim() });
        }
      }
      if (entries.length === 0) {
        setPhoneError('مخاطبی انتخاب نشد.');
      } else {
        onSavePhoneBook(entries);
      }
    } catch {
      setPhoneError('خواندن دفتر تلفن لغو شد.');
    } finally {
      setReadingPhoneBook(false);
    }
  };

  const importVCard = async (file: File) => {
    setPhoneError('');
    try {
      const text = await file.text();
      const cards = text.split(/END:VCARD/i);
      const entries: DeviceContact[] = [];
      for (const card of cards) {
        const nameMatch = card.match(/FN[^:]*:(.*)/i) || card.match(/N[^:]*:(.*)/i);
        const telMatches = [...card.matchAll(/TEL[^:]*:(.*)/gi)];
        const name = nameMatch?.[1]?.replace(/\\n/g, ' ').trim() || 'مخاطب بدون نام';
        for (const match of telMatches) {
          const phone = match[1]?.trim();
          if (phone) entries.push({ name, phone });
        }
      }
      if (entries.length === 0) {
        setPhoneError('هیچ شماره‌ای در فایل پیدا نشد.');
      } else {
        onSavePhoneBook(entries);
      }
    } catch {
      setPhoneError('خواندن فایل مخاطبین ناموفق بود.');
    }
  };

  const addManualEntry = () => {
    if (!manualName.trim() || !manualPhone.trim()) return;
    onSavePhoneBook([{ name: manualName.trim(), phone: manualPhone.trim() }]);
    setManualName('');
    setManualPhone('');
  };

  const handleConfirmCode = () => {
    if (!parsed || parsed.kind === 'invalid') return;
    if (parsed.kind === 'contact') {
      if (isSelf(parsed.data.ed25519Public)) return;
      onAddContactCard(parsed.data, false);
    } else if (parsed.kind === 'group') {
      onJoinGroupInvite(parsed.data);
    } else if (parsed.kind === 'channel') {
      onJoinChannelInvite(parsed.data);
    }
    setRawInput('');
    onClose();
  };

  const copyMyLink = async () => {
    onPublishShortLink(myShortCode, myCompactCard);
    try {
      await navigator.clipboard.writeText(myShortLink);
      onNotify(`لینک کوتاه شما کپی شد (کد: ${myShortCode}).`);
    } catch {
      onNotify(`کد کوتاه شما: ${myShortCode}`);
    }
  };

  const copyInvite = async (entry: DeviceContact) => {
    onPublishShortLink(myShortCode, myCompactCard);
    try {
      await navigator.clipboard.writeText(myShortLink);
    } catch {
      /* noop */
    }
    onInvitePhone(entry);
    setCopiedEntryId(entry.phone);
    setTimeout(() => setCopiedEntryId(null), 1800);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--tg-overlay)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl shadow-2xl border overflow-hidden anim-modal max-h-[92vh] flex flex-col"
        style={{ backgroundColor: 'var(--tg-modal-bg)', borderColor: 'var(--tg-border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-center justify-between border-b"
          style={{ borderColor: 'var(--tg-border)' }}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <UserPlus size={17} style={{ color: 'var(--tg-accent)' }} />
            <span>افزودن مخاطب / عضویت</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            style={{ color: 'var(--tg-text-secondary)' }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-3 p-1.5 mx-4 mt-3 rounded-2xl" style={{ backgroundColor: 'var(--tg-search-bg)' }}>
          {[
            { id: 'code' as const, label: 'کد / لینک', icon: Link2 },
            { id: 'nearby' as const, label: `نزدیک (${toFaDigits(nearbyPeers.length)})`, icon: Radar },
            { id: 'phone' as const, label: 'دفتر تلفن', icon: BookUser },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setTab(item.id);
                  if (item.id === 'nearby') handleScan();
                }}
                className="py-2 rounded-xl text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                style={{
                  backgroundColor: tab === item.id ? 'var(--tg-modal-bg)' : 'transparent',
                  color: tab === item.id ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
                  boxShadow: tab === item.id ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                }}
              >
                <Icon size={13} />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto tg-scroll space-y-4">
          {tab === 'code' && (
            <>
              <div>
                <label className="block text-xs font-semibold mb-1.5" style={{ color: 'var(--tg-text-secondary)' }}>
                  کد کوتاه (مثل <span className="font-mono-ltr">{myShortCode}</span>) یا لینک دعوت را وارد کنید
                </label>
                <input
                  type="text"
                  value={rawInput}
                  onChange={(e) => setRawInput(e.target.value)}
                  placeholder={`کد کوتاه یا لینک مخاطب، گروه و کانال…`}
                  dir="ltr"
                  className="w-full px-3.5 py-3 rounded-2xl border text-xs font-mono-ltr outline-none text-center"
                  style={{
                    backgroundColor: 'var(--tg-search-bg)',
                    borderColor:
                      parsed?.kind === 'invalid' || resolveFailed
                        ? 'var(--tg-danger)'
                        : 'var(--tg-border)',
                    color: 'var(--tg-text)',
                  }}
                />
              </div>

              {resolving && (
                <div
                  className="p-3 rounded-2xl flex items-center justify-center gap-2 text-xs font-medium"
                  style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
                >
                  <Loader2 size={15} className="animate-spin" />
                  در حال پیدا کردن اطلاعات دعوت…
                </div>
              )}

              {resolveFailed && !resolving && (
                <p className="text-xs font-medium leading-relaxed" style={{ color: 'var(--tg-danger)' }}>
                  این کد کوتاه پیدا نشد. از اتصال اینترنت مطمئن شوید یا از طرف مقابل بخواهید لینک دعوت را دوباره بفرستد.
                </p>
              )}

              {parsed?.kind === 'invalid' && !resolving && (
                <p className="text-xs font-medium" style={{ color: 'var(--tg-danger)' }}>
                  کد یا لینک معتبر نیست. دوباره بررسی کنید.
                </p>
              )}

              {parsed?.kind === 'contact' && (
                <div
                  className="p-3.5 rounded-2xl border space-y-2.5"
                  style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                >
                  <div className="flex items-center gap-3">
                    <Avatar
                      name={parsed.data.displayName}
                      color={parsed.data.avatarColor}
                      src={parsed.data.avatarUrl}
                      size="md"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold truncate">{parsed.data.displayName}</div>
                      <div className="text-xs font-mono-ltr" style={{ color: 'var(--tg-accent)' }}>
                        @{makeShortCode('u', parsed.data.ed25519Public)}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-2 border-t" style={{ borderColor: 'var(--tg-border)' }}>
                    <span style={{ color: 'var(--tg-text-secondary)' }}>نمادهای تأیید:</span>
                    <span className="text-base tracking-widest">
                      {computeSafetyEmojis(identity.ed25519Public, parsed.data.ed25519Public).join(' ')}
                    </span>
                  </div>
                  {isSelf(parsed.data.ed25519Public) && (
                    <p className="text-[11px]" style={{ color: 'var(--tg-warn)' }}>
                      این لینک متعلق به خود شماست.
                    </p>
                  )}
                  {isExisting(parsed.data.ed25519Public) && (
                    <p className="text-[11px]" style={{ color: 'var(--tg-green)' }}>
                      این مخاطب قبلاً در فهرست شماست.
                    </p>
                  )}
                </div>
              )}

              {parsed?.kind === 'group' && (
                <div className="p-3.5 rounded-2xl border flex items-center gap-3" style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}>
                  <Avatar name={parsed.data.title} color={parsed.data.avatarColor} kind="group" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold truncate">{parsed.data.title}</div>
                    <div className="text-xs" style={{ color: 'var(--tg-text-secondary)' }}>
                      دعوت به گروه
                    </div>
                  </div>
                </div>
              )}

              {parsed?.kind === 'channel' && (
                <div className="p-3.5 rounded-2xl border flex items-center gap-3" style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}>
                  <Avatar name={parsed.data.title} color={parsed.data.avatarColor} kind="channel" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-bold truncate">{parsed.data.title}</div>
                    <div className="text-xs" style={{ color: 'var(--tg-text-secondary)' }}>
                      {parsed.data.allowMemberPosts ? 'کانال عمومی گفتگو' : 'کانال رسمی اطلاع‌رسانی'}
                    </div>
                  </div>
                </div>
              )}

              <button
                type="button"
                disabled={
                  resolving ||
                  !parsed ||
                  parsed.kind === 'invalid' ||
                  (parsed.kind === 'contact' && isSelf(parsed.data.ed25519Public))
                }
                onClick={handleConfirmCode}
                className="w-full py-3 rounded-2xl text-sm font-bold text-white disabled:opacity-45 cursor-pointer"
                style={{ backgroundColor: 'var(--tg-accent)' }}
              >
                {parsed?.kind === 'group'
                  ? 'پیوستن به گروه'
                  : parsed?.kind === 'channel'
                    ? 'عضویت در کانال'
                    : 'افزودن به مخاطبان'}
              </button>

              <button
                type="button"
                onClick={copyMyLink}
                className="w-full py-2.5 rounded-2xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
                style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-accent)' }}
              >
                <Share2 size={14} /> کپی لینک کوتاه من ({myShortCode})
              </button>
            </>
          )}

          {tab === 'nearby' && (
            <div className="space-y-3">
              <div
                className="p-3.5 rounded-2xl border space-y-2.5"
                style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
              >
                <div className="flex items-center justify-between">
                  <div className="font-bold inline-flex items-center gap-1.5">
                    <Radar size={15} style={{ color: 'var(--tg-accent)' }} />
                    کد اتصال نزدیک
                  </div>
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                    style={{
                      backgroundColor: relayLive ? 'var(--tg-green-soft)' : 'var(--tg-warn-soft)',
                      color: relayLive ? 'var(--tg-green)' : 'var(--tg-warn)',
                    }}
                  >
                    {relayLive ? 'آماده' : 'در حال اتصال'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                  یک کد ۴ تا ۶ رقمی بسازید و به فرد کنار خود بگویید؛ وقتی هر دو همان کد را بزنید، همدیگر را پیدا می‌کنید.
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    inputMode="numeric"
                    value={roomInput}
                    onChange={(e) => setRoomInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="4821"
                    className="flex-1 px-3 py-2 rounded-xl border outline-none text-center font-mono-ltr tracking-[0.3em] text-sm"
                    style={{ backgroundColor: 'var(--tg-bg)', borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
                  />
                  <button
                    type="button"
                    disabled={roomInput.length < 4}
                    onClick={() => onJoinNearbyRoom(roomInput)}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
                    style={{ backgroundColor: 'var(--tg-accent)' }}
                  >
                    پیوستن
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const code = String(Math.floor(1000 + Math.random() * 9000));
                      setRoomInput(code);
                      onJoinNearbyRoom(code);
                    }}
                    className="flex-1 py-2 rounded-xl border text-[11px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
                  >
                    <RefreshCw size={12} /> ساخت کد تصادفی
                  </button>
                  {nearbyRoomCode && (
                    <button
                      type="button"
                      onClick={onLeaveNearbyRoom}
                      className="px-3 py-2 rounded-xl text-[11px] font-bold cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-danger-soft)', color: 'var(--tg-danger)' }}
                    >
                      خروج ({toFaDigits(nearbyRoomCode)})
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between">
                <span className="text-[11px]" style={{ color: 'var(--tg-text-secondary)' }}>
                  افراد نزدیک ({toFaDigits(nearbyPeers.length)})
                </span>
                <button
                  type="button"
                  onClick={handleScan}
                  className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-xl cursor-pointer"
                  style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
                >
                  <RefreshCw size={12} className={scanning ? 'animate-spin' : ''} /> جستجوی دوباره
                </button>
              </div>

              {nearbyPeers.length === 0 ? (
                <div
                  className="rounded-2xl p-5 border text-center space-y-2"
                  style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                >
                  <Radar size={26} className="mx-auto opacity-55" style={{ color: 'var(--tg-accent)' }} />
                  <p className="text-xs font-semibold">هنوز کسی پیدا نشد</p>
                  <p className="text-[11px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                    کد اتصال بالا را با دوستتان یکسان وارد کنید، یا برای امتحان روی همین دستگاه یک تب دوم باز کنید.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenSecondDevice();
                    }}
                    className="w-full py-2.5 rounded-xl text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--tg-accent)' }}
                  >
                    <Smartphone size={14} /> باز کردن گوشی دوم
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  {nearbyPeers.map((peer) => {
                    const added = isExisting(peer.card.ed25519Public);
                    const emojis = computeSafetyEmojis(identity.ed25519Public, peer.card.ed25519Public);
                    return (
                      <div
                        key={peer.tabId}
                        className="p-3 rounded-2xl border flex items-center gap-3"
                        style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                      >
                        <Avatar name={peer.card.displayName} color={peer.card.avatarColor} src={peer.card.avatarUrl} online />
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-bold truncate">{peer.card.displayName}</div>
                          <div className="flex items-center gap-2 text-[11px]" style={{ color: 'var(--tg-text-secondary)' }}>
                            <span className="font-mono-ltr">@{makeShortCode('u', peer.card.ed25519Public)}</span>
                            <span className="inline-flex items-center gap-0.5">
                              {peer.medium === 'wifi-direct' ? <Wifi size={11} /> : <Bluetooth size={11} />}
                              نزدیک
                            </span>
                          </div>
                          <div className="text-sm mt-0.5 tracking-widest">{emojis.join(' ')}</div>
                        </div>
                        <button
                          type="button"
                          disabled={added}
                          onClick={() => {
                            onAddContactCard(peer.card, true);
                            onClose();
                          }}
                          className="px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          style={{
                            backgroundColor: added ? 'var(--tg-green-soft)' : 'var(--tg-accent)',
                            color: added ? 'var(--tg-green)' : '#ffffff',
                          }}
                        >
                          {added ? <><Check size={13} /> اضافه‌شد</> : 'افزودن'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {tab === 'phone' && (
            <div className="space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={readDeviceContacts}
                  disabled={readingPhoneBook}
                  className="flex-1 py-2.5 rounded-xl text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                  style={{ backgroundColor: 'var(--tg-accent)' }}
                >
                  {readingPhoneBook ? <Loader2 size={14} className="animate-spin" /> : <BookUser size={14} />}
                  خواندن دفتر تلفن گوشی
                </button>
                <button
                  type="button"
                  onClick={() => vcardRef.current?.click()}
                  className="px-3 py-2.5 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
                >
                  <Phone size={14} /> فایل مخاطبین
                </button>
                <input
                  ref={vcardRef}
                  type="file"
                  accept=".vcf,text/vcard,text/x-vcard"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) importVCard(file);
                  }}
                />
              </div>

              {phoneError && (
                <div
                  className="text-[11px] leading-relaxed p-2.5 rounded-xl"
                  style={{ backgroundColor: 'var(--tg-warn-soft)', color: 'var(--tg-warn)' }}
                >
                  {phoneError}
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={manualName}
                  onChange={(e) => setManualName(e.target.value)}
                  placeholder="نام مخاطب"
                  className="flex-1 px-3 py-2 rounded-xl border text-xs outline-none"
                  style={{ backgroundColor: 'var(--tg-search-bg)', borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
                />
                <input
                  type="text"
                  value={manualPhone}
                  onChange={(e) => setManualPhone(e.target.value)}
                  placeholder="شماره تلفن"
                  inputMode="tel"
                  dir="ltr"
                  className="w-32 px-3 py-2 rounded-xl border text-xs outline-none font-mono-ltr"
                  style={{ backgroundColor: 'var(--tg-search-bg)', borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
                />
                <button
                  type="button"
                  onClick={addManualEntry}
                  disabled={!manualName.trim() || !manualPhone.trim()}
                  className="px-3 rounded-xl text-xs font-bold border disabled:opacity-40 cursor-pointer"
                  style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-accent)' }}
                >
                  +
                </button>
              </div>

              {phoneBook.length === 0 ? (
                <div
                  className="rounded-2xl p-5 border text-center"
                  style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                >
                  <BookUser size={26} className="mx-auto mb-2 opacity-55" style={{ color: 'var(--tg-accent)' }} />
                  <p className="text-xs font-semibold">دفتر تلفن خالی است</p>
                  <p className="text-[11px] mt-1 leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                    مخاطبان گوشی را انتخاب کنید و لینک کوتاه دعوت را برایشان بفرستید. هیچ شماره‌ای به سروری ارسال نمی‌شود.
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5 max-h-64 overflow-y-auto tg-scroll">
                  {phoneBook.map((entry) => (
                    <div
                      key={entry.id}
                      className="flex items-center gap-2.5 p-2.5 rounded-xl border"
                      style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                    >
                      <div
                        className="w-8 h-8 rounded-full flex items-center justify-center text-white text-[11px] font-bold shrink-0"
                        style={{ background: 'linear-gradient(135deg,#4fa8f6,#247bd7)' }}
                      >
                        {entry.name.slice(0, 2)}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-bold truncate">{entry.name}</div>
                        <div className="text-[10.5px] font-mono-ltr" style={{ color: 'var(--tg-text-secondary)' }}>
                          {entry.phone}
                        </div>
                      </div>
                      {entry.invitedAt ? (
                        <span className="text-[10px] font-bold inline-flex items-center gap-1" style={{ color: 'var(--tg-green)' }}>
                          <Check size={11} /> دعوت شد
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => copyInvite({ name: entry.name, phone: entry.phone })}
                          className="px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
                        >
                          {copiedEntryId === entry.phone ? <Check size={11} /> : <Copy size={11} />}
                          {copiedEntryId === entry.phone ? 'کپی شد' : 'دعوت'}
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
