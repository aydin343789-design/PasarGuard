import React, { useState } from 'react';
import { Check, KeyRound, Megaphone, ShieldCheck, Users, X } from 'lucide-react';
import { AVATAR_GRADIENTS, toFaDigits } from '../core/encoding';
import type { ChannelRole, Contact } from '../core/types';
import { Avatar } from './Avatar';
import { AvatarPicker } from './AvatarPicker';

interface CreateGroupChannelModalProps {
  mode: 'group' | 'channel' | null;
  contacts: Contact[];
  onClose: () => void;
  onCreateGroup: (params: {
    title: string;
    description: string;
    avatarColor: string;
    memberIds: string[];
    inviteApproval: boolean;
    avatarUrl?: string;
  }) => void;
  onCreateChannel: (params: {
    title: string;
    handle: string;
    description: string;
    avatarColor: string;
    avatarUrl?: string;
    channelRole: ChannelRole;
  }) => void;
}

export const CreateGroupChannelModal: React.FC<CreateGroupChannelModalProps> = ({
  mode,
  contacts,
  onClose,
  onCreateGroup,
  onCreateChannel,
}) => {
  const [title, setTitle] = useState('');
  const [handle, setHandle] = useState('');
  const [description, setDescription] = useState('');
  const [avatarColor, setAvatarColor] = useState(AVATAR_GRADIENTS[0]);
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(undefined);
  const [channelRole, setChannelRole] = useState<ChannelRole>('announcement');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [inviteApproval, setInviteApproval] = useState(false);

  if (!mode) return null;

  const isGroup = mode === 'group';

  const toggleMember = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    if (isGroup) {
      onCreateGroup({
        title: cleanTitle,
        description: description.trim(),
        avatarColor,
        memberIds: selectedIds,
        inviteApproval,
        avatarUrl,
      });
    } else {
      onCreateChannel({
        title: cleanTitle,
        handle: handle.trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9_]/g, '').toLowerCase(),
        description: description.trim(),
        avatarColor,
        avatarUrl,
        channelRole,
      });
    }
    setTitle('');
    setHandle('');
    setDescription('');
    setSelectedIds([]);
    setInviteApproval(false);
    setAvatarUrl(undefined);
    onClose();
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
            {isGroup ? (
              <Users size={17} style={{ color: 'var(--tg-accent)' }} />
            ) : (
              <Megaphone size={17} style={{ color: 'var(--tg-accent)' }} />
            )}
            <span>{isGroup ? 'ساخت گروه جدید' : 'ساخت کانال جدید'}</span>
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

        <form onSubmit={handleSubmit} className="p-5 overflow-y-auto tg-scroll space-y-4">
          <div className="flex items-center gap-3.5">
            <AvatarPicker
              name={title || (isGroup ? 'گروه' : 'کانال')}
              color={avatarColor}
              src={avatarUrl}
              kind={isGroup ? 'group' : 'channel'}
              size="lg"
              label={isGroup ? 'عکس گروه' : 'عکس کانال'}
              onChange={setAvatarUrl}
            />
            <div className="flex-1 space-y-2">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={isGroup ? 'نام گروه (مثلاً خانواده)' : 'نام کانال (مثلاً اخبار محلی)'}
                maxLength={48}
                autoFocus
                className="w-full px-3.5 py-2.5 rounded-xl border text-sm font-medium outline-none"
                style={{
                  backgroundColor: 'var(--tg-search-bg)',
                  borderColor: 'var(--tg-border)',
                  color: 'var(--tg-text)',
                }}
              />
              <div className="flex items-center gap-1.5">
                {AVATAR_GRADIENTS.map((grad) => (
                  <button
                    key={grad}
                    type="button"
                    onClick={() => setAvatarColor(grad)}
                    className="w-5 h-5 rounded-full cursor-pointer transition-transform"
                    style={{
                      background: grad,
                      transform: avatarColor === grad ? 'scale(1.22)' : 'scale(1)',
                      boxShadow: avatarColor === grad ? '0 0 0 2px var(--tg-modal-bg), 0 0 0 3.5px var(--tg-accent)' : 'none',
                    }}
                    aria-label="انتخاب رنگ آواتار"
                  />
                ))}
              </div>
            </div>
          </div>

          {!isGroup && (
            <div>
              <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--tg-text-secondary)' }}>
                شناسه کوتاه اختیاری (لاتین)
              </label>
              <input
                type="text"
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="my_gereh_channel"
                dir="ltr"
                className="w-full px-3.5 py-2.5 rounded-xl border text-xs font-mono-ltr outline-none"
                style={{
                  backgroundColor: 'var(--tg-search-bg)',
                  borderColor: 'var(--tg-border)',
                  color: 'var(--tg-text)',
                }}
              />
            </div>
          )}

          {!isGroup && (
            <div className="space-y-1.5">
              <div className="text-xs font-semibold" style={{ color: 'var(--tg-text-secondary)' }}>
                نوع کانال
              </div>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { id: 'announcement' as const, label: 'رسمی (فقط مدیران)' },
                  { id: 'broadcast' as const, label: 'عمومی (گفتگوی آزاد)' },
                ].map((role) => (
                  <button
                    key={role.id}
                    type="button"
                    onClick={() => setChannelRole(role.id)}
                    className="py-2 rounded-xl border text-[11px] font-bold cursor-pointer"
                    style={{
                      borderColor: channelRole === role.id ? 'var(--tg-accent)' : 'var(--tg-border)',
                      backgroundColor: channelRole === role.id ? 'var(--tg-accent-soft)' : 'var(--tg-search-bg)',
                      color: channelRole === role.id ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
                    }}
                  >
                    {role.label}
                  </button>
                ))}
              </div>
              <p className="text-[10.5px] leading-relaxed" style={{ color: 'var(--tg-text-muted)' }}>
                شما به‌عنوان مالک شناخته می‌شوید و کلید خصوصی انتشار با نام شما روی این دستگاه ذخیره می‌شود.
              </p>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold mb-1" style={{ color: 'var(--tg-text-secondary)' }}>
              توضیحات (اختیاری)
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isGroup
                  ? 'موضوع گروه را بنویسید…'
                  : 'معرفی کوتاه کانال برای مشترکان…'
              }
              className="w-full px-3.5 py-2 rounded-xl border text-xs outline-none resize-none"
              style={{
                backgroundColor: 'var(--tg-search-bg)',
                borderColor: 'var(--tg-border)',
                color: 'var(--tg-text)',
              }}
            />
          </div>

          {isGroup && (
            <>
              <label
                className="flex items-center justify-between px-3.5 py-2.5 rounded-2xl border text-xs cursor-pointer"
                style={{ borderColor: 'var(--tg-border)', backgroundColor: 'var(--tg-code-bg)' }}
              >
                <span className="font-medium">تأیید مدیر پیش از عضویت با لینک</span>
                <input
                  type="checkbox"
                  checked={inviteApproval}
                  onChange={(e) => setInviteApproval(e.target.checked)}
                  className="accent-[var(--tg-accent)] w-4 h-4"
                />
              </label>

              {contacts.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold" style={{ color: 'var(--tg-text-secondary)' }}>
                    انتخاب اعضای اولیه ({toFaDigits(selectedIds.length)} نفر)
                  </div>
                  <div className="max-h-40 overflow-y-auto tg-scroll space-y-1">
                    {contacts.map((c) => {
                      const checked = selectedIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleMember(c.id)}
                          className="w-full px-3 py-2 rounded-xl flex items-center gap-2.5 text-right cursor-pointer border transition-colors"
                          style={{
                            borderColor: checked ? 'var(--tg-accent)' : 'transparent',
                            backgroundColor: checked ? 'var(--tg-accent-soft)' : 'var(--tg-search-bg)',
                          }}
                        >
                          <Avatar name={c.displayName} color={c.avatarColor} src={c.avatarUrl} size="sm" />
                          <div className="flex-1 min-w-0">
                            <div className="text-xs font-bold truncate">{c.displayName}</div>
                            <div className="text-[10.5px] font-mono-ltr opacity-75">{c.handle}</div>
                          </div>
                          <div
                            className="w-5 h-5 rounded-full flex items-center justify-center border"
                            style={{
                              backgroundColor: checked ? 'var(--tg-accent)' : 'transparent',
                              borderColor: checked ? 'var(--tg-accent)' : 'var(--tg-text-muted)',
                              color: '#fff',
                            }}
                          >
                            {checked && <Check size={12} />}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}

          <div
            className="rounded-2xl p-3 text-[11px] leading-relaxed flex items-start gap-2"
            style={{ backgroundColor: 'var(--tg-green-soft)', color: 'var(--tg-green)' }}
          >
            {isGroup ? (
              <KeyRound size={15} className="shrink-0 mt-0.5" />
            ) : (
              <ShieldCheck size={15} className="shrink-0 mt-0.5" />
            )}
            <span>
              {isGroup
                ? 'پس از ساخت گروه، یک لینک کوتاه دعوت دریافت می‌کنید تا مخاطبان خود را دعوت کنید.'
                : 'شما مالک این کانال هستید و می‌توانید با لینک کوتاه، مخاطبان را برای عضویت دعوت کنید.'}
            </span>
          </div>

          <button
            type="submit"
            disabled={!title.trim()}
            className="w-full py-3 rounded-2xl text-sm font-bold text-white disabled:opacity-45 cursor-pointer"
            style={{ backgroundColor: 'var(--tg-accent)' }}
          >
            {isGroup ? 'ساخت گروه رمزشده' : 'ساخت کانال امضاشده'}
          </button>
        </form>
      </div>
    </div>
  );
};
