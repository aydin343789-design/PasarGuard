import React, { useEffect, useMemo, useState } from 'react';
import {
  BadgeCheck,
  Check,
  Copy,
  Link2,
  LogOut,
  Pencil,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  computeSafetyEmojis,
  encodeChannelInvite,
  encodeGroupInvite,
} from '../core/crypto';
import { toFaDigits } from '../core/encoding';
import { buildCompactWebLink, buildShortWebLink, makeShortCode } from '../core/shortLinks';
import type {
  ChannelSettings,
  Chat,
  ChatInviteCard,
  Contact,
  LocalIdentity,
} from '../core/types';
import { Avatar } from './Avatar';
import { AvatarPicker } from './AvatarPicker';

interface ChatInfoDrawerProps {
  open: boolean;
  identity: LocalIdentity;
  chat: Chat | null;
  contact?: Contact;
  allContacts: Contact[];
  onClose: () => void;
  onToggleVerifyContact: (contactId: string) => void;
  onToggleMute: (chatId: string) => void;
  onAddMemberToGroup: (chatId: string, contactId: string) => void;
  onRemoveMemberFromGroup: (chatId: string, memberId: string) => void;
  onUpdateChannelInfo: (chatId: string, patch: { title?: string; description?: string }) => void;
  onUpdateChatAvatar: (chatId: string, avatarUrl: string | undefined) => void;
  onUpdateChannelSettings: (chatId: string, patch: Partial<ChannelSettings>) => void;
  onToggleChannelAdmin: (chatId: string, contactId: string) => void;
  onDeleteChat: (chatId: string) => void;
  onShareInvite: (chatId: string) => void;
  onPublishShortLink: (code: string, payload: string) => void;
  contactInvites?: ChatInviteCard[];
  onJoinInviteCard: (payload: string) => void;
  onNotify: (msg: string) => void;
}

export const ChatInfoDrawer: React.FC<ChatInfoDrawerProps> = ({
  open,
  identity,
  chat,
  contact,
  allContacts,
  onClose,
  onToggleVerifyContact,
  onToggleMute,
  onAddMemberToGroup,
  onRemoveMemberFromGroup,
  onUpdateChannelInfo,
  onUpdateChatAvatar,
  onUpdateChannelSettings,
  onToggleChannelAdmin,
  onDeleteChat,
  onShareInvite,
  onPublishShortLink,
  contactInvites,
  onJoinInviteCard,
  onNotify,
}) => {
  const [showAddMember, setShowAddMember] = useState(false);
  const [showAddAdmin, setShowAddAdmin] = useState(false);
  const [editingChannel, setEditingChannel] = useState(false);
  const [channelTitle, setChannelTitle] = useState('');
  const [channelDescription, setChannelDescription] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setChannelTitle(chat?.title || '');
    setChannelDescription(chat?.description || '');
    setEditingChannel(false);
    setConfirmDelete(false);
    setShowAddMember(false);
    setShowAddAdmin(false);
  }, [chat?.id, chat?.title, chat?.description]);

  const safetyEmojis = useMemo(() => {
    if (!contact) return [];
    return computeSafetyEmojis(identity.ed25519Public, contact.ed25519Public);
  }, [identity.ed25519Public, contact]);

  const inviteMeta = useMemo(() => {
    if (!chat) return null;
    if (chat.kind === 'group' && chat.senderKey) {
      const payload = encodeGroupInvite({
        v: 1,
        kind: 'group-invite',
        groupId: chat.id,
        title: chat.title,
        description: chat.description,
        avatarColor: chat.avatarColor,
        senderKey: chat.senderKey,
        members: [],
        inviteApproval: chat.inviteApproval,
      });
      const code = makeShortCode('g', `${chat.id}:${chat.senderKey.keyId}`);
      return {
        code,
        payload,
        shortUrl: buildShortWebLink(code),
        offlineUrl: buildCompactWebLink(payload),
      };
    }
    if (chat.kind === 'channel' && chat.channelId && chat.channelPubKey) {
      const allowMemberPosts = chat.channelSettings?.onlyAdminsPost === false;
      const payload = encodeChannelInvite({
        v: 1,
        kind: 'channel-invite',
        channelId: chat.channelId,
        title: chat.title,
        description: chat.description,
        avatarColor: chat.avatarColor,
        channelPubKey: chat.channelPubKey,
        channelHandle: chat.channelHandle,
        estimatedSubscribers: chat.estimatedSubscribers || 1,
        channelRole: chat.channelRole,
        allowMemberPosts,
      });
      const code = makeShortCode('c', chat.channelPubKey);
      return {
        code,
        payload,
        shortUrl: buildShortWebLink(code),
        offlineUrl: buildCompactWebLink(payload),
      };
    }
    return null;
  }, [chat]);

  useEffect(() => {
    if (open && inviteMeta) {
      onPublishShortLink(inviteMeta.code, inviteMeta.payload);
    }
  }, [open, inviteMeta, onPublishShortLink]);

  if (!open || !chat) return null;

  const isAdmin = Boolean(chat.adminIds?.includes(identity.id));
  const canManage = Boolean(chat.isOwner || isAdmin);

  const addableContacts =
    chat.kind === 'group'
      ? allContacts.filter((c) => !(chat.members || []).some((m) => m.id === c.id))
      : [];

  const adminContacts = allContacts.filter((c) => (chat.adminIds || []).includes(c.id));
  const nonAdminContacts = allContacts.filter((c) => !(chat.adminIds || []).includes(c.id));

  const copyText = (val: string, label: string) => {
    if (inviteMeta) onPublishShortLink(inviteMeta.code, inviteMeta.payload);
    navigator.clipboard?.writeText(val);
    onNotify(`${label} کپی شد.`);
  };

  return (
    <aside
      className="fixed inset-y-0 left-0 z-40 w-[330px] max-w-[92vw] lg:static lg:z-10 flex flex-col border-r shadow-xl lg:shadow-none h-full"
      style={{
        backgroundColor: 'var(--tg-bg)',
        borderColor: 'var(--tg-border)',
      }}
    >
      <div
        className="h-15 px-4 flex items-center justify-between border-b shrink-0"
        style={{ borderColor: 'var(--tg-border)' }}
      >
        <h3 className="text-sm font-bold" style={{ color: 'var(--tg-text)' }}>
          {chat.kind === 'direct'
            ? 'اطلاعات مخاطب'
            : chat.kind === 'group'
              ? 'اطلاعات گروه'
              : chat.kind === 'channel'
                ? canManage
                  ? 'مدیریت کانال'
                  : 'اطلاعات کانال'
                : 'پیام‌های ذخیره‌شده'}
        </h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="بستن"
          className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
          style={{ color: 'var(--tg-text-secondary)' }}
        >
          <X size={18} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto tg-scroll p-4 space-y-4">
        {/* Single clean profile header */}
        <div className="flex flex-col items-center text-center pt-2">
          {(chat.kind === 'group' || chat.kind === 'channel') && canManage ? (
            <AvatarPicker
              name={chat.title}
              color={chat.avatarColor}
              src={chat.avatarUrl}
              kind={chat.kind}
              size="xl"
              label={chat.kind === 'group' ? 'تغییر عکس گروه' : 'تغییر عکس کانال'}
              onChange={(avatarUrl) => onUpdateChatAvatar(chat.id, avatarUrl)}
              onNotify={onNotify}
            />
          ) : (
            <Avatar name={chat.title} color={chat.avatarColor} src={chat.avatarUrl} kind={chat.kind} size="xl" />
          )}

          <div className="flex items-center gap-1.5 mt-3">
            <h4 className="text-base font-bold" style={{ color: 'var(--tg-text)' }}>
              {chat.title}
            </h4>
            {chat.kind === 'channel' && <BadgeCheck size={16} style={{ color: 'var(--tg-accent)' }} />}
          </div>

          {contact && (
            <button
              type="button"
              onClick={() => copyText(makeShortCode('u', contact.ed25519Public), 'کد مخاطب')}
              className="mt-0.5 text-xs font-mono-ltr inline-flex items-center gap-1 cursor-pointer"
              style={{ color: 'var(--tg-accent)' }}
            >
              @{makeShortCode('u', contact.ed25519Public)}
              <Copy size={11} />
            </button>
          )}

          {chat.kind === 'channel' && chat.channelHandle && (
            <span className="mt-0.5 text-xs font-mono-ltr" style={{ color: 'var(--tg-accent)' }}>
              @{chat.channelHandle}
            </span>
          )}

          {(chat.kind === 'channel' || chat.kind === 'group') && (
            <span
              className="mt-2 px-3 py-0.5 rounded-full text-[10.5px] font-bold inline-flex items-center gap-1"
              style={{
                backgroundColor: chat.isOwner
                  ? 'var(--tg-green-soft)'
                  : isAdmin
                    ? 'var(--tg-accent-soft)'
                    : 'var(--tg-search-bg)',
                color: chat.isOwner
                  ? 'var(--tg-green)'
                  : isAdmin
                    ? 'var(--tg-accent)'
                    : 'var(--tg-text-secondary)',
              }}
            >
              <ShieldCheck size={11} />
              {chat.isOwner
                ? `مالک: ${identity.displayName}`
                : isAdmin
                  ? 'مدیر'
                  : chat.kind === 'channel'
                    ? 'مشترک'
                    : 'عضو'}
            </span>
          )}

          {chat.description && (
            <p className="text-xs mt-2 leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
              {chat.description}
            </p>
          )}
        </div>

        {/* Notifications toggle */}
        <button
          type="button"
          onClick={() => onToggleMute(chat.id)}
          className="w-full px-3.5 py-2.5 rounded-2xl flex items-center justify-between text-xs font-semibold border cursor-pointer hover:bg-[var(--tg-bg-hover)]"
          style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
        >
          <span className="inline-flex items-center gap-2">
            {chat.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            اعلان‌ها
          </span>
          <span style={{ color: chat.muted ? 'var(--tg-text-muted)' : 'var(--tg-green)' }}>
            {chat.muted ? 'بی‌صدا' : 'فعال'}
          </span>
        </button>

        {/* Direct chat: shared invites & 4-emoji verification */}
        {chat.kind === 'direct' && contact && (contactInvites?.length || 0) > 0 && (
          <div className="space-y-2">
            <div className="text-[11px] font-bold" style={{ color: 'var(--tg-text-secondary)' }}>
              گروه و کانال‌های {contact.displayName}
            </div>
            {contactInvites!.map((invite) => (
              <div
                key={invite.payload.slice(0, 24)}
                className="p-2.5 rounded-2xl border flex items-center gap-2.5"
                style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
              >
                <Avatar
                  name={invite.title}
                  color={invite.avatarColor}
                  kind={invite.kind === 'group' ? 'group' : 'channel'}
                  size="sm"
                />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold truncate">{invite.title}</div>
                  <div className="text-[10.5px]" style={{ color: 'var(--tg-text-secondary)' }}>
                    {invite.membersLabel}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onJoinInviteCard(invite.payload)}
                  className="px-2.5 py-1.5 rounded-lg text-[10.5px] font-bold text-white cursor-pointer shrink-0"
                  style={{ backgroundColor: 'var(--tg-accent)' }}
                >
                  عضویت
                </button>
              </div>
            ))}
          </div>
        )}

        {chat.kind === 'direct' && contact && (
          <div
            className="rounded-2xl p-3.5 border space-y-2.5"
            style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold inline-flex items-center gap-1.5" style={{ color: 'var(--tg-text)' }}>
                <ShieldCheck size={15} style={{ color: 'var(--tg-green)' }} />
                تأیید امنیت گفتگو
              </span>
              {contact.verified && (
                <span
                  className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                  style={{ backgroundColor: 'var(--tg-green-soft)', color: 'var(--tg-green)' }}
                >
                  تأییدشده
                </span>
              )}
            </div>
            <div
              className="flex items-center justify-center gap-3 py-2.5 rounded-xl text-2xl border"
              style={{ backgroundColor: 'var(--tg-bg)', borderColor: 'var(--tg-border)' }}
            >
              {safetyEmojis.map((em, i) => (
                <span key={i}>{em}</span>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
              اگر این ۴ نماد با گوشی {contact.displayName} یکی باشد، گفتگوی شما کاملاً امن است.
            </p>
            <button
              type="button"
              onClick={() => onToggleVerifyContact(contact.id)}
              className="w-full py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
              style={{
                backgroundColor: contact.verified ? 'var(--tg-bg-hover)' : 'var(--tg-green)',
                color: contact.verified ? 'var(--tg-text)' : '#ffffff',
              }}
            >
              <Check size={14} />
              {contact.verified ? 'لغو تأیید' : 'تأیید مخاطب'}
            </button>
          </div>
        )}

        {/* Short Invite Link Card (Group & Channel) */}
        {inviteMeta && (
          <div
            className="rounded-2xl p-3.5 border space-y-2.5 text-xs"
            style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold inline-flex items-center gap-1.5">
                <Link2 size={14} style={{ color: 'var(--tg-accent)' }} />
                {chat.kind === 'group' ? 'لینک کوتاه دعوت گروه' : 'لینک کوتاه اشتراک کانال'}
              </span>
              <button
                type="button"
                onClick={() => copyText(inviteMeta.code, 'کد کوتاه')}
                className="font-mono-ltr text-[11px] font-bold px-2 py-0.5 rounded-lg cursor-pointer"
                style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
              >
                {inviteMeta.code}
              </button>
            </div>
            <div
              className="font-mono-ltr text-[11px] truncate px-2.5 py-2 rounded-xl selectable"
              style={{ backgroundColor: 'var(--tg-bg)', color: 'var(--tg-text)' }}
            >
              {inviteMeta.shortUrl}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => copyText(inviteMeta.shortUrl, 'لینک کوتاه دعوت')}
                className="flex-1 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: 'var(--tg-accent)' }}
              >
                <Copy size={13} />
                کپی لینک کوتاه
              </button>
              <button
                type="button"
                onClick={() => onShareInvite(chat.id)}
                className="flex-1 py-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
                style={{
                  backgroundColor: 'var(--tg-bg)',
                  borderColor: 'var(--tg-border)',
                  color: 'var(--tg-text)',
                }}
              >
                <UserPlus size={13} />
                دعوت مخاطبان
              </button>
            </div>
            <button
              type="button"
              onClick={() => copyText(inviteMeta.offlineUrl, 'لینک مستقیم آفلاین')}
              className="w-full text-[10.5px] text-center cursor-pointer opacity-70 hover:opacity-100"
              style={{ color: 'var(--tg-text-secondary)' }}
            >
              کپی لینک مستقیم (بدون نیاز به اتصال همزمان)
            </button>
          </div>
        )}

        {/* Group Members */}
        {chat.kind === 'group' && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold" style={{ color: 'var(--tg-text-secondary)' }}>
                اعضا ({toFaDigits(chat.members?.length || 1)})
              </span>
              {canManage && addableContacts.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAddMember((v) => !v)}
                  className="text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                  style={{ color: 'var(--tg-accent)' }}
                >
                  <UserPlus size={13} />
                  افزودن عضو
                </button>
              )}
            </div>

            {showAddMember && addableContacts.length > 0 && (
              <div
                className="rounded-2xl p-2 border space-y-1"
                style={{ borderColor: 'var(--tg-border)', backgroundColor: 'var(--tg-code-bg)' }}
              >
                {addableContacts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => {
                      onAddMemberToGroup(chat.id, c.id);
                      setShowAddMember(false);
                    }}
                    className="w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 hover:bg-[var(--tg-bg-hover)] text-right cursor-pointer"
                  >
                    <Avatar name={c.displayName} color={c.avatarColor} src={c.avatarUrl} size="xs" />
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-semibold truncate">{c.displayName}</div>
                    </div>
                    <UserPlus size={14} style={{ color: 'var(--tg-accent)' }} />
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-1">
              {(chat.members || []).map((m) => (
                <div
                  key={m.id}
                  className="flex items-center gap-2.5 px-2 py-2 rounded-xl hover:bg-[var(--tg-bg-hover)]"
                >
                  <Avatar name={m.displayName} color={m.avatarColor} src={m.avatarUrl} size="sm" />
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-semibold truncate">
                      {m.displayName} {m.id === identity.id ? '(شما)' : ''}
                    </div>
                  </div>
                  <span
                    className="text-[10px] font-semibold px-2 py-0.5 rounded-full"
                    style={{
                      backgroundColor:
                        m.role === 'owner' ? 'var(--tg-accent-soft)' : 'var(--tg-search-bg)',
                      color: m.role === 'owner' ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
                    }}
                  >
                    {m.role === 'owner' ? 'مالک' : m.role === 'admin' ? 'مدیر' : 'عضو'}
                  </span>
                  {chat.isOwner && m.id !== identity.id && (
                    <button
                      type="button"
                      onClick={() => onRemoveMemberFromGroup(chat.id, m.id)}
                      title="حذف عضو"
                      className="p-1.5 rounded-lg hover:bg-[var(--tg-danger-soft)] cursor-pointer"
                      style={{ color: 'var(--tg-danger)' }}
                    >
                      <UserMinus size={14} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Channel management (strictly owner & appointed admins) */}
        {chat.kind === 'channel' && (
          <>
            <div
              className="p-3.5 rounded-2xl border space-y-2.5 text-xs"
              style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
            >
              <div className="flex justify-between tabular-nums">
                <span className="inline-flex items-center gap-1" style={{ color: 'var(--tg-text-secondary)' }}>
                  <Users size={13} /> مشترکان
                </span>
                <span className="font-bold">
                  {toFaDigits((chat.estimatedSubscribers || 1).toLocaleString('en-US'))}
                </span>
              </div>
              <div className="flex justify-between">
                <span style={{ color: 'var(--tg-text-secondary)' }}>نوع کانال</span>
                <span className="font-semibold">
                  {chat.channelSettings?.onlyAdminsPost === false ? 'عمومی (گفتگوی آزاد)' : 'رسمی (فقط مالک و مدیران)'}
                </span>
              </div>

              {canManage && (
                <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--tg-border)' }}>
                  {editingChannel ? (
                    <div className="space-y-2">
                      <input
                        type="text"
                        value={channelTitle}
                        onChange={(e) => setChannelTitle(e.target.value)}
                        placeholder="عنوان کانال"
                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                        style={{
                          backgroundColor: 'var(--tg-bg)',
                          borderColor: 'var(--tg-border)',
                          color: 'var(--tg-text)',
                        }}
                      />
                      <textarea
                        rows={3}
                        value={channelDescription}
                        onChange={(e) => setChannelDescription(e.target.value)}
                        placeholder="توضیحات کانال"
                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none resize-none"
                        style={{
                          backgroundColor: 'var(--tg-bg)',
                          borderColor: 'var(--tg-border)',
                          color: 'var(--tg-text)',
                        }}
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            if (!channelTitle.trim()) return;
                            onUpdateChannelInfo(chat.id, {
                              title: channelTitle.trim(),
                              description: channelDescription.trim(),
                            });
                            setEditingChannel(false);
                            onNotify('اطلاعات کانال ذخیره شد.');
                          }}
                          className="flex-1 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          style={{ backgroundColor: 'var(--tg-accent)' }}
                        >
                          <Save size={13} /> ذخیره
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingChannel(false);
                            setChannelTitle(chat.title);
                            setChannelDescription(chat.description || '');
                          }}
                          className="px-3 py-2 rounded-xl text-xs font-semibold border cursor-pointer"
                          style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text-secondary)' }}
                        >
                          انصراف
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setEditingChannel(true)}
                      className="w-full py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer border"
                      style={{
                        borderColor: 'var(--tg-border)',
                        backgroundColor: 'var(--tg-bg)',
                        color: 'var(--tg-accent)',
                      }}
                    >
                      <Pencil size={13} /> ویرایش عنوان و توضیحات
                    </button>
                  )}
                </div>
              )}

              {canManage && (
                <div className="pt-2 border-t space-y-2" style={{ borderColor: 'var(--tg-border)' }}>
                  <div className="font-bold text-[11px]">تنظیمات کانال</div>
                  {[
                    {
                      key: 'onlyAdminsPost' as const,
                      label: 'فقط مالک و مدیران پیام بفرستند',
                      value: chat.channelSettings?.onlyAdminsPost ?? true,
                    },
                    {
                      key: 'signatureEnabled' as const,
                      label: 'نمایش نام نویسنده روی پست',
                      value: chat.channelSettings?.signatureEnabled ?? true,
                    },
                    {
                      key: 'notifySubscribers' as const,
                      label: 'اعلان به مشترکان',
                      value: chat.channelSettings?.notifySubscribers ?? true,
                    },
                  ].map((row) => (
                    <label key={row.key} className="flex items-center justify-between gap-2 text-[11px] cursor-pointer">
                      <span>{row.label}</span>
                      <input
                        type="checkbox"
                        checked={row.value}
                        onChange={(e) => onUpdateChannelSettings(chat.id, { [row.key]: e.target.checked })}
                        className="w-4 h-4 accent-[var(--tg-accent)]"
                      />
                    </label>
                  ))}
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span>حالت آرام</span>
                    <select
                      value={chat.channelSettings?.slowModeSeconds ?? 0}
                      onChange={(e) =>
                        onUpdateChannelSettings(chat.id, { slowModeSeconds: Number(e.target.value) })
                      }
                      className="px-2 py-1 rounded-lg border text-[11px]"
                      style={{ backgroundColor: 'var(--tg-bg)', borderColor: 'var(--tg-border)' }}
                    >
                      <option value={0}>خاموش</option>
                      <option value={30}>۳۰ ثانیه</option>
                      <option value={300}>۵ دقیقه</option>
                      <option value={3600}>۱ ساعت</option>
                    </select>
                  </div>
                </div>
              )}
            </div>

            {/* Channel Admins — visible to owner only */}
            {chat.isOwner && (
              <div
                className="p-3.5 rounded-2xl border space-y-2 text-xs"
                style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold inline-flex items-center gap-1.5">
                    <UserCheck size={14} style={{ color: 'var(--tg-accent)' }} />
                    مدیران کانال ({toFaDigits(adminContacts.length + 1)})
                  </span>
                  {nonAdminContacts.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowAddAdmin((v) => !v)}
                      className="text-[11px] font-bold cursor-pointer"
                      style={{ color: 'var(--tg-accent)' }}
                    >
                      + افزودن مدیر
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between py-1">
                  <span className="text-[11.5px] font-semibold">{identity.displayName} (شما)</span>
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                    style={{ backgroundColor: 'var(--tg-green-soft)', color: 'var(--tg-green)' }}
                  >
                    مالک
                  </span>
                </div>

                {adminContacts.map((c) => (
                  <div key={c.id} className="flex items-center justify-between gap-2 py-1">
                    <span className="text-[11.5px] truncate">{c.displayName}</span>
                    <button
                      type="button"
                      onClick={() => onToggleChannelAdmin(chat.id, c.id)}
                      className="text-[10.5px] font-semibold px-2 py-0.5 rounded-lg cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-danger-soft)', color: 'var(--tg-danger)' }}
                    >
                      عزل
                    </button>
                  </div>
                ))}

                {showAddAdmin && nonAdminContacts.length > 0 && (
                  <div className="pt-2 border-t space-y-1" style={{ borderColor: 'var(--tg-border)' }}>
                    {nonAdminContacts.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          onToggleChannelAdmin(chat.id, c.id);
                          setShowAddAdmin(false);
                        }}
                        className="w-full flex items-center justify-between px-2 py-1.5 rounded-xl hover:bg-[var(--tg-bg-hover)] text-right cursor-pointer"
                      >
                        <span className="text-[11.5px]">{c.displayName}</span>
                        <span className="text-[10.5px] font-bold" style={{ color: 'var(--tg-accent)' }}>
                          تعیین به عنوان مدیر
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {allContacts.length === 0 && (
                  <p className="text-[10.5px]" style={{ color: 'var(--tg-text-muted)' }}>
                    ابتدا مخاطبی اضافه کنید تا بتوانید او را مدیر کانال کنید.
                  </p>
                )}
              </div>
            )}

            {/* Delete / Leave */}
            <div
              className="p-3 rounded-2xl border text-[11px]"
              style={{ borderColor: 'var(--tg-danger-soft)', backgroundColor: 'var(--tg-danger-soft)' }}
            >
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="w-full py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{ backgroundColor: 'var(--tg-danger)', color: '#fff' }}
                >
                  {chat.isOwner ? <Trash2 size={13} /> : <LogOut size={13} />}
                  {chat.isOwner ? 'حذف کانال' : 'ترک کانال'}
                </button>
              ) : (
                <div className="space-y-2">
                  <div className="font-bold" style={{ color: 'var(--tg-danger)' }}>
                    {chat.isOwner ? 'کانال حذف شود؟' : 'از این کانال خارج می‌شوید؟'}
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onDeleteChat(chat.id);
                        onClose();
                        onNotify(chat.isOwner ? 'کانال حذف شد.' : 'از کانال خارج شدید.');
                      }}
                      className="flex-1 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-danger)' }}
                    >
                      تأیید
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-bg)', color: 'var(--tg-text)' }}
                    >
                      انصراف
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </aside>
  );
};
