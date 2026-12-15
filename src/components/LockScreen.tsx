import React, { useState } from 'react';
import { Lock, Trash2, Unlock } from 'lucide-react';

interface LockScreenProps {
  onUnlock: (passcode: string) => boolean;
  onWipe: () => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({ onUnlock, onWipe }) => {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!passcode.trim()) return;
    const ok = onUnlock(passcode);
    if (!ok) {
      setError('رمز عبور نادرست است. دوباره تلاش کنید.');
      setPasscode('');
    }
  };

  return (
    <div className="h-full w-full flex items-center justify-center p-4 tg-wallpaper" dir="rtl">
      <div
        className="relative z-10 w-full max-w-sm rounded-3xl p-7 shadow-2xl border anim-modal text-center"
        style={{
          backgroundColor: 'var(--tg-modal-bg)',
          borderColor: 'var(--tg-border)',
        }}
      >
        <div
          className="w-16 h-16 rounded-full mx-auto mb-4 flex items-center justify-center"
          style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
        >
          <Lock size={28} />
        </div>
        <h2 className="text-lg font-bold" style={{ color: 'var(--tg-text)' }}>
          انبار محلی گره قفل است
        </h2>
        <p className="text-xs mt-1.5 leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
          همه کلیدها و پیام‌ها با کلید مشتق از رمز شما (PBKDF2-SHA256) رمزنگاری شده‌اند. هیچ سروری امکان بازیابی رمز را ندارد.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-3">
          <input
            type="password"
            value={passcode}
            onChange={(e) => {
              setPasscode(e.target.value);
              setError('');
            }}
            placeholder="رمز عبور محلی را وارد کنید"
            autoFocus
            className="w-full px-4 py-3 rounded-2xl text-sm text-center outline-none border"
            style={{
              backgroundColor: 'var(--tg-search-bg)',
              borderColor: error ? 'var(--tg-danger)' : 'var(--tg-border)',
              color: 'var(--tg-text)',
            }}
          />
          {error && (
            <p className="text-xs font-medium" style={{ color: 'var(--tg-danger)' }}>
              {error}
            </p>
          )}
          <button
            type="submit"
            className="w-full py-3 rounded-2xl text-sm font-bold text-white flex items-center justify-center gap-2 cursor-pointer"
            style={{ backgroundColor: 'var(--tg-accent)' }}
          >
            <Unlock size={16} />
            بازگشایی انبار محلی
          </button>
        </form>

        <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--tg-border)' }}>
          {!confirmWipe ? (
            <button
              type="button"
              onClick={() => setConfirmWipe(true)}
              className="text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              style={{ color: 'var(--tg-danger)' }}
            >
              <Trash2 size={13} />
              فراموشی رمز؟ پاکسازی کامل داده‌های دستگاه
            </button>
          ) : (
            <div className="space-y-2">
              <p className="text-[11px]" style={{ color: 'var(--tg-danger)' }}>
                تمام کلیدها، مخاطبان و پیام‌ها برای همیشه حذف می‌شوند. مطمئنید؟
              </p>
              <div className="flex gap-2 justify-center">
                <button
                  type="button"
                  onClick={onWipe}
                  className="px-3 py-1.5 rounded-xl text-xs font-bold text-white cursor-pointer"
                  style={{ backgroundColor: 'var(--tg-danger)' }}
                >
                  بله، حذف کامل
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmWipe(false)}
                  className="px-3 py-1.5 rounded-xl text-xs font-medium cursor-pointer"
                  style={{ backgroundColor: 'var(--tg-search-bg)', color: 'var(--tg-text)' }}
                >
                  انصراف
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
