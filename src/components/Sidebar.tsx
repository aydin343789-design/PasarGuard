import React, { useMemo, useRef, useState, useEffect } from 'react';
import {
  BadgeCheck,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Image as ImageIcon,
  Lock,
  Megaphone,
  Menu,
  Mic,
  Pencil,
  Pin,
  Search,
  Smartphone,
  UserPlus,
  Users,
  VolumeX,
  X,
} from 'lucide-react';
import { formatChatListTimeFa, toFaDigits } from '../core/encoding';
import type { Chat, ChatFolder, ChatMessage, Contact, TransportConfig } from '../core/types';
import { Avatar } from './Avatar';

interface SidebarProps {
  chats: Chat[];
  contacts: Contact[];
  messages: Record<string, ChatMessage[]>;
  activeChatId: string | null;
  transport: TransportConfig;
  relayLive: boolean;
  compact?: boolean;
  duplicateTabDetected: boolean;
  isolatedMode: boolean;
  onSelectChat: (chatId: string) => void;
  onOpenDrawer: () => void;
  onOpenAddContact: () => void;
  onOpenCreateGroup: () => void;
  onOpenCreateChannel: () => void;
  onSwitchToSecondDevice: () => void;
  onDismissDuplicateBanner: () => void;
}

const FOLDERS: { id: ChatFolder; label: string }[] = [
  { id: 'all', label: 'همه' },
  { id: 'direct', label: 'خصوصی' },
  { id: 'group', label: 'گروه‌ها' },
  { id: 'channel', label: 'کانال‌ها' },
];

export const Sidebar: React.FC<SidebarProps> = ({
  chats,
  contacts,
  messages,
  activeChatId,
  transport,
  relayLive,
  compact = false,
  duplicateTabDetected,
  isolatedMode,
  onSelectChat,
  onOpenDrawer,
  onOpenAddContact,
  onOpenCreateGroup,
  onOpenCreateChannel,
  onSwitchToSecondDevice,
  onDismissDuplicateBanner,
}) => {
  const [folder, setFolder] = useState<ChatFolder>('all');
  const [query, setQuery] = useState('');
  const [fabOpen, setFabOpen] = useState(false);
  const fabRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (fabRef.current && !fabRef.current.contains(e.target as Node)) {
        setFabOpen(false);
      }
    };
    if (fabOpen) document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [fabOpen]);

  const contactById = useMemo(() => {
    const map = new Map<string, Contact>();
    contacts.forEach((c) => map.set(c.id, c));
    return map;
  }, [contacts]);

  const unreadByFolder = useMemo(() => {
    const counts: Record<ChatFolder, number> = { all: 0, direct: 0, group: 0, channel: 0 };
    for (const chat of chats) {
      if (chat.muted || chat.unreadCount <= 0) continue;
      counts.all += chat.unreadCount;
      if (chat.kind === 'direct') counts.direct += chat.unreadCount;
      if (chat.kind === 'group') counts.group += chat.unreadCount;
      if (chat.kind === 'channel') counts.channel += chat.unreadCount;
    }
    return counts;
  }, [chats]);

  const filteredChats = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...chats]
      .filter((chat) => {
        if (folder !== 'all') {
          if (folder === 'direct' && chat.kind !== 'direct' && chat.kind !== 'saved') return false;
          if (folder === 'group' && chat.kind !== 'group') return false;
          if (folder === 'channel' && chat.kind !== 'channel') return false;
        }
        if (!q) return true;
        if (chat.title.toLowerCase().includes(q)) return true;
        if (chat.subtitle?.toLowerCase().includes(q)) return true;
        if (chat.channelHandle?.toLowerCase().includes(q)) return true;
        const list = messages[chat.id] || [];
        return list.some((m) => m.text.toLowerCase().includes(q));
      })
      .sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.lastMessageAt - a.lastMessageAt;
      });
  }, [chats, folder, query, messages]);

  const renderPreview = (chat: Chat, last?: ChatMessage) => {
    if (!last) {
      return <span>هنوز پیامی ثبت نشده است</span>;
    }
    if (last.isSystem) {
      return <span className="italic opacity-85">{last.text}</span>;
    }
    const prefix =
      chat.kind === 'group'
        ? last.outgoing
          ? 'شما: '
          : `${last.senderName.split(' ')[0]}: `
        : '';

    if (last.media) {
      const icon =
        last.media.kind === 'image' ? (
          <ImageIcon size={13} className="shrink-0" />
        ) : last.media.kind === 'voice' ? (
          <Mic size={13} className="shrink-0" />
        ) : (
          <FileText size={13} className="shrink-0" />
        );
      const label =
        last.media.kind === 'image'
          ? last.text || 'عکس'
          : last.media.kind === 'voice'
            ? 'پیام صوتی'
            : last.media.name;
      return (
        <span className="inline-flex items-center gap-1 truncate">
          {prefix && <span className="font-medium opacity-90">{prefix}</span>}
          {icon}
          <span className="truncate">{label}</span>
        </span>
      );
    }
    return (
      <span className="truncate">
        {prefix && <span className="font-medium opacity-90">{prefix}</span>}
        {last.text}
      </span>
    );
  };

  return (
    <aside
      className="relative flex flex-col h-full w-full md:w-[350px] lg:w-[376px] shrink-0 border-l"
      style={{
        backgroundColor: 'var(--tg-bg)',
        borderColor: 'var(--tg-border)',
      }}
    >
      {/* Top Telegram Bar */}
      <div className="flex items-center gap-2 px-3 pt-2.5 pb-1.5">
        <button
          type="button"
          onClick={onOpenDrawer}
          aria-label="منو"
          className="w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer hover:bg-[var(--tg-bg-hover)]"
          style={{ color: 'var(--tg-text-secondary)' }}
        >
          <Menu size={21} />
        </button>

        <div
          className="flex-1 flex items-center gap-2 px-3.5 h-10 rounded-full border border-transparent focus-within:border-[var(--tg-accent)] transition-colors"
          style={{ backgroundColor: 'var(--tg-search-bg)' }}
        >
          <Search size={16} style={{ color: 'var(--tg-text-muted)' }} className="shrink-0" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجو در گره"
            className="w-full bg-transparent text-sm outline-none"
            style={{ color: 'var(--tg-text)' }}
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="پاک کردن جستجو"
              className="cursor-pointer"
              style={{ color: 'var(--tg-text-muted)' }}
            >
              <X size={15} />
            </button>
          )}
        </div>

        <span
          title={relayLive ? 'متصل' : 'در حال اتصال…'}
          className={`w-2.5 h-2.5 rounded-full shrink-0 mx-1 ${relayLive ? '' : 'anim-pulse-dot'}`}
          style={{
            backgroundColor: !transport.online
              ? 'var(--tg-danger)'
              : relayLive
                ? 'var(--tg-green)'
                : 'var(--tg-warn)',
          }}
        />
      </div>

      {/* Isolated device subtle indicator or duplicate-tab P2P helper */}
      {isolatedMode && (
        <div
          className="mx-3 mt-1 px-3 py-1.5 rounded-xl flex items-center justify-between text-[11px] font-medium"
          style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
        >
          <span className="inline-flex items-center gap-1.5">
            <Smartphone size={13} />
            حالت گوشی دوم (هویت جداگانه این تب)
          </span>
        </div>
      )}

      {duplicateTabDetected && !isolatedMode && (
        <div
          className="mx-3 mt-1.5 px-3 py-2 rounded-2xl flex items-center gap-2 text-xs border"
          style={{
            backgroundColor: 'var(--tg-accent-soft)',
            borderColor: 'transparent',
            color: 'var(--tg-text)',
          }}
        >
          <Smartphone size={16} style={{ color: 'var(--tg-accent)' }} className="shrink-0" />
          <div className="flex-1 min-w-0 leading-snug text-[11px]">
            تب دیگری باز است. برای تست واقعی گوشی‌به‌گوشی، این تب را مستقل کنید:
            <button
              type="button"
              onClick={onSwitchToSecondDevice}
              className="mr-1 font-bold underline cursor-pointer"
              style={{ color: 'var(--tg-accent)' }}
            >
              ساخت گوشی دوم
            </button>
          </div>
          <button
            type="button"
            onClick={onDismissDuplicateBanner}
            aria-label="بستن اعلان"
            className="cursor-pointer opacity-60 hover:opacity-100"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Telegram Chat Folders */}
      <div
        className="flex items-center gap-1 px-3 mt-1 border-b overflow-x-auto no-scrollbar"
        style={{ borderColor: 'var(--tg-border)' }}
      >
        {FOLDERS.map((tab) => {
          const active = folder === tab.id;
          const unread = unreadByFolder[tab.id];
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFolder(tab.id)}
              className="relative px-3 py-2.5 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer"
              style={{ color: active ? 'var(--tg-accent)' : 'var(--tg-text-secondary)' }}
            >
              <span>{tab.label}</span>
              {unread > 0 && (
                <span
                  className="min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center tabular-nums text-white"
                  style={{
                    backgroundColor: active ? 'var(--tg-accent)' : 'var(--tg-text-muted)',
                  }}
                >
                  {toFaDigits(unread)}
                </span>
              )}
              {active && (
                <span
                  className="absolute bottom-0 right-2 left-2 h-[3px] rounded-t-full"
                  style={{ backgroundColor: 'var(--tg-accent)' }}
                />
              )}
            </button>
          );
        })}
      </div>

      {/* Chat List */}
      <div className="flex-1 overflow-y-auto tg-scroll p-1.5 pb-24 md:pb-1.5">
        {filteredChats.length === 0 ? (
          <div className="flex flex-col items-center justify-center text-center py-14 px-6">
            <p className="text-sm font-semibold" style={{ color: 'var(--tg-text-secondary)' }}>
              {query ? 'گفتگویی پیدا نشد' : 'این پوشه خالی است'}
            </p>
            <p className="text-xs mt-1" style={{ color: 'var(--tg-text-muted)' }}>
              {query
                ? 'عبارت دیگری را امتحان کنید.'
                : 'از دکمه مداد پایین برای شروع گفتگوی جدید، ساخت گروه یا کانال استفاده کنید.'}
            </p>
          </div>
        ) : (
          filteredChats.map((chat) => {
            const active = chat.id === activeChatId;
            const chatMsgs = messages[chat.id] || [];
            const last = chatMsgs[chatMsgs.length - 1];
            const contact = chat.contactId ? contactById.get(chat.contactId) : undefined;
            const isOnline = Boolean(contact?.isNearbyOnline && transport.online);

            return (
              <button
                key={chat.id}
                type="button"
                onClick={() => onSelectChat(chat.id)}
                className={`w-full flex items-center gap-3 px-2.5 rounded-2xl text-right transition-colors cursor-pointer ${compact ? 'py-1.5' : 'py-2.5'}`}
                style={{
                  backgroundColor: active ? 'var(--tg-bg-active)' : 'transparent',
                }}
                onMouseEnter={(e) => {
                  if (!active) e.currentTarget.style.backgroundColor = 'var(--tg-bg-hover)';
                }}
                onMouseLeave={(e) => {
                  if (!active) e.currentTarget.style.backgroundColor = 'transparent';
                }}
              >
                <Avatar
                  name={chat.title}
                  color={chat.avatarColor}
                  src={chat.avatarUrl}
                  kind={chat.kind}
                  size={compact ? 'sm' : 'md'}
                  online={isOnline}
                />

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 min-w-0">
                      {chat.kind === 'direct' && (
                        <Lock
                          size={12}
                          className="shrink-0"
                          style={{ color: active ? '#d9f2ff' : 'var(--tg-green)' }}
                        />
                      )}
                      {chat.kind === 'group' && (
                        <Users
                          size={13}
                          className="shrink-0"
                          style={{ color: active ? '#e2f1ff' : 'var(--tg-text-secondary)' }}
                        />
                      )}
                      {chat.kind === 'channel' && (
                        <Megaphone
                          size={13}
                          className="shrink-0"
                          style={{ color: active ? '#e2f1ff' : 'var(--tg-text-secondary)' }}
                        />
                      )}
                      <span
                        className="text-[14px] font-semibold truncate"
                        style={{ color: active ? '#ffffff' : 'var(--tg-text)' }}
                      >
                        {chat.title}
                      </span>
                      {chat.kind === 'channel' && (
                        <BadgeCheck
                          size={14}
                          className="shrink-0"
                          style={{ color: active ? '#d9f2ff' : 'var(--tg-accent)' }}
                        />
                      )}
                      {chat.muted && (
                        <VolumeX
                          size={13}
                          className="shrink-0 opacity-70"
                          style={{ color: active ? '#ffffff' : 'var(--tg-text-muted)' }}
                        />
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {last && last.outgoing && !last.isSystem && (
                        <span style={{ color: active ? '#d9f2ff' : 'var(--tg-green)' }}>
                          {last.status === 'queued' ? (
                            <Clock size={12} />
                          ) : last.status === 'relayed' ? (
                            <Check size={14} />
                          ) : (
                            <CheckCheck size={14} />
                          )}
                        </span>
                      )}
                      <span
                        className="text-[11px] tabular-nums"
                        style={{ color: active ? 'rgba(255,255,255,0.82)' : 'var(--tg-text-muted)' }}
                      >
                        {formatChatListTimeFa(last?.timestamp || chat.lastMessageAt)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 mt-1">
                    <div
                      className="text-[13px] truncate min-w-0 flex-1"
                      style={{ color: active ? 'rgba(255,255,255,0.88)' : 'var(--tg-text-secondary)' }}
                    >
                      {renderPreview(chat, last)}
                    </div>

                    {chat.unreadCount > 0 ? (
                      <span
                        className="min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums"
                        style={{
                          backgroundColor: active
                            ? '#ffffff'
                            : chat.muted
                              ? 'var(--tg-text-muted)'
                              : 'var(--tg-accent)',
                          color: active ? 'var(--tg-accent)' : '#ffffff',
                        }}
                      >
                        {toFaDigits(chat.unreadCount)}
                      </span>
                    ) : chat.pinned ? (
                      <Pin
                        size={13}
                        className="shrink-0 -rotate-45 opacity-70"
                        style={{ color: active ? '#ffffff' : 'var(--tg-text-muted)' }}
                      />
                    ) : null}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Telegram Floating Action Button (bottom-left in RTL) */}
      <div ref={fabRef} className="absolute bottom-20 md:bottom-5 left-5 z-30">
        {fabOpen && (
          <div
            className="absolute bottom-16 left-0 w-56 rounded-2xl py-1.5 shadow-xl border anim-modal"
            style={{
              backgroundColor: 'var(--tg-modal-bg)',
              borderColor: 'var(--tg-border)',
            }}
          >
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                onOpenAddContact();
              }}
              className="w-full px-4 py-2.5 flex items-center gap-3 text-sm font-medium hover:bg-[var(--tg-bg-hover)] transition-colors cursor-pointer"
              style={{ color: 'var(--tg-text)' }}
            >
              <UserPlus size={18} style={{ color: 'var(--tg-text-secondary)' }} />
              <span>مخاطب جدید / نزدیک</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                onOpenCreateGroup();
              }}
              className="w-full px-4 py-2.5 flex items-center gap-3 text-sm font-medium hover:bg-[var(--tg-bg-hover)] transition-colors cursor-pointer"
              style={{ color: 'var(--tg-text)' }}
            >
              <Users size={18} style={{ color: 'var(--tg-text-secondary)' }} />
              <span>گروه جدید</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                onOpenCreateChannel();
              }}
              className="w-full px-4 py-2.5 flex items-center gap-3 text-sm font-medium hover:bg-[var(--tg-bg-hover)] transition-colors cursor-pointer"
              style={{ color: 'var(--tg-text)' }}
            >
              <Megaphone size={18} style={{ color: 'var(--tg-text-secondary)' }} />
              <span>کانال جدید</span>
            </button>

          </div>
        )}

        <button
          type="button"
          onClick={() => setFabOpen((v) => !v)}
          aria-label="ایجاد گفتگوی جدید"
          className="w-13 h-13 rounded-full text-white flex items-center justify-center shadow-lg transition-transform active:scale-95 cursor-pointer"
          style={{ backgroundColor: 'var(--tg-accent)' }}
        >
          {fabOpen ? <X size={22} /> : <Pencil size={21} />}
        </button>
      </div>
    </aside>
  );
};
