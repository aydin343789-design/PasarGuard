import React, { useEffect, useState } from 'react';
import { CheckCircle2, FlaskConical, Play, ShieldAlert, X, XCircle } from 'lucide-react';
import { toFaDigits } from '../core/encoding';
import { runAllSecurityTests } from '../core/tests';
import type { GerehAppState, SecurityTestResult } from '../core/types';

interface SecurityTestsModalProps {
  open: boolean;
  rejectedCount: GerehAppState['rejectedCount'];
  onClose: () => void;
}

export const SecurityTestsModal: React.FC<SecurityTestsModalProps> = ({
  open,
  rejectedCount,
  onClose,
}) => {
  const [results, setResults] = useState<SecurityTestResult[]>([]);
  const [running, setRunning] = useState(false);

  const execute = () => {
    setRunning(true);
    setTimeout(() => {
      setResults(runAllSecurityTests());
      setRunning(false);
    }, 90);
  };

  useEffect(() => {
    if (open && results.length === 0) {
      execute();
    }
  }, [open, results.length]);

  if (!open) return null;

  const passedCount = results.filter((r) => r.passed).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--tg-overlay)' }}
      onClick={onClose}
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
            <FlaskConical size={17} style={{ color: 'var(--tg-accent)' }} />
            <span>آزمایشگاه امنیت و تست‌های رمزنگاری</span>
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
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs">
              <div className="font-bold text-sm" style={{ color: 'var(--tg-green)' }}>
                {results.length > 0
                  ? `${toFaDigits(passedCount)} از ${toFaDigits(results.length)} تست واقعی رمزنگاری موفق`
                  : 'آماده اجرا…'}
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--tg-text-secondary)' }}>
                همه تست‌ها به‌طور زنده با جفت‌کلید تازه Ed25519، X25519 و ChaCha20-Poly1305 اجرا می‌شوند.
              </div>
            </div>
            <button
              type="button"
              onClick={execute}
              disabled={running}
              className="px-3.5 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              style={{ backgroundColor: 'var(--tg-accent)' }}
            >
              <Play size={13} fill="currentColor" />
              {running ? 'در حال اجرا…' : 'اجرای مجدد با کلید تازه'}
            </button>
          </div>

          {/* Live dropped-envelope counters from real app state */}
          <div className="grid grid-cols-3 gap-2 text-center">
            <StatPill label="دست‌کاری‌شده ردشده" value={rejectedCount.tampered} />
            <StatPill label="فرستنده ناشناس ردشده" value={rejectedCount.unknownSender} />
            <StatPill label="حمله تکرار ردشده" value={rejectedCount.replayed} />
          </div>

          <div className="space-y-2.5">
            {results.map((item) => (
              <div
                key={item.id}
                className="p-3.5 rounded-2xl border space-y-2"
                style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    {item.passed ? (
                      <CheckCircle2 size={17} style={{ color: 'var(--tg-green)' }} className="shrink-0 mt-0.5" />
                    ) : (
                      <XCircle size={17} style={{ color: 'var(--tg-danger)' }} className="shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="text-xs font-bold">{item.title}</div>
                      <div className="text-[11px] mt-0.5 leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                        {item.description}
                      </div>
                    </div>
                  </div>
                  <div className="text-left shrink-0">
                    <span
                      className="text-[10px] font-semibold px-2 py-0.5 rounded-full block"
                      style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
                    >
                      {item.stage}
                    </span>
                    <span className="text-[10px] font-mono-ltr opacity-65 block mt-1">
                      {item.durationMs} ms
                    </span>
                  </div>
                </div>

                <ul
                  className="text-[11px] space-y-1 pr-6 list-disc"
                  style={{ color: 'var(--tg-text-secondary)' }}
                >
                  {item.details.map((line, i) => (
                    <li key={i} className="leading-snug">
                      {line}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>

          <div
            className="text-[11px] flex items-center gap-2 p-2.5 rounded-xl"
            style={{ backgroundColor: 'var(--tg-search-bg)', color: 'var(--tg-text-secondary)' }}
          >
            <ShieldAlert size={14} className="shrink-0" style={{ color: 'var(--tg-accent)' }} />
            <span>
              می‌توانید به‌صورت دستی هم از بخش «بازرسی بسته رمزشده» هر پیام، یک حمله تکرار زنده را روی همان بسته واقعی آزمایش کنید.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};

const StatPill: React.FC<{ label: string; value: number }> = ({ label, value }) => (
  <div
    className="rounded-2xl py-2 px-2 border"
    style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
  >
    <div className="text-base font-extrabold tabular-nums" style={{ color: 'var(--tg-text)' }}>
      {toFaDigits(value)}
    </div>
    <div className="text-[10px]" style={{ color: 'var(--tg-text-secondary)' }}>
      {label}
    </div>
  </div>
);
