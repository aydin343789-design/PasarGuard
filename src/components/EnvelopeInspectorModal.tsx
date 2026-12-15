import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  EyeOff,
  Repeat2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { formatBytesFa, toFaDigits } from '../core/encoding';
import type { ChatMessage } from '../core/types';

interface EnvelopeInspectorModalProps {
  message: ChatMessage | null;
  onClose: () => void;
  onTestReplay: (wirePacket: string) => { ok: boolean; detail: string };
  onNotify: (msg: string) => void;
}

export const EnvelopeInspectorModal: React.FC<EnvelopeInspectorModalProps> = ({
  message,
  onClose,
  onTestReplay,
  onNotify,
}) => {
  const [replayResult, setReplayResult] = useState<{ ok: boolean; detail: string } | null>(null);

  if (!message || !message.proof) return null;
  const p = message.proof;

  const protocolLabel =
    p.protocol === 'sealed-double-ratchet'
      ? 'Sealed Sender + Double Ratchet'
      : p.protocol === 'sender-key-v1'
        ? `Sender Keys گروهی (v${toFaDigits(p.senderKeyVersion || 1)} · #${toFaDigits(p.senderKeyIteration || 1)})`
        : p.protocol === 'ed25519-broadcast'
          ? 'انتشار کانال با امضای Ed25519'
          : 'انبار محلی رمزشده (خارج نمی‌شود)';

  const transportLabel =
    p.transportUsed === 'nearby'
      ? 'نزدیک (وای‌فای / بلوتوث)'
      : p.transportUsed === 'mesh'
        ? 'داوطلبان مش (Mesh)'
        : p.transportUsed === 'relay'
          ? 'رله کور آفلاین'
          : 'دستی / محلی';

  const canCopyWire = p.protocol !== 'local-vault';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--tg-overlay)' }}
      onClick={() => {
        setReplayResult(null);
        onClose();
      }}
    >
      <div
        className="w-full max-w-lg rounded-3xl shadow-2xl border overflow-hidden anim-modal max-h-[92vh] flex flex-col"
        style={{ backgroundColor: 'var(--tg-modal-bg)', borderColor: 'var(--tg-border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="px-5 py-4 flex items-center justify-between border-b"
          style={{ borderColor: 'var(--tg-border)' }}
        >
          <div className="flex items-center gap-2 font-bold text-sm">
            <Shield size={17} style={{ color: 'var(--tg-green)' }} />
            <span>بازرسی بسته رمزشده</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setReplayResult(null);
              onClose();
            }}
            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            style={{ color: 'var(--tg-text-secondary)' }}
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto tg-scroll space-y-4 text-xs">
          {/* Status summary */}
          <div className="grid grid-cols-2 gap-2.5">
            <div
              className="p-3 rounded-2xl border"
              style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--tg-text-secondary)' }}>
                پروتکل و الگوریتم
              </div>
              <div className="font-bold mt-1">{p.cipher}</div>
              <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--tg-accent)' }}>
                {protocolLabel}
              </div>
            </div>
            <div
              className="p-3 rounded-2xl border"
              style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
            >
              <div className="text-[11px]" style={{ color: 'var(--tg-text-secondary)' }}>
                مسیر و حریم فرستنده
              </div>
              <div className="font-bold mt-1">{transportLabel}</div>
              <div
                className="text-[10.5px] mt-0.5 inline-flex items-center gap-1"
                style={{ color: p.sealedSenderHidden ? 'var(--tg-green)' : 'var(--tg-accent)' }}
              >
                {p.sealedSenderHidden ? (
                  <>
                    <EyeOff size={11} />
                    فرستنده برای رله نامشخص
                  </>
                ) : (
                  <>
                    <ShieldCheck size={11} />
                    پست عمومی امضاشده
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Technical header table */}
          <div
            className="rounded-2xl p-3.5 border space-y-2"
            style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
          >
            <Row label="شناسه یکتا (Replay ID)" value={p.envelopeId} mono />
            <Row label="برچسب صندوق بی‌نام" value={p.mailboxTag} mono />
            {p.ephemeralPubHex && (
              <Row label="کلید موقت X25519" value={`${p.ephemeralPubHex}…`} mono />
            )}
            <Row label="Nonce (۹۶ بیتی)" value={p.nonceHex} mono />
            {typeof p.ratchetIndex === 'number' && (
              <Row
                label="شماره زنجیره Ratchet"
                value={`#${toFaDigits(p.ratchetIndex)} (DH: ${p.dhPubShort || '-'})`}
              />
            )}
            {p.signatureShort && (
              <Row
                label="امضای Ed25519"
                value={`${p.signatureShort}… ${p.signatureVerified ? '✓ معتبر' : ''}`}
                mono
              />
            )}
            <Row
              label="اندازه بسته رمزشده"
              value={`${formatBytesFa(p.totalBytes)}${
                p.chunkCount ? ` (${toFaDigits(p.chunkCount)} تکه ۴۸ کیلوبایتی)` : ''
              }`}
            />
          </div>

          {/* What the blind relay / ISP actually sees */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="font-bold" style={{ color: 'var(--tg-text-secondary)' }}>
                آنچه رله کور یا شنودگر شبکه می‌بیند (Hex خام):
              </span>
              <span className="text-[10px]" style={{ color: 'var(--tg-green)' }}>
                بدون نام، بدون متن
              </span>
            </div>
            <div
              className="p-3 rounded-2xl border font-mono-ltr text-[11px] leading-relaxed break-all selectable"
              style={{
                backgroundColor: 'var(--tg-code-bg)',
                borderColor: 'var(--tg-border)',
                color: 'var(--tg-text-secondary)',
              }}
            >
              {p.ciphertextPreviewHex.match(/.{1,2}/g)?.join(' ')} …
            </div>
          </div>

          {replayResult && (
            <div
              className="p-3 rounded-2xl flex items-start gap-2 text-xs font-medium"
              style={{
                backgroundColor: replayResult.ok ? 'var(--tg-danger-soft)' : 'var(--tg-green-soft)',
                color: replayResult.ok ? 'var(--tg-danger)' : 'var(--tg-green)',
              }}
            >
              {replayResult.ok ? (
                <ShieldAlert size={16} className="shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
              )}
              <span>{replayResult.detail}</span>
            </div>
          )}

          {canCopyWire && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(p.wirePacket);
                  onNotify('بسته کامل رمزشده (GEREH1) برای انتقال آفلاین کپی شد.');
                }}
                className="flex-1 py-2.5 px-3 rounded-2xl text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                style={{ backgroundColor: 'var(--tg-accent)' }}
              >
                <Copy size={14} />
                کپی بسته GEREH1
              </button>
              <button
                type="button"
                onClick={() => setReplayResult(onTestReplay(p.wirePacket))}
                className="flex-1 py-2.5 px-3 rounded-2xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
                style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
              >
                <Repeat2 size={14} />
                تست حمله تکرار زنده
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const Row: React.FC<{ label: string; value: string; mono?: boolean }> = ({ label, value, mono }) => (
  <div className="flex items-center justify-between gap-3">
    <span style={{ color: 'var(--tg-text-secondary)' }} className="shrink-0">
      {label}:
    </span>
    <span className={`truncate font-medium ${mono ? 'font-mono-ltr text-[11px]' : ''}`}>
      {value}
    </span>
  </div>
);
