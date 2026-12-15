import React, { useState } from 'react';
import { Check, Link2, Send, Megaphone, Users, X } from 'lucide-react';
import { toFaDigits } from '../core/encoding';
import type { Chat, Contact } from '../core/types';
import { Avatar } from './Avatar';

interface ShareInviteModalProps {
  chat: Chat | null;
  contacts: Contact[];
  onClose: () => void;
  onShare: (contactIds: string[]) => void;
  onCopyLink: () => void;
}

export const ShareInviteModal: React.FC<ShareInviteModalProps> = ({
  chat,
  contacts,
  onClose,
  onShare,
  onCopyLink,
}) => {
  const [selected, setSelected] = useState<string[]>([]);
  if (!chat) return null;

  const toggle = (id: string) =>
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const isGroup = chat.kind === 'group';

  return (
    <div
      className="fixed inset-0 z-[55] flex items-center justify-center p-4"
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
            {isGroup ? (
              <Users size={17} style={{ color: 'var(--tg-accent)' }} />
            ) : (
              <Megaphone size={17} style={{ color: 'var(--tg-accent)' }} />
            )}
            <span>دعوت مخاطبان به {isGroup ? 'گروه' : 'کانال'}</span>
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

        <div className="p-4 overflow-y-auto tg-scroll space-y-3 text-xs">
          <div
            className="flex items-center gap-3 p-3 rounded-2xl border"
            style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
          >
            <Avatar name={chat.title} color={chat.avatarColor} src={chat.avatarUrl} kind={chat.kind} />
            <div className="min-w-0 flex-1">
              <div className="text-sm font-bold truncate">{chat.title}</div>
              <div style={{ color: 'var(--tg-text-secondary)' }}>
                {isGroup
                  ? `${toFaDigits(chat.members?.length || 1)} عضو`
                  : `${toFaDigits(chat.estimatedSubscribers || 1)} مشترک`}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onCopyLink}
            className="w-full py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer border"
            style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-accent)' }}
          >
            <Link2 size={14} /> کپی لینک دعوت برای ارسال در پیام‌رسان دیگر
          </button>

          <div className="text-[11px] font-bold pt-1" style={{ color: 'var(--tg-text-secondary)' }}>
            یا مستقیم برای مخاطبان گره بفرستید:
          </div>

          {contacts.length === 0 ? (
            <div
              className="p-4 rounded-2xl text-center text-[11px] leading-relaxed"
              style={{ backgroundColor: 'var(--tg-code-bg)', color: 'var(--tg-text-secondary)' }}
            >
              هنوز مخاطبی ندارید. از «افزودن مخاطب» با لینک دعوت یا دفتر تلفن مخاطب اضافه کنید.
            </div>
          ) : (
            <div className="space-y-1 max-h-64 overflow-y-auto tg-scroll">
              {contacts.map((contact) => {
                const checked = selected.includes(contact.id);
                return (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => toggle(contact.id)}
                    className="w-full flex items-center gap-2.5 p-2 rounded-xl border text-right cursor-pointer"
                    style={{
                      borderColor: checked ? 'var(--tg-accent)' : 'transparent',
                      backgroundColor: checked ? 'var(--tg-accent-soft)' : 'var(--tg-search-bg)',
                    }}
                  >
                    <Avatar
                      name={contact.displayName}
                      color={contact.avatarColor}
                      src={contact.avatarUrl}
                      size="sm"
                    />
                    <span className="flex-1 min-w-0">
                      <span className="block text-xs font-bold truncate">{contact.displayName}</span>
                      <span className="block text-[10px] font-mono-ltr opacity-70">{contact.handle}</span>
                    </span>
                    <span
                      className="w-5 h-5 rounded-full border flex items-center justify-center"
                      style={{
                        borderColor: checked ? 'var(--tg-accent)' : 'var(--tg-text-muted)',
                        backgroundColor: checked ? 'var(--tg-accent)' : 'transparent',
                        color: '#fff',
                      }}
                    >
                      {checked && <Check size={12} />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            disabled={selected.length === 0}
            onClick={() => {
              onShare(selected);
              onClose();
            }}
            className="w-full py-3 rounded-2xl text-sm font-bold text-white disabled:opacity-45 inline-flex items-center justify-center gap-2 cursor-pointer"
            style={{ backgroundColor: 'var(--tg-accent)' }}
          >
            <Send size={15} className="rotate-180" />
            ارسال دعوت به {toFaDigits(selected.length)} مخاطب
          </button>
        </div>
      </div>
    </div>
  );
};
