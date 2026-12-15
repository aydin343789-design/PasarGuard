import React, { useState } from 'react';
import { CheckCircle2, PackageOpen, ShieldAlert, X } from 'lucide-react';

interface ManualPacketModalProps {
  open: boolean;
  onClose: () => void;
  onImportWire: (wire: string) => { ok: boolean; detail: string; chatId?: string };
  onOpenChat: (chatId: string) => void;
}

export const ManualPacketModal: React.FC<ManualPacketModalProps> = ({
  open,
  onClose,
  onImportWire,
  onOpenChat,
}) => {
  const [wire, setWire] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; detail: string; chatId?: string } | null>(
    null
  );

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!wire.trim()) return;
    const res = onImportWire(wire.trim());
    setStatus(res);
    if (res.ok) {
      setWire('');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--tg-overlay)' }}
      onClick={() => {
        setStatus(null);
        onClose();
      }}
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
            <PackageOpen size={17} style={{ color: 'var(--tg-accent)' }} />
            <span>دریافت بسته آفلاین دستی</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setStatus(null);
              onClose();
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            style={{ color: 'var(--tg-text-secondary)' }}
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-3.5 text-xs">
          <p className="leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
            حتی بدون اینترنت و وای‌فای می‌توانید رشته <span className="font-mono-ltr">GEREH1:…</span> یک پیام را (از بازرسی بسته هر حباب) کپی کنید و از هر مسیر دیگری مانند فایل متنی، پیامک یا ایمیل اینجا وارد کنید. بسته‌های دست‌کاری‌شده، ناشناس یا تکراری فوراً رد می‌شوند.
          </p>

          <textarea
            rows={5}
            value={wire}
            onChange={(e) => {
              setWire(e.target.value);
              setStatus(null);
            }}
            placeholder="GEREH1:eyJ2Ijox…"
            className="w-full p-3 rounded-2xl border font-mono-ltr text-[11px] outline-none resize-none"
            style={{
              backgroundColor: 'var(--tg-search-bg)',
              borderColor: 'var(--tg-border)',
              color: 'var(--tg-text)',
            }}
          />

          {status && (
            <div
              className="p-3 rounded-2xl flex items-start gap-2 font-medium"
              style={{
                backgroundColor: status.ok ? 'var(--tg-green-soft)' : 'var(--tg-danger-soft)',
                color: status.ok ? 'var(--tg-green)' : 'var(--tg-danger)',
              }}
            >
              {status.ok ? (
                <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
              ) : (
                <ShieldAlert size={16} className="shrink-0 mt-0.5" />
              )}
              <div className="flex-1">
                <div>{status.detail}</div>
                {status.ok && status.chatId && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenChat(status.chatId!);
                      setStatus(null);
                      onClose();
                    }}
                    className="underline font-bold mt-1 cursor-pointer"
                  >
                    مشاهده در گفتگو
                  </button>
                )}
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={!wire.trim()}
            className="w-full py-3 rounded-2xl text-sm font-bold text-white disabled:opacity-45 cursor-pointer"
            style={{ backgroundColor: 'var(--tg-accent)' }}
          >
            بررسی امضا و بازگشایی بسته
          </button>
        </form>
      </div>
    </div>
  );
};
