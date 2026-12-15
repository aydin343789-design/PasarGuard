import React from 'react';
import { ArrowLeftRight, ExternalLink, Link2, Smartphone, X } from 'lucide-react';

interface SecondDeviceModalProps {
  open: boolean;
  relayLive: boolean;
  onClose: () => void;
  onCreateHere: () => void;
  onOpenNewTab: () => void;
  onOpenInvite: () => void;
}

export const SecondDeviceModal: React.FC<SecondDeviceModalProps> = ({
  open,
  relayLive,
  onClose,
  onCreateHere,
  onOpenNewTab,
  onOpenInvite,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--tg-overlay)' }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl shadow-2xl border overflow-hidden anim-modal"
        style={{ backgroundColor: 'var(--tg-modal-bg)', borderColor: 'var(--tg-border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-center justify-between border-b"
          style={{ borderColor: 'var(--tg-border)' }}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <Smartphone size={17} style={{ color: 'var(--tg-accent)' }} />
            <span>آزمایش واقعی پیام‌رسانی دونفره</span>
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

        <div className="p-5 space-y-4 text-xs">
          <div
            className="p-3.5 rounded-2xl leading-relaxed border space-y-1.5"
            style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
          >
            <div className="font-bold text-sm">این تب همان هویت تب دیگر را دارد</div>
            <p style={{ color: 'var(--tg-text-secondary)' }}>
              برای اینکه پیام‌ها واقعاً بین دو نفر/دو دستگاه رد و بدل شوند، هر طرف باید جفت‌کلید و انبار محلی جداگانه داشته باشد. یک تب «گوشی دوم» بسازید یا لینک دعوت را برای دستگاه دیگر بفرستید.
            </p>
            <div
              className="inline-flex items-center gap-1.5 text-[11px] font-semibold pt-1"
              style={{ color: relayLive ? 'var(--tg-green)' : 'var(--tg-warn)' }}
            >
              <span className="w-1.5 h-1.5 rounded-full bg-current" />
              {relayLive
                ? 'آماده ارسال و دریافت پیام'
                : 'در حال برقراری اتصال…'}
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onCreateHere();
            }}
            className="w-full py-3 rounded-2xl text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer"
            style={{ backgroundColor: 'var(--tg-accent)' }}
          >
            <ArrowLeftRight size={16} />
            ساخت گوشی دوم در همین تب
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenNewTab();
            }}
            className="w-full py-3 rounded-2xl text-sm font-bold border flex items-center justify-center gap-2 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
          >
            <ExternalLink size={16} />
            باز کردن تب مستقل جدید (هویت جدا)
          </button>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenInvite();
            }}
            className="w-full py-2.5 rounded-2xl text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
          >
            <Link2 size={14} />
            کپی لینک دعوت برای دستگاه دیگر
          </button>

          <p className="text-[10.5px] text-center leading-relaxed" style={{ color: 'var(--tg-text-muted)' }}>
            هر دو طرف باید یکدیگر را به عنوان مخاطب اضافه کنند (با لینک دعوت مخاطب یا حالت «نزدیک»). برای گروه و کانال فقط لینک دعوت خود گروه/کانال کافی است.
          </p>
        </div>
      </div>
    </div>
  );
};
