import React, { useMemo, useState } from 'react';
import { ArrowLeft, Lock, RefreshCw, ShieldCheck, User } from 'lucide-react';
import { generateIdentity } from '../core/crypto';
import { makeHandle } from '../core/encoding';
import { makeShortCode } from '../core/shortLinks';
import type { LocalIdentity } from '../core/types';

interface OnboardingProps {
  isolatedMode?: boolean;
  onComplete: (identity: LocalIdentity) => void;
}

export const Onboarding: React.FC<OnboardingProps> = ({ isolatedMode = false, onComplete }) => {
  const [name, setName] = useState(isolatedMode ? 'سارا نوری' : 'احسان');
  const [baseIdentity, setBaseIdentity] = useState<LocalIdentity>(() =>
    generateIdentity(isolatedMode ? 'سارا نوری' : 'احسان')
  );

  const previewHandle = useMemo(
    () => makeHandle(name || 'gereh', baseIdentity.id),
    [name, baseIdentity.id]
  );

  const handleRegenerate = () => {
    setBaseIdentity(generateIdentity(name || 'کاربر گره'));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = name.trim() || 'کاربر گره';
    onComplete({
      ...baseIdentity,
      displayName: clean,
      handle: makeHandle(clean, baseIdentity.id),
    });
  };

  return (
    <div
      className="h-full w-full flex items-center justify-center p-4 tg-wallpaper overflow-y-auto"
      dir="rtl"
    >
      <div
        className="relative z-10 w-full max-w-md rounded-3xl p-7 sm:p-8 shadow-2xl anim-modal border"
        style={{
          backgroundColor: 'var(--tg-modal-bg)',
          borderColor: 'var(--tg-border)',
        }}
      >
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-28 h-28 rounded-full flex items-center justify-center shadow-2xl mb-4 overflow-hidden border-2" style={{ borderColor: '#e0b43c', background: 'radial-gradient(circle, #1a2a3a, #050d17)' }}>
            <img src="/images/gereh-lion-sun-icon.png" alt="نشان شیر و خورشید گره" className="w-full h-full object-cover" />
          </div>
          <h1 className="text-3xl font-extrabold tracking-tight" style={{ color: '#f2c84b' }}>
            Gereh
          </h1>
          <p className="text-xs tracking-[.28em] uppercase mt-0.5" style={{ color: '#eee4c9' }}>Messenger</p>
          <p className="text-sm mt-1.5 leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
            {isolatedMode
              ? 'حساب جداگانه برای این تب مرورگر'
              : 'Connect · Chat · Share | پیام‌رسان امن و مستقل'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="gereh-display-name"
              className="block text-xs font-semibold mb-1.5"
              style={{ color: 'var(--tg-text-secondary)' }}
            >
              نام نمایشی (فقط روی دستگاه ذخیره می‌شود)
            </label>
            <input
              id="gereh-display-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
              placeholder="مثلاً احسان یا سارا"
              autoFocus
              className="w-full px-4 py-3 rounded-2xl text-sm font-medium outline-none border transition-colors"
              style={{
                backgroundColor: 'var(--tg-search-bg)',
                borderColor: 'var(--tg-border)',
                color: 'var(--tg-text)',
              }}
            />
          </div>

          <div
            className="rounded-2xl p-3.5 border space-y-2"
            style={{
              backgroundColor: 'var(--tg-code-bg)',
              borderColor: 'var(--tg-border)',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--tg-text)' }}>
                <User size={14} style={{ color: 'var(--tg-accent)' }} />
                <span>کد دعوت کوتاه شما</span>
              </div>
              <button
                type="button"
                onClick={handleRegenerate}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-lg transition-colors cursor-pointer"
                style={{
                  color: 'var(--tg-accent)',
                  backgroundColor: 'var(--tg-accent-soft)',
                }}
              >
                <RefreshCw size={11} />
                تغییر کد
              </button>
            </div>
            <div className="flex items-center justify-between text-xs pt-0.5">
              <span style={{ color: 'var(--tg-text-secondary)' }}>نام کاربری:</span>
              <span className="font-mono-ltr font-semibold" style={{ color: 'var(--tg-text)' }}>
                {previewHandle}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span style={{ color: 'var(--tg-text-secondary)' }}>کد کوتاه:</span>
              <span className="font-mono-ltr font-bold tracking-wider" style={{ color: 'var(--tg-accent)' }}>
                @{makeShortCode('u', baseIdentity.ed25519Public)}
              </span>
            </div>
          </div>

          <button
            type="submit"
            className="w-full py-3.5 rounded-2xl text-sm font-bold text-white flex items-center justify-center gap-2 shadow-md transition-transform active:scale-[0.99] cursor-pointer"
            style={{ backgroundColor: 'var(--tg-accent)' }}
          >
            <span>ساخت کلید روی دستگاه و ورود</span>
            <ArrowLeft size={16} />
          </button>
        </form>

        <div className="grid grid-cols-2 gap-2 mt-6 pt-5 border-t" style={{ borderColor: 'var(--tg-border)' }}>
          <div className="flex flex-col items-center text-center gap-1">
            <Lock size={15} style={{ color: 'var(--tg-green)' }} />
            <span className="text-[11px] font-medium" style={{ color: 'var(--tg-text-secondary)' }}>
              رمزنگاری سرتاسری
            </span>
          </div>
          <div className="flex flex-col items-center text-center gap-1">
            <ShieldCheck size={15} style={{ color: 'var(--tg-accent)' }} />
            <span className="text-[11px] font-medium" style={{ color: 'var(--tg-text-secondary)' }}>
              ذخیره فقط روی گوشی
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
