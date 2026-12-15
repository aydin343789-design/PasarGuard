import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Database,
  Lock,
  ShieldCheck,
  Smartphone,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { formatBytesFa } from '../core/encoding';
import { ARCHITECTURE_STAGES, KOTLIN_CORE_SNIPPET } from '../core/kotlinSpec';
import { getVaultCiphertextPreview, inspectVaultStatus } from '../core/vault';

interface PrivacyVaultModalProps {
  open: boolean;
  passcodeEnabled: boolean;
  onClose: () => void;
  onSetPasscode: (newPasscode: string | null) => void;
  onWipeAll: () => void;
  onNotify: (msg: string) => void;
}

export const PrivacyVaultModal: React.FC<PrivacyVaultModalProps> = ({
  open,
  passcodeEnabled,
  onClose,
  onSetPasscode,
  onWipeAll,
  onNotify,
}) => {
  const [tab, setTab] = useState<'vault' | 'architecture'>('vault');
  const [passInput, setPassInput] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);

  if (!open) return null;

  const status = inspectVaultStatus();
  const cipherPreview = getVaultCiphertextPreview();

  const handleSavePasscode = (e: React.FormEvent) => {
    e.preventDefault();
    if (passInput.trim().length < 4) {
      onNotify('رمز عبور محلی باید حداقل ۴ کاراکتر باشد.');
      return;
    }
    onSetPasscode(passInput.trim());
    setPassInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--tg-overlay)' }}
      onClick={() => {
        setConfirmWipe(false);
        onClose();
      }}
    >
      <div
        className="w-full max-w-xl rounded-3xl shadow-2xl border overflow-hidden anim-modal max-h-[92vh] flex flex-col"
        style={{ backgroundColor: 'var(--tg-modal-bg)', borderColor: 'var(--tg-border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-center justify-between border-b"
          style={{ borderColor: 'var(--tg-border)' }}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <Lock size={17} style={{ color: 'var(--tg-accent)' }} />
            <span>حریم خصوصی، انبار محلی و معماری</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setConfirmWipe(false);
              onClose();
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            style={{ color: 'var(--tg-text-secondary)' }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="grid grid-cols-2 p-1.5 mx-4 mt-3 rounded-2xl" style={{ backgroundColor: 'var(--tg-search-bg)' }}>
          <button
            type="button"
            onClick={() => setTab('vault')}
            className="py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: tab === 'vault' ? 'var(--tg-modal-bg)' : 'transparent',
              color: tab === 'vault' ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
            }}
          >
            <Database size={14} />
            انبار رمزشده محلی
          </button>
          <button
            type="button"
            onClick={() => setTab('architecture')}
            className="py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            style={{
              backgroundColor: tab === 'architecture' ? 'var(--tg-modal-bg)' : 'transparent',
              color: tab === 'architecture' ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
            }}
          >
            <Smartphone size={14} />
            مراحل ۶گانه و اندروید
          </button>
        </div>

        <div className="p-5 overflow-y-auto tg-scroll space-y-4 text-xs">
          {tab === 'vault' ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                {[
                  'بک‌آپ ابری: خاموش',
                  'ثبت لاگ و گزارش خطا: صفر',
                  'تحلیل‌گر و ردیاب: ندارد',
                  'رمزنگاری دیسک: ChaCha20-Poly1305',
                ].map((txt) => (
                  <div
                    key={txt}
                    className="p-2.5 rounded-2xl flex items-center gap-2 font-medium"
                    style={{ backgroundColor: 'var(--tg-green-soft)', color: 'var(--tg-green)' }}
                  >
                    <ShieldCheck size={14} className="shrink-0" />
                    <span>{txt}</span>
                  </div>
                ))}
              </div>

              {/* Passcode protection */}
              <div
                className="p-4 rounded-2xl border space-y-3"
                style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
              >
                <div className="flex items-center justify-between">
                  <div className="font-bold">قفل رمز عبور انبار (PBKDF2-SHA256)</div>
                  <span
                    className="text-[10.5px] font-bold px-2 py-0.5 rounded-full"
                    style={{
                      backgroundColor: passcodeEnabled ? 'var(--tg-green-soft)' : 'var(--tg-search-bg)',
                      color: passcodeEnabled ? 'var(--tg-green)' : 'var(--tg-text-secondary)',
                    }}
                  >
                    {passcodeEnabled ? 'فعال' : 'غیرفعال'}
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                  با فعال کردن رمز عبور، کلید خام از حافظه دستگاه حذف می‌شود و انبار پیام‌ها فقط با کلید مشتق از رمز شما (۶۰٬۰۰۰ دور PBKDF2) باز می‌شود.
                </p>

                {passcodeEnabled ? (
                  <button
                    type="button"
                    onClick={() => onSetPasscode(null)}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold border inline-flex items-center gap-1.5 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
                    style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
                  >
                    <Unlock size={14} />
                    برداشتن رمز عبور (بازگشت به کلید دستگاه)
                  </button>
                ) : (
                  <form onSubmit={handleSavePasscode} className="flex gap-2">
                    <input
                      type="password"
                      value={passInput}
                      onChange={(e) => setPassInput(e.target.value)}
                      placeholder="رمز حداقل ۴ کاراکتری…"
                      className="flex-1 px-3 py-2 rounded-xl border text-xs outline-none"
                      style={{
                        backgroundColor: 'var(--tg-bg)',
                        borderColor: 'var(--tg-border)',
                        color: 'var(--tg-text)',
                      }}
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-accent)' }}
                    >
                      فعال‌سازی قفل
                    </button>
                  </form>
                )}
              </div>

              {/* Raw encrypted localStorage view */}
              <div
                className="p-3.5 rounded-2xl border space-y-1.5"
                style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
              >
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold">پیش‌نمایش واقعی ذخیره روی حافظه این دستگاه:</span>
                  <span className="tabular-nums" style={{ color: 'var(--tg-text-muted)' }}>
                    {formatBytesFa(status.sizeBytes)}
                  </span>
                </div>
                <div className="font-mono-ltr text-[10.5px] break-all opacity-75">
                  {cipherPreview || '(خالی)'}
                </div>
              </div>

              {/* Emergency wipe */}
              <div
                className="p-4 rounded-2xl border space-y-2.5"
                style={{ borderColor: 'var(--tg-danger-soft)', backgroundColor: 'var(--tg-danger-soft)' }}
              >
                <div className="font-bold" style={{ color: 'var(--tg-danger)' }}>
                  پاکسازی اضطراری کل داده‌های محلی
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                  از آنجا که هیچ سروری وجود ندارد، حذف داده‌ها برگشت‌ناپذیر است و تمام کلیدها، مخاطبان، گروه‌ها، کانال‌ها و پیام‌ها را از این دستگاه پاک می‌کند.
                </p>
                {!confirmWipe ? (
                  <button
                    type="button"
                    onClick={() => setConfirmWipe(true)}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--tg-danger)' }}
                  >
                    <Trash2 size={14} />
                    حذف کامل کلیدها و پیام‌ها
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={onWipeAll}
                      className="px-4 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-danger)' }}
                    >
                      تأیید نهایی حذف
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmWipe(false)}
                      className="px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-modal-bg)' }}
                    >
                      انصراف
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                این نسخه به‌صورت مستقل و کاملاً کلاینت‌ساید در مرورگر اجرا می‌شود و تمام ۶ مرحله پروتکل پیشنهادی (و الگوی گره در مخزن <span className="font-mono-ltr">mlmvpn/mlmvpn_android</span>) را با رمزنگاری واقعی اجرا می‌کند. جدول زیر معادل هر لایه در پیاده‌سازی بومی Kotlin + Jetpack Compose است:
              </p>

              <div className="space-y-2">
                {ARCHITECTURE_STAGES.map((item) => (
                  <div
                    key={item.stage}
                    className="p-3 rounded-2xl border space-y-1"
                    style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold inline-flex items-center gap-1.5">
                        <CheckCircle2 size={14} style={{ color: 'var(--tg-green)' }} />
                        {item.stage}: {item.title}
                      </span>
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--tg-text-secondary)' }}>
                      <strong>در این وب‌اپ:</strong> {item.webImpl}
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--tg-text-secondary)' }}>
                      <strong>معادل اندروید:</strong> {item.androidEquivalent}
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold">قرارداد هسته Kotlin (مرجع اندروید):</span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(KOTLIN_CORE_SNIPPET);
                      onNotify('کد Kotlin کپی شد.');
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-bold cursor-pointer"
                    style={{ color: 'var(--tg-accent)' }}
                  >
                    <Copy size={12} />
                    کپی
                  </button>
                </div>
                <pre
                  className="p-3 rounded-2xl border font-mono-ltr text-[10.5px] overflow-x-auto leading-relaxed selectable"
                  style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                >
                  {KOTLIN_CORE_SNIPPET}
                </pre>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
