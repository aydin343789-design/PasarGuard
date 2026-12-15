import React, { useState } from 'react';
import {
  Bluetooth,
  Cloud,
  Copy,
  EyeOff,
  Globe,
  Plus,
  Radio,
  RefreshCw,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { formatBytesFa, formatTimeFa, toFaDigits } from '../core/encoding';
import { GOOGLE_RELAY_APPS_SCRIPT } from '../core/kotlinSpec';
import type { RelayConnectionSnapshot } from '../core/mqttRelay';
import type { BlindRelayEnvelope, BlindRelayNode, TransportConfig } from '../core/types';

interface TransportRelayModalProps {
  open: boolean;
  transport: TransportConfig;
  relays: BlindRelayNode[];
  relayPool: BlindRelayEnvelope[];
  relayStatus: RelayConnectionSnapshot;
  nearbyCount: number;
  onClose: () => void;
  onRetryRelay: () => void;
  onUpdateTransport: (patch: Partial<TransportConfig>) => void;
  onToggleRelay: (relayId: string) => void;
  onAddRelay: (relay: {
    name: string;
    url: string;
    kind: BlindRelayNode['kind'];
    isPublic: boolean;
  }) => void;
  onRemoveRelay: (relayId: string) => void;
  onSyncNow: () => void;
  onClearPool: () => void;
  onNotify: (msg: string) => void;
}

export const TransportRelayModal: React.FC<TransportRelayModalProps> = ({
  open,
  transport,
  relays,
  relayPool,
  relayStatus,
  nearbyCount,
  onClose,
  onRetryRelay,
  onUpdateTransport,
  onToggleRelay,
  onAddRelay,
  onRemoveRelay,
  onSyncNow,
  onClearPool,
  onNotify,
}) => {
  const [tab, setTab] = useState<'transports' | 'relays' | 'pool'>('transports');
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [kind, setKind] = useState<BlindRelayNode['kind']>('google-apps-script');
  const [isPublic, setIsPublic] = useState(false);
  const [showScript, setShowScript] = useState(false);

  if (!open) return null;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    onAddRelay({ name: name.trim(), url: url.trim(), kind, isPublic });
    setName('');
    setUrl('');
    setShowAddForm(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--tg-overlay)' }}
      onClick={onClose}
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
            <Radio size={17} style={{ color: 'var(--tg-accent)' }} />
            <span>لایه انتقال و رله‌های کور</span>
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

        {/* Sub-tabs */}
        <div className="grid grid-cols-3 p-1.5 mx-4 mt-3 rounded-2xl" style={{ backgroundColor: 'var(--tg-search-bg)' }}>
          {[
            { id: 'transports' as const, label: 'راه‌های انتقال' },
            { id: 'relays' as const, label: `رله‌ها (${toFaDigits(relays.length)})` },
            { id: 'pool' as const, label: `صندوق کور (${toFaDigits(relayPool.length)})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className="py-2 rounded-xl text-xs font-bold transition-all cursor-pointer"
              style={{
                backgroundColor: tab === t.id ? 'var(--tg-modal-bg)' : 'transparent',
                color: tab === t.id ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
                boxShadow: tab === t.id ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="p-5 overflow-y-auto tg-scroll space-y-3 text-xs">
          {tab === 'transports' && (
            <>
              <div
                className="p-3.5 rounded-2xl border space-y-2"
                style={{
                  backgroundColor: relayStatus.connected ? 'var(--tg-green-soft)' : 'var(--tg-code-bg)',
                  borderColor: 'var(--tg-border)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold inline-flex items-center gap-1.5">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{
                        backgroundColor: relayStatus.connected
                          ? 'var(--tg-green)'
                          : relayStatus.connecting
                            ? 'var(--tg-warn)'
                            : 'var(--tg-danger)',
                      }}
                    />
                    رله عمومی واقعی (بین دستگاه‌های مختلف)
                  </div>
                  <button
                    type="button"
                    onClick={onRetryRelay}
                    className="px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
                  >
                    <RefreshCw size={11} />
                    اتصال مجدد
                  </button>
                </div>
                <div className="font-mono-ltr text-[10.5px] break-all opacity-80">
                  {relayStatus.brokerUrl || 'wss://broker.emqx.io:8084/mqtt'}
                </div>
                <div className="flex flex-wrap gap-3 text-[10.5px]" style={{ color: 'var(--tg-text-secondary)' }}>
                  <span>
                    وضعیت:{' '}
                    <strong style={{ color: relayStatus.connected ? 'var(--tg-green)' : 'var(--tg-warn)' }}>
                      {relayStatus.connected
                        ? 'متصل و آماده دریافت'
                        : relayStatus.connecting
                          ? 'در حال اتصال…'
                          : 'قطع'}
                    </strong>
                  </span>
                  <span>تاپیک‌ها: {toFaDigits(relayStatus.topics.length)}</span>
                  <span>ارسال‌شده: {toFaDigits(relayStatus.publishedCount)}</span>
                  <span>دریافت‌شده: {toFaDigits(relayStatus.receivedCount)}</span>
                </div>
                {relayStatus.lastError && (
                  <div className="text-[10.5px]" style={{ color: 'var(--tg-danger)' }}>
                    {relayStatus.lastError}
                  </div>
                )}
                {!relayStatus.connected && !relayStatus.connecting && (
                  <p className="text-[10.5px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                    اگر شبکه رله عمومی را محدود می‌کند، رله کور محلی و انتقال نزدیک همچنان کار می‌کنند. رله WebSocket یا Google Apps Script خودتان را هم می‌توانید در تب «رله‌ها» اضافه کنید.
                  </p>
                )}
              </div>

              <div
                className="p-3.5 rounded-2xl border flex items-center justify-between gap-3"
                style={{
                  backgroundColor: transport.online ? 'var(--tg-green-soft)' : 'var(--tg-warn-soft)',
                  borderColor: 'transparent',
                }}
              >
                <div className="flex items-center gap-2.5">
                  {transport.online ? (
                    <Wifi size={20} style={{ color: 'var(--tg-green)' }} />
                  ) : (
                    <WifiOff size={20} style={{ color: 'var(--tg-warn)' }} />
                  )}
                  <div>
                    <div
                      className="font-bold text-sm"
                      style={{ color: transport.online ? 'var(--tg-green)' : 'var(--tg-warn)' }}
                    >
                      {transport.online ? 'دستگاه متصل به لایه انتقال است' : 'حالت آفلاین آزمایشی فعال است'}
                    </div>
                    <div className="text-[11px] mt-0.5" style={{ color: 'var(--tg-text-secondary)' }}>
                      {transport.online
                        ? 'پیام‌ها ابتدا مستقیم نزدیک و سپس از طریق رله کور تحویل می‌شوند.'
                        : 'پیام‌های جدید در صندوق رله کور صف می‌بندند تا دوباره آنلاین شوید.'}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onUpdateTransport({ online: !transport.online })}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold text-white shrink-0 cursor-pointer"
                  style={{
                    backgroundColor: transport.online ? 'var(--tg-warn)' : 'var(--tg-green)',
                  }}
                >
                  {transport.online ? 'آفلاین کن' : 'آنلاین شو'}
                </button>
              </div>

              <ToggleCard
                icon={<Bluetooth size={17} style={{ color: 'var(--tg-accent)' }} />}
                title="نزدیک (وای‌فای مشترک و بلوتوث)"
                subtitle={`ارتباط مستقیم بدون اینترنت · همتایان کشف‌شده: ${toFaDigits(nearbyCount)}`}
                checked={transport.nearbyEnabled}
                onChange={(v) => onUpdateTransport({ nearbyEnabled: v })}
              />
              <ToggleCard
                icon={<Radio size={17} style={{ color: '#2ea043' }} />}
                title="مسیر داوطلبان مش (Mesh Peer Hop)"
                subtitle="عبور بسته‌های رمزشده از گوشی‌ها و گره‌های داوطلب بین دو طرف"
                checked={transport.meshVolunteerEnabled}
                onChange={(v) => onUpdateTransport({ meshVolunteerEnabled: v })}
              />
              <ToggleCard
                icon={<Cloud size={17} style={{ color: '#7c5dfa' }} />}
                title="رله‌های کور برای تحویل آفلاین"
                subtitle="نگهداری موقت بسته رمزشده وقتی گیرنده هم‌زمان آنلاین نیست (صفر متادیتا)"
                checked={transport.relayEnabled}
                onChange={(v) => onUpdateTransport({ relayEnabled: v })}
              />
              <ToggleCard
                icon={<Globe size={17} style={{ color: 'var(--tg-warn)' }} />}
                title="اجازه تماس با رله‌های اینترنتی خارجی"
                subtitle="به‌طور پیش‌فرض خاموش است؛ فقط اگر آدرس WebSocket یا رله گوگل واقعی وارد کردید روشن کنید"
                checked={transport.internetPermissionGranted}
                onChange={(v) => onUpdateTransport({ internetPermissionGranted: v })}
              />

              <button
                type="button"
                onClick={onSyncNow}
                className="w-full py-2.5 rounded-2xl text-xs font-bold text-white inline-flex items-center justify-center gap-2 cursor-pointer mt-1"
                style={{ backgroundColor: 'var(--tg-accent)' }}
              >
                <RefreshCw size={14} />
                همگام‌سازی و دریافت از صندوق رله کور
              </button>
            </>
          )}

          {tab === 'relays' && (
            <>
              <p className="text-[11px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                رله کور سرور پیام‌رسان حساب نمی‌شود؛ هیچ حساب کاربری، نام یا کلیدی ندارد و تنها بایت‌های مهرشده را با یک برچسب هش‌شده موقتاً نگهداری می‌کند.
              </p>

              <div className="space-y-2">
                {relays.map((r) => (
                  <div
                    key={r.id}
                    className="p-3 rounded-2xl border space-y-1.5"
                    style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold flex items-center gap-1.5 flex-wrap">
                          <span>{r.name}</span>
                          <span
                            className="text-[10px] px-1.5 py-0.5 rounded-full"
                            style={{
                              backgroundColor: r.isPublic
                                ? 'var(--tg-accent-soft)'
                                : 'var(--tg-search-bg)',
                              color: r.isPublic ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
                            }}
                          >
                            {r.isPublic ? 'عمومی' : 'شخصی'}
                          </span>
                        </div>
                        <div className="font-mono-ltr text-[10.5px] truncate opacity-75 mt-0.5">
                          {r.url}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <input
                          type="checkbox"
                          checked={r.enabled}
                          onChange={() => onToggleRelay(r.id)}
                          className="accent-[var(--tg-accent)] w-4 h-4 cursor-pointer"
                        />
                        {r.kind !== 'local-blind-pool' && (
                          <button
                            type="button"
                            onClick={() => onRemoveRelay(r.id)}
                            className="p-1 rounded-lg hover:bg-[var(--tg-danger-soft)] cursor-pointer"
                            style={{ color: 'var(--tg-danger)' }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>
                    </div>
                    {r.note && (
                      <div className="text-[10.5px]" style={{ color: 'var(--tg-text-secondary)' }}>
                        {r.note}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {showAddForm ? (
                <form
                  onSubmit={handleAdd}
                  className="p-3.5 rounded-2xl border space-y-2.5"
                  style={{ borderColor: 'var(--tg-accent)', backgroundColor: 'var(--tg-code-bg)' }}
                >
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="نام رله (مثلاً رله گوگل خودم)"
                    className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                    style={{ backgroundColor: 'var(--tg-bg)', borderColor: 'var(--tg-border)' }}
                  />
                  <input
                    type="text"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://script.google.com/macros/s/… یا wss://…"
                    dir="ltr"
                    className="w-full px-3 py-2 rounded-xl border text-xs font-mono-ltr outline-none"
                    style={{ backgroundColor: 'var(--tg-bg)', borderColor: 'var(--tg-border)' }}
                  />
                  <div className="flex items-center gap-2">
                    <select
                      value={kind}
                      onChange={(e) => setKind(e.target.value as BlindRelayNode['kind'])}
                      className="flex-1 px-3 py-2 rounded-xl border text-xs outline-none"
                      style={{ backgroundColor: 'var(--tg-bg)', borderColor: 'var(--tg-border)' }}
                    >
                      <option value="mqtt-websocket">رله عمومی MQTT WebSocket</option>
                      <option value="google-apps-script">رله گوگل (Apps Script)</option>
                      <option value="websocket">رله WebSocket (داوطلب / Nostr-style)</option>
                    </select>
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isPublic}
                        onChange={(e) => setIsPublic(e.target.checked)}
                        className="accent-[var(--tg-accent)]"
                      />
                      عمومی
                    </label>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      className="flex-1 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-accent)' }}
                    >
                      ذخیره رله
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddForm(false)}
                      className="px-3 py-2 rounded-xl text-xs cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-search-bg)' }}
                    >
                      لغو
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setShowAddForm(true)}
                    className="flex-1 py-2.5 rounded-2xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
                    style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-accent)' }}
                  >
                    <Plus size={14} />
                    افزودن رله کور جدید
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowScript((v) => !v)}
                    className="px-3.5 py-2.5 rounded-2xl text-xs font-semibold border cursor-pointer hover:bg-[var(--tg-bg-hover)]"
                    style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text-secondary)' }}
                  >
                    کد رله گوگل
                  </button>
                </div>
              )}

              {showScript && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold">نمونه Google Apps Script:</span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(GOOGLE_RELAY_APPS_SCRIPT);
                        onNotify('اسکریپت رله گوگل کپی شد.');
                      }}
                      className="inline-flex items-center gap-1 cursor-pointer"
                      style={{ color: 'var(--tg-accent)' }}
                    >
                      <Copy size={12} /> کپی
                    </button>
                  </div>
                  <pre
                    className="p-3 rounded-2xl border font-mono-ltr text-[10px] overflow-x-auto leading-relaxed selectable"
                    style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                  >
                    {GOOGLE_RELAY_APPS_SCRIPT}
                  </pre>
                </div>
              )}
            </>
          )}

          {tab === 'pool' && (
            <>
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px]" style={{ color: 'var(--tg-green)' }}>
                  <EyeOff size={13} />
                  دید واقعی رله: فقط برچسب هش + بایت تصادفی
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onSyncNow}
                    className="px-2.5 py-1 rounded-xl text-[11px] font-bold cursor-pointer"
                    style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-accent)' }}
                  >
                    دریافت صف
                  </button>
                  {relayPool.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearPool}
                      className="px-2 py-1 rounded-xl text-[11px] font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-danger-soft)', color: 'var(--tg-danger)' }}
                    >
                      خالی‌کردن
                    </button>
                  )}
                </div>
              </div>

              {relayPool.length === 0 ? (
                <div
                  className="p-6 rounded-2xl border text-center"
                  style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                >
                  <p className="font-semibold">صندوق رله کور خالی است</p>
                  <p className="text-[11px] mt-1" style={{ color: 'var(--tg-text-secondary)' }}>
                    وقتی در حالت آفلاین پیامی ارسال کنید یا برای گوشی دوم پیام بفرستید، نسخه کاملاً مهرشده اینجا قرار می‌گیرد.
                  </p>
                </div>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto tg-scroll">
                  {[...relayPool].reverse().map((env) => (
                    <div
                      key={env.id}
                      className="p-3 rounded-2xl border space-y-1"
                      style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
                    >
                      <div className="flex items-center justify-between text-[10.5px]">
                        <span className="font-mono-ltr font-semibold" style={{ color: 'var(--tg-accent)' }}>
                          mb:{env.mailboxTag}
                        </span>
                        <span className="tabular-nums" style={{ color: 'var(--tg-text-muted)' }}>
                          {formatBytesFa(env.sizeBytes)} · {formatTimeFa(env.storedAt)}
                        </span>
                      </div>
                      <div className="font-mono-ltr text-[10px] break-all opacity-75">
                        {env.previewHex}…
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const ToggleCard: React.FC<{
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}> = ({ icon, title, subtitle, checked, onChange }) => (
  <label
    className="flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer hover:bg-[var(--tg-bg-hover)] transition-colors"
    style={{ borderColor: 'var(--tg-border)', backgroundColor: 'var(--tg-code-bg)' }}
  >
    <div className="shrink-0">{icon}</div>
    <div className="flex-1 min-w-0">
      <div className="text-xs font-bold">{title}</div>
      <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--tg-text-secondary)' }}>
        {subtitle}
      </div>
    </div>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="accent-[var(--tg-accent)] w-4 h-4 shrink-0 cursor-pointer"
    />
  </label>
);
