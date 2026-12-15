import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  BookUser,
  Megaphone,
  Plus,
  Search,
  ShieldCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { formatChatListTimeFa, toFaDigits } from '../core/encoding';
import type { Chat, Contact } from '../core/types';
import { Avatar } from './Avatar';

interface ContactsModalProps {
  open: boolean;
  contacts: Contact[];
  chats: Chat[];
  onClose: () => void;
  onOpenChat: (chatId: string) => void;
  onOpenContactChat: (contactId: string) => void;
  onAddContact: () => void;
  onCreateGroup: () => void;
  onCreateChannel: () => void;
  onInviteContact: (contact: Contact) => void;
}

type ContactsTab = 'contacts' | 'groups' | 'channels';

export const ContactsModal: React.FC<ContactsModalProps> = ({
  open,
  contacts,
  chats,
  onClose,
  onOpenChat,
  onOpenContactChat,
  onAddContact,
  onCreateGroup,
  onCreateChannel,
  onInviteContact,
}) => {
  const [tab, setTab] = useState<ContactsTab>('contacts');
  const [query, setQuery] = useState('');

  const groups = useMemo(() => chats.filter((c) => c.kind === 'group'), [chats]);
  const channels = useMemo(() => chats.filter((c) => c.kind === 'channel'), [chats]);

  const filteredContacts = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return contacts;
    return contacts.filter(
      (c) =>
        c.displayName.toLowerCase().includes(q) ||
        c.handle.toLowerCase().includes(q) ||
        (c.phone || '').includes(q)
    );
  }, [contacts, query]);

  const filteredGroups = useMemo(() => filterByName(groups, query), [groups, query]);
  const filteredChannels = useMemo(() => filterByName(channels, query), [channels, query]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex flex-col md:hidden"
      style={{ backgroundColor: 'var(--tg-bg)' }}
    >
      <header
        className="flex items-center gap-2 px-3 h-14 shrink-0 border-b"
        style={{ borderColor: 'var(--tg-border)', backgroundColor: 'var(--tg-bg)' }}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="بستن مخاطبین"
          className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
          style={{ color: 'var(--tg-text-secondary)' }}
        >
          <ArrowRight size={20} />
        </button>
        <h1 className="flex-1 text-base font-bold">مخاطبین</h1>
        <button
          type="button"
          onClick={onAddContact}
          aria-label="افزودن مخاطب"
          className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer"
          style={{ color: 'var(--tg-accent)' }}
        >
          <UserPlus size={20} />
        </button>
      </header>

      <div className="px-3 pt-2 shrink-0">
        <div
          className="flex items-center gap-2 px-3.5 h-10 rounded-full"
          style={{ backgroundColor: 'var(--tg-search-bg)' }}
        >
          <Search size={16} style={{ color: 'var(--tg-text-muted)' }} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="جستجوی نام یا شناسه"
            className="flex-1 bg-transparent text-sm outline-none"
            style={{ color: 'var(--tg-text)' }}
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="پاک کردن">
              <X size={15} style={{ color: 'var(--tg-text-muted)' }} />
            </button>
          )}
        </div>
      </div>

      <div
        className="flex items-center gap-1 px-3 mt-1 border-b shrink-0"
        style={{ borderColor: 'var(--tg-border)' }}
      >
        {[
          { id: 'contacts' as const, label: `مخاطبین (${toFaDigits(contacts.length)})` },
          { id: 'groups' as const, label: `گروه‌ها (${toFaDigits(groups.length)})` },
          { id: 'channels' as const, label: `کانال‌ها (${toFaDigits(channels.length)})` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className="relative px-3 py-2.5 text-xs font-semibold whitespace-nowrap cursor-pointer"
            style={{ color: tab === item.id ? 'var(--tg-accent)' : 'var(--tg-text-secondary)' }}
          >
            {item.label}
            {tab === item.id && (
              <span
                className="absolute bottom-0 right-2 left-2 h-[3px] rounded-t-full"
                style={{ backgroundColor: 'var(--tg-accent)' }}
              />
            )}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto tg-scroll p-2 pb-24">
        {tab === 'contacts' && (
          <>
            <button
              type="button"
              onClick={onAddContact}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-right cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            >
              <span
                className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: 'var(--tg-accent)' }}
              >
                <Plus size={20} />
              </span>
              <span className="text-sm font-semibold" style={{ color: 'var(--tg-accent)' }}>
                افزودن مخاطب جدید / افراد نزدیک
              </span>
            </button>
            <button
              type="button"
              onClick={onCreateGroup}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-right cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            >
              <span
                className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0"
                style={{ background: 'linear-gradient(135deg,#56c271,#2b9848)' }}
              >
                <Users size={19} />
              </span>
              <span className="text-sm font-semibold">ساخت گروه جدید</span>
            </button>
            <button
              type="button"
              onClick={onCreateChannel}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-right cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            >
              <span
                className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0"
                style={{ background: 'linear-gradient(135deg,#3390ec,#1c6cc0)' }}
              >
                <Megaphone size={19} />
              </span>
              <span className="text-sm font-semibold">ساخت کانال جدید</span>
            </button>

            <div className="text-[11px] font-bold px-3 pt-3 pb-1" style={{ color: 'var(--tg-text-secondary)' }}>
              مخاطبان شما
            </div>
            {filteredContacts.length === 0 ? (
              <EmptyState
                icon={<BookUser size={26} />}
                title="هنوز مخاطبی ندارید"
                hint="با لینک دعوت، افراد نزدیک یا دفتر تلفن مخاطب اضافه کنید."
              />
            ) : (
              filteredContacts.map((contact) => (
                <div
                  key={contact.id}
                  className="flex items-center gap-3 px-3 py-2 rounded-2xl hover:bg-[var(--tg-bg-hover)]"
                >
                  <button
                    type="button"
                    onClick={() => onOpenContactChat(contact.id)}
                    className="flex items-center gap-3 flex-1 min-w-0 text-right cursor-pointer"
                  >
                    <Avatar
                      name={contact.displayName}
                      color={contact.avatarColor}
                      src={contact.avatarUrl}
                      online={contact.isNearbyOnline}
                    />
                    <span className="flex-1 min-w-0">
                      <span className="flex items-center gap-1">
                        <span className="text-sm font-semibold truncate" style={{ color: 'var(--tg-text)' }}>
                          {contact.displayName}
                        </span>
                        {contact.verified && <ShieldCheck size={13} style={{ color: 'var(--tg-green)' }} />}
                        {contact.isSimulatedPeer && (
                          <span
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                            style={{ backgroundColor: 'var(--tg-warn-soft)', color: 'var(--tg-warn)' }}
                          >
                            آزمایشی
                          </span>
                        )}
                      </span>
                      <span className="block text-[11px] font-mono-ltr truncate" style={{ color: 'var(--tg-text-secondary)' }}>
                        {contact.handle}
                      </span>
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onInviteContact(contact)}
                    className="px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold shrink-0 cursor-pointer"
                    style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
                  >
                    دعوت
                  </button>
                </div>
              ))
            )}
          </>
        )}

        {tab === 'groups' && (
          <>
            <button
              type="button"
              onClick={onCreateGroup}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-right cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            >
              <span
                className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: 'var(--tg-accent)' }}
              >
                <Plus size={20} />
              </span>
              <span className="text-sm font-semibold" style={{ color: 'var(--tg-accent)' }}>
                گروه جدید بسازید و لینک دعوت بفرستید
              </span>
            </button>
            {filteredGroups.length === 0 ? (
              <EmptyState icon={<Users size={26} />} title="گروهی نیست" hint="اولین گروه خود را بسازید و اعضا را با لینک دعوت اضافه کنید." />
            ) : (
              filteredGroups.map((chat) => (
                <ChatRow key={chat.id} chat={chat} onOpen={() => onOpenChat(chat.id)} />
              ))
            )}
          </>
        )}

        {tab === 'channels' && (
          <>
            <button
              type="button"
              onClick={onCreateChannel}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-right cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            >
              <span
                className="w-11 h-11 rounded-full flex items-center justify-center text-white shrink-0"
                style={{ backgroundColor: 'var(--tg-accent)' }}
              >
                <Plus size={20} />
              </span>
              <span className="text-sm font-semibold" style={{ color: 'var(--tg-accent)' }}>
                ساخت کانال جدید
              </span>
            </button>
            {filteredChannels.length === 0 ? (
              <EmptyState icon={<Megaphone size={26} />} title="کانالی نیست" hint="کانال بسازید و لینک اشتراک را برای مخاطبان بفرستید." />
            ) : (
              filteredChannels.map((chat) => (
                <ChatRow key={chat.id} chat={chat} onOpen={() => onOpenChat(chat.id)} />
              ))
            )}
          </>
        )}
      </div>
    </div>
  );
};

const ChatRow: React.FC<{ chat: Chat; onOpen: () => void }> = ({ chat, onOpen }) => (
  <button
    type="button"
    onClick={onOpen}
    className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl text-right cursor-pointer hover:bg-[var(--tg-bg-hover)]"
  >
    <Avatar name={chat.title} color={chat.avatarColor} src={chat.avatarUrl} kind={chat.kind} />
    <span className="flex-1 min-w-0">
      <span className="flex items-center gap-1">
        <span className="text-sm font-semibold truncate" style={{ color: 'var(--tg-text)' }}>
          {chat.title}
        </span>
        {chat.kind === 'channel' && <BadgeCheck size={13} style={{ color: 'var(--tg-accent)' }} />}
        {chat.isOwner && (
          <span
            className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
            style={{ backgroundColor: 'var(--tg-green-soft)', color: 'var(--tg-green)' }}
          >
            مالک
          </span>
        )}
      </span>
      <span className="block text-[11px] truncate" style={{ color: 'var(--tg-text-secondary)' }}>
        {chat.kind === 'group'
          ? `${toFaDigits(chat.members?.length || 0)} عضو`
          : `${toFaDigits(chat.estimatedSubscribers || 1)} مشترک`}
      </span>
    </span>
    <span className="text-[10.5px] tabular-nums shrink-0" style={{ color: 'var(--tg-text-muted)' }}>
      {formatChatListTimeFa(chat.lastMessageAt)}
    </span>
  </button>
);

const EmptyState: React.FC<{ icon: React.ReactNode; title: string; hint: string }> = ({ icon, title, hint }) => (
  <div className="flex flex-col items-center justify-center text-center py-12 px-6">
    <span className="mb-2 opacity-50" style={{ color: 'var(--tg-accent)' }}>
      {icon}
    </span>
    <span className="text-sm font-semibold">{title}</span>
    <span className="text-[11px] mt-1 leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
      {hint}
    </span>
  </div>
);

function filterByName(list: Chat[], query: string): Chat[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter(
    (c) => c.title.toLowerCase().includes(q) || (c.channelHandle || '').toLowerCase().includes(q)
  );
}
