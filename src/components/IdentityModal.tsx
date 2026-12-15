import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Link2, Share2, ShieldCheck, User, X } from 'lucide-react';
import { encodeContactCard, identityToCard } from '../core/crypto';
import { buildCompactWebLink, buildShortWebLink, makeShortCode } from '../core/shortLinks';
import type { LocalIdentity } from '../core/types';
import { AvatarPicker } from './AvatarPicker';

interface IdentityModalProps {
  open: boolean;
  identity: LocalIdentity;
  onClose: () => void;
  onUpdateIdentity: (patch: { displayName?: string; avatarUrl?: string }) => void;
  onPublishShortLink: (code: string, payload: string) => void;
  onNotify: (msg: string) => void;
}

export const IdentityModal: React.FC<IdentityModalProps> = ({
  open,
  identity,
  onClose,
  onUpdateIdentity,
  onPublishShortLink,
  onNotify,
}) => {
  const [qrUrl, setQrUrl] = useState<string>('');
  const [editingName, setEditingName] = useState(identity.displayName);
  const [copied, setCopied] = useState<'link' | 'code' | 'offline' | null>(null);

  const compactCard = useMemo(
    () => encodeContactCard({ ...identityToCard(identity), avatarUrl: undefined }),
    [identity]
  );

  const shortCode = useMemo(
    () => makeShortCode('u', identity.ed25519Public),
    [identity.ed25519Public]
  );

  const shortWebLink = useMemo(() => buildShortWebLink(shortCode), [shortCode]);
  const offlineWebLink = useMemo(() => buildCompactWebLink(compactCard), [compactCard]);

  useEffect(() => {
    setEditingName(identity.displayName);
  }, [identity.displayName, open]);

  // Publish the short code whenever the modal opens so anyone opening it right away resolves it
  useEffect(() => {
    if (!open) return;
    onPublishShortLink(shortCode, compactCard);
  }, [open, shortCode, compactCard, onPublishShortLink]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    // QR encodes the compact self-contained link (~60 chars) so scanning works even offline!
    QRCode.toDataURL(offlineWebLink, {
      width: 220,
      margin: 2,
      color: { dark: '#102336', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, offlineWebLink]);

  if (!open) return null;

  const copyValue = (value: string, kind: 'link' | 'code' | 'offline', label: string) => {
    onPublishShortLink(shortCode, compactCard);
    navigator.clipboard?.writeText(value);
    setCopied(kind);
    onNotify(label);
    setTimeout(() => setCopied(null), 1800);
  };

  const handleShare = async () => {
    onPublishShortLink(shortCode, compactCard);
    if (navigator.share) {
      try {
        await navigator.share({
          title: `افزودن ${identity.displayName} در گره`,
          text: `با این لینک کوتاه در گره به من پیام بده (کد: ${shortCode}):`,
          url: shortWebLink,
        });
        return;
      } catch {
        /* fallback to copy */
      }
    }
    copyValue(shortWebLink, 'link', 'لینک کوتاه دعوت کپی شد.');
  };

  const handleSaveName = () => {
    const clean = editingName.trim();
    if (clean && clean !== identity.displayName) {
      onUpdateIdentity({ displayName: clean });
      onNotify('نام نمایشی به‌روزرسانی شد.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--tg-overlay)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-3xl shadow-2xl border overflow-hidden anim-modal max-h-[92vh] flex flex-col"
        style={{ backgroundColor: 'var(--tg-modal-bg)', borderColor: 'var(--tg-border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-center justify-between border-b"
          style={{ borderColor: 'var(--tg-border)' }}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <User size={17} style={{ color: 'var(--tg-accent)' }} />
            <span>پروفایل و لینک دعوت من</span>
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

        <div className="p-5 overflow-y-auto tg-scroll space-y-4">
          <div className="flex items-center gap-3.5">
            <AvatarPicker
              name={identity.displayName}
              color={identity.avatarColor}
              src={identity.avatarUrl}
              size="lg"
              onChange={(avatarUrl) => onUpdateIdentity({ avatarUrl })}
              onNotify={onNotify}
              label="تغییر عکس"
            />
            <div className="flex-1 min-w-0">
              <input
                type="text"
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                onBlur={handleSaveName}
                onKeyDown={(e) => e.key === 'Enter' && handleSaveName()}
                className="text-base font-bold bg-transparent border-b border-transparent focus:border-[var(--tg-accent)] outline-none w-full"
                style={{ color: 'var(--tg-text)' }}
              />
              <div className="text-xs font-mono-ltr mt-0.5" style={{ color: 'var(--tg-accent)' }}>
                @{shortCode}
              </div>
              <div
                className="text-[11px] inline-flex items-center gap-1 mt-1"
                style={{ color: 'var(--tg-green)' }}
              >
                <ShieldCheck size={12} />
                حساب امن و بدون شماره تلفن
              </div>
            </div>
          </div>

          {/* QR Code */}
          <div className="flex flex-col items-center">
            <div className="p-2.5 rounded-2xl bg-white shadow-sm border" style={{ borderColor: '#e6ebee' }}>
              {qrUrl ? (
                <img src={qrUrl} alt="کد QR دعوت" className="w-40 h-40 block" />
              ) : (
                <div className="w-40 h-40 flex items-center justify-center text-xs text-slate-400">
                  در حال ساخت…
                </div>
              )}
            </div>
          </div>

          {/* Short 8-char invite code & short link */}
          <div
            className="rounded-2xl p-3.5 border space-y-2.5"
            style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold" style={{ color: 'var(--tg-text-secondary)' }}>
                کد کوتاه شما
              </span>
              <button
                type="button"
                onClick={() => copyValue(shortCode, 'code', 'کد کوتاه کپی شد.')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl font-mono-ltr text-sm font-bold tracking-wider cursor-pointer"
                style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
              >
                {copied === 'code' ? <Check size={13} /> : <Copy size={13} />}
                {shortCode}
              </button>
            </div>

            <div className="pt-2 border-t" style={{ borderColor: 'var(--tg-border)' }}>
              <div className="text-[11px] font-semibold mb-1" style={{ color: 'var(--tg-text-secondary)' }}>
                لینک کوتاه دعوت
              </div>
              <div
                className="font-mono-ltr text-xs truncate px-2.5 py-2 rounded-xl selectable"
                style={{ backgroundColor: 'var(--tg-bg)', color: 'var(--tg-text)' }}
              >
                {shortWebLink}
              </div>
            </div>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => copyValue(shortWebLink, 'link', 'لینک کوتاه دعوت کپی شد.')}
              className="flex-1 py-2.5 rounded-2xl text-xs font-bold text-white flex items-center justify-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--tg-accent)' }}
            >
              {copied === 'link' ? <Check size={15} /> : <Copy size={15} />}
              {copied === 'link' ? 'کپی شد!' : 'کپی لینک کوتاه'}
            </button>
            <button
              type="button"
              onClick={handleShare}
              className="px-4 py-2.5 rounded-2xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
              style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
            >
              <Share2 size={14} />
              ارسال
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              copyValue(offlineWebLink, 'offline', 'لینک مستقیم آفلاین کپی شد (بدون نیاز به اینترنت همزمان).')
            }
            className="w-full py-1.5 text-[11px] font-medium inline-flex items-center justify-center gap-1 cursor-pointer opacity-75 hover:opacity-100"
            style={{ color: 'var(--tg-text-secondary)' }}
          >
            <Link2 size={12} />
            {copied === 'offline' ? 'لینک آفلاین کپی شد' : 'کپی لینک مستقیم (برای مواقع قطع اینترنت)'}
          </button>
        </div>
      </div>
    </div>
  );
};
