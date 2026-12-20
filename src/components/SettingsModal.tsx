import React, { useRef, useState } from 'react';
import {
  Bell,
  Bot,
  Database,
  Download,
  Lock,
  Moon,
  Palette,
  RefreshCw,
  Shield,
  SlidersHorizontal,
  Sun,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { AppSettings, ThemeMode, WallpaperStyle } from '../core/types';
import gerehBg from '../assets/gereh-bg.jpg';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  theme: ThemeMode;
  passcodeEnabled: boolean;
  vaultBytes: number;
  relayLive: boolean;
  phoneBookCount: number;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onToggleTheme: () => void;
  onSetPasscode: (passcode: string | null) => void;
  onSyncNow: () => void;
  onExportBackup: (passphrase: string) => void;
  onImportBackup: (file: File, passphrase: string) => void;
  onWipeAll: () => void;
  onNotify: (message: string) => void;
  onTestTelegram: () => void;
  onConnectTelegram: () => void;
}

type SettingsTab = 'general' | 'privacy' | 'notifications' | 'telegram' | 'data';

const WALLPAPERS: { id: WallpaperStyle; label: string; preview: string }[] = [
  { id: 'gereh', label: 'شیر و خورشید', preview: `url(${gerehBg}) center / cover` },
  { id: 'classic', label: 'کلاسیک گره', preview: 'linear-gradient(135deg,#d5e6c8,#b9d9b4)' },
  { id: 'plain', label: 'ساده', preview: 'linear-gradient(135deg,#e9eef2,#f7f9fa)' },
  { id: 'dusk', label: 'غروب', preview: 'linear-gradient(135deg,#c7d7e8,#9fb9d4)' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  theme,
  passcodeEnabled,
  vaultBytes,
  relayLive,
  phoneBookCount,
  onClose,
  onUpdateSettings,
  onToggleTheme,
  onSetPasscode,
  onSyncNow,
  onExportBackup,
  onImportBackup,
  onWipeAll,
  onNotify,
  onTestTelegram,
  onConnectTelegram,
}) => {
  const [tab, setTab] = useState<SettingsTab>('general');
  const [passInput, setPassInput] = useState('');
  const [backupPass, setBackupPass] = useState('');
  const [confirmWipe, setConfirmWipe] = useState(false);
  const importRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const fmtBytes = (bytes: number) =>
    bytes > 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(2)} مگابایت`
      : `${Math.max(1, Math.round(bytes / 1024))} کیلوبایت`;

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
            <SlidersHorizontal size={17} style={{ color: 'var(--tg-accent)' }} />
            <span>تنظیمات گره</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
              style={{ color: 'var(--tg-text-secondary)' }}
              title="تغییر تم"
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
              style={{ color: 'var(--tg-text-secondary)' }}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-5 gap-1 p-1.5 mx-4 mt-3 rounded-2xl" style={{ backgroundColor: 'var(--tg-search-bg)' }}>
          {[
            { id: 'general' as const, label: 'عمومی', icon: Palette },
            { id: 'privacy' as const, label: 'حریم خصوصی', icon: Shield },
            { id: 'notifications' as const, label: 'اعلان‌ها', icon: Bell },
            { id: 'telegram' as const, label: 'تلگرام', icon: Bot },
            { id: 'data' as const, label: 'داده', icon: Database },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="py-2 rounded-xl text-[11px] font-bold inline-flex flex-col sm:flex-row items-center justify-center gap-1 cursor-pointer"
                style={{
                  backgroundColor: tab === item.id ? 'var(--tg-modal-bg)' : 'transparent',
                  color: tab === item.id ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
                }}
              >
                <Icon size={13} />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="p-5 overflow-y-auto tg-scroll space-y-3.5 text-xs">
          {tab === 'general' && (
            <>
              <Section title="ظاهر برنامه">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => theme !== 'light' && onToggleTheme()}
                    className="p-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{
                      borderColor: theme === 'light' ? 'var(--tg-accent)' : 'var(--tg-border)',
                      color: theme === 'light' ? 'var(--tg-accent)' : 'var(--tg-text)',
                    }}
                  >
                    <Sun size={14} /> روشن
                  </button>
                  <button
                    type="button"
                    onClick={() => theme !== 'dark' && onToggleTheme()}
                    className="p-2.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{
                      borderColor: theme === 'dark' ? 'var(--tg-accent)' : 'var(--tg-border)',
                      color: theme === 'dark' ? 'var(--tg-accent)' : 'var(--tg-text)',
                    }}
                  >
                    <Moon size={14} /> تاریک
                  </button>
                </div>

                <div className="pt-2">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold">اندازه متن پیام‌ها</span>
                    <span className="tabular-nums" style={{ color: 'var(--tg-accent)' }}>
                      {settings.textSize}px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={12}
                    max={20}
                    step={1}
                    value={settings.textSize}
                    onChange={(e) => onUpdateSettings({ textSize: Number(e.target.value) })}
                    className="w-full accent-[var(--tg-accent)]"
                  />
                  <div
                    className="mt-1.5 rounded-xl px-3 py-2"
                    style={{ backgroundColor: 'var(--tg-bubble-in)', fontSize: settings.textSize }}
                  >
                    نمونه متن پیام برای پیش‌نمایش اندازه فونت.
                  </div>
                </div>

                <div className="pt-2">
                  <div className="font-semibold mb-1.5">تصویر پس‌زمینه گفتگو</div>
                  <div className="grid grid-cols-4 gap-2">
                    {WALLPAPERS.map((wall) => (
                      <button
                        key={wall.id}
                        type="button"
                        onClick={() => onUpdateSettings({ wallpaper: wall.id })}
                        className="rounded-xl overflow-hidden border-2 cursor-pointer"
                        style={{
                          borderColor: settings.wallpaper === wall.id ? 'var(--tg-accent)' : 'var(--tg-border)',
                        }}
                      >
                        <span className="block h-10" style={{ background: wall.preview }} />
                        <span className="block py-1 text-[10.5px] font-semibold">{wall.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </Section>

              <ToggleRow
                title="فهرست گفتگوهای فشرده"
                subtitle="نمایش ردیف‌های کوتاه‌تر و تعداد بیشتر در صفحه"
                checked={settings.compactChats}
                onChange={(v) => onUpdateSettings({ compactChats: v })}
              />
              
            </>
          )}

          {tab === 'privacy' && (
            <>
              <div
                className="p-3.5 rounded-2xl border space-y-2.5"
                style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold inline-flex items-center gap-1.5">
                    <Lock size={14} style={{ color: 'var(--tg-accent)' }} /> قفل برنامه
                  </span>
                  <span
                    className="text-[10px] font-bold px-2 py-0.5 rounded-full"
                    style={{
                      backgroundColor: passcodeEnabled ? 'var(--tg-green-soft)' : 'var(--tg-search-bg)',
                      color: passcodeEnabled ? 'var(--tg-green)' : 'var(--tg-text-secondary)',
                    }}
                  >
                    {passcodeEnabled ? 'فعال' : 'غیرفعال'}
                  </span>
                </div>
                {passcodeEnabled ? (
                  <button
                    type="button"
                    onClick={() => {
                      onSetPasscode(null);
                      onNotify('قفل برنامه برداشته شد.');
                    }}
                    className="w-full py-2 rounded-xl text-xs font-bold border cursor-pointer"
                    style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-danger)' }}
                  >
                    برداشتن رمز عبور
                  </button>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (passInput.trim().length < 4) {
                        onNotify('رمز باید حداقل ۴ کاراکتر باشد.');
                        return;
                      }
                      onSetPasscode(passInput.trim());
                      setPassInput('');
                      onNotify('قفل برنامه فعال شد.');
                    }}
                    className="flex gap-2"
                  >
                    <input
                      type="password"
                      value={passInput}
                      onChange={(e) => setPassInput(e.target.value)}
                      placeholder="رمز حداقل ۴ کاراکتری"
                      className="flex-1 px-3 py-2 rounded-xl border outline-none text-xs"
                      style={{ backgroundColor: 'var(--tg-bg)', borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
                    />
                    <button
                      type="submit"
                      className="px-3 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-accent)' }}
                    >
                      فعال‌سازی
                    </button>
                  </form>
                )}
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: 'var(--tg-text-secondary)' }}>قفل خودکار پس از بی‌کاری</span>
                  <select
                    value={settings.autoLockMinutes}
                    onChange={(e) => onUpdateSettings({ autoLockMinutes: Number(e.target.value) })}
                    className="px-2 py-1 rounded-lg border text-xs outline-none"
                    style={{ backgroundColor: 'var(--tg-bg)', borderColor: 'var(--tg-border)' }}
                  >
                    <option value={0}>غیرفعال</option>
                    <option value={1}>۱ دقیقه</option>
                    <option value={5}>۵ دقیقه</option>
                    <option value={15}>۱۵ دقیقه</option>
                  </select>
                </div>
              </div>

              <ToggleRow
                title="رسید خواندن (دو تیک)"
                subtitle="نمایش وضعیت خوانده‌شدن پیام توسط مخاطب"
                checked={settings.readReceipts}
                onChange={(v) => onUpdateSettings({ readReceipts: v })}
              />
              <ToggleRow
                title="نمایش «در حال نوشتن»"
                subtitle="ارسال وضعیت تایپ رمزنگاری‌شده به مخاطب"
                checked={settings.typingIndicator}
                onChange={(v) => onUpdateSettings({ typingIndicator: v })}
              />
              <ToggleRow
                title="کشف افراد نزدیک"
                subtitle="امکان پیدا شدن هنگام وارد کردن کد اتصال نزدیک"
                checked={settings.nearbyDiscovery}
                onChange={(v) => onUpdateSettings({ nearbyDiscovery: v })}
              />
              <ToggleRow
                title="ذخیره خودکار رسانه‌ها"
                subtitle="نگه‌داری عکس‌ها و فایل‌های دریافتی روی همین دستگاه"
                checked={settings.archiveKeepMedia}
                onChange={(v) => onUpdateSettings({ archiveKeepMedia: v })}
              />

              <div
                className="p-3 rounded-2xl text-[11px] leading-relaxed flex items-start gap-2"
                style={{ backgroundColor: 'var(--tg-green-soft)', color: 'var(--tg-green)' }}
              >
                <Shield size={14} className="shrink-0 mt-0.5" />
                <span>همه پیام‌ها سرتاسر رمزنگاری می‌شوند و هیچ شماره تلفن یا ایمیلی ذخیره نمی‌شود.</span>
              </div>
            </>
          )}

          {tab === 'notifications' && (
            <>
              <ToggleRow
                title="اعلان پیام‌های جدید"
                subtitle="نمایش اعلان درون‌برنامه‌ای هنگام رسیدن پیام"
                checked={settings.notifications}
                onChange={(v) => onUpdateSettings({ notifications: v })}
              />
              <ToggleRow
                title="پیش‌نمایش متن پیام"
                subtitle="در صورت خاموش بودن، فقط «پیام جدید» نمایش داده می‌شود"
                checked={settings.notificationPreview}
                onChange={(v) => onUpdateSettings({ notificationPreview: v })}
              />
              <ToggleRow
                title="دانلود خودکار عکس"
                subtitle="رمزگشایی و نمایش خودکار تصاویر دریافتی"
                checked={settings.mediaAutoDownload}
                onChange={(v) => onUpdateSettings({ mediaAutoDownload: v })}
              />
              <div
                className="p-3 rounded-2xl text-[11px] leading-relaxed flex items-start gap-2"
                style={{ backgroundColor: 'var(--tg-code-bg)', color: 'var(--tg-text-secondary)' }}
              >
                <Bell size={14} className="shrink-0 mt-0.5" style={{ color: 'var(--tg-accent)' }} />
                <span>اعلان‌ها فقط روی همین دستگاه تولید می‌شوند و هیچ سرور اعلانی در مسیر نیست.</span>
              </div>
            </>
          )}

          {tab === 'telegram' && (
            <>
              <Section title="اتصال واقعی به Telegram">
                <div className="p-3 rounded-2xl text-[11px] leading-relaxed" style={{ backgroundColor: 'var(--tg-accent-soft)', color: 'var(--tg-text)' }}>
                  <strong>روش کار:</strong>
                  <p className="mt-1">توکن را از BotFather بگیرید و ربات را به کانال اضافه کنید. برای دریافت پست‌های کانال، ربات باید مدیر کانال باشد. Chat ID مقصد همان کانالی است که ربات از آن می‌خواند و به آن پیام می‌فرستد.</p>
                  <p className="mt-1">پست‌های دریافت‌شده در همین برنامه، داخل کانال تلگرامِ صفحه‌ی اول نمایش داده می‌شوند و ارسال از همان گفتگو مستقیماً به Telegram می‌رود.</p>
                </div>
                <label className="block space-y-1"><span className="font-semibold">توکن ربات</span><input type="password" value={settings.telegramBotToken || ''} onChange={(e) => onUpdateSettings({ telegramBotToken: e.target.value })} placeholder="123456789:AA..." className="w-full px-3 py-2 rounded-xl border outline-none text-xs font-mono" style={{ backgroundColor: 'var(--tg-search-bg)', borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }} /></label>
                <label className="block space-y-1"><span className="font-semibold">Chat ID کانال</span><input type="text" value={settings.telegramChatId || ''} onChange={(e) => onUpdateSettings({ telegramChatId: e.target.value.trim() })} placeholder="@channel_username یا -1001234567890" className="w-full px-3 py-2 rounded-xl border outline-none text-xs font-mono" style={{ backgroundColor: 'var(--tg-search-bg)', borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }} /></label>
                <label className="block space-y-1"><span className="font-semibold">آدرس API (اختیاری)</span><input type="url" value={settings.telegramApiBase || 'https://api.telegram.org'} onChange={(e) => onUpdateSettings({ telegramApiBase: e.target.value })} placeholder="https://api.telegram.org" className="w-full px-3 py-2 rounded-xl border outline-none text-xs font-mono" style={{ backgroundColor: 'var(--tg-search-bg)', borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }} /><span className="block text-[10px]" style={{ color: 'var(--tg-text-muted)' }}>bridge.example.com آدرس نمونه بود و نباید استفاده شود؛ آدرس رسمی Telegram را نگه دارید.</span></label>
                <div className="grid grid-cols-2 gap-2"><button type="button" onClick={onTestTelegram} className="py-2 rounded-xl border text-xs font-bold cursor-pointer" style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}>تست توکن و Chat ID</button><button type="button" onClick={onConnectTelegram} className="py-2 rounded-xl text-xs font-bold text-white cursor-pointer" style={{ backgroundColor: 'var(--tg-accent)' }}>افزودن کانال به صفحه اول</button></div>
              </Section>
              <div className="p-3 rounded-2xl text-[11px] leading-relaxed" style={{ backgroundColor: 'var(--tg-code-bg)', color: 'var(--tg-text-secondary)' }}>ربات تاریخچه‌ی قبل از اضافه‌شدن یا مدیرشدن را از Telegram دریافت نمی‌کند؛ پس از اتصال، پست‌های جدید متن، عکس، ویدئو و فایل به‌صورت خودکار دریافت می‌شوند.</div>
            </>
          )}

          {tab === 'data' && (
            <>
              <div className="grid grid-cols-2 gap-2.5">
                <InfoTile label="حجم انبار رمزشده" value={fmtBytes(vaultBytes)} />
                <InfoTile
                  label="وضعیت برنامه"
                  value={relayLive ? 'فعال' : 'محدود'}
                  color={relayLive ? 'var(--tg-green)' : 'var(--tg-warn)'}
                />
                <InfoTile label="مخاطبان دفتر تلفن" value={`${phoneBookCount} نفر`} />
                <InfoTile label="امنیت" value="سرتاسری" />
              </div>

              <Section title="پشتیبان‌گیری رمزشده">
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                  یک فایل پشتیبان امن با رمز عبور خود بسازید یا فایل قبلی را بازیابی کنید. بدون رمز صحیح، فایل قابل خواندن نیست.
                </p>
                <input
                  type="password"
                  value={backupPass}
                  onChange={(e) => setBackupPass(e.target.value)}
                  placeholder="رمز فایل پشتیبان (حداقل ۶ کاراکتر)"
                  className="w-full px-3 py-2 rounded-xl border outline-none text-xs"
                  style={{ backgroundColor: 'var(--tg-search-bg)', borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
                />
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (backupPass.trim().length < 6) {
                        onNotify('رمز پشتیبان باید حداقل ۶ کاراکتر باشد.');
                        return;
                      }
                      onExportBackup(backupPass.trim());
                      setBackupPass('');
                    }}
                    className="flex-1 py-2 rounded-xl text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--tg-accent)' }}
                  >
                    <Download size={14} /> ساخت فایل پشتیبان
                  </button>
                  <button
                    type="button"
                    onClick={() => importRef.current?.click()}
                    className="flex-1 py-2 rounded-xl text-xs font-bold border inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
                  >
                    <Upload size={14} /> بازیابی فایل
                  </button>
                  <input
                    ref={importRef}
                    type="file"
                    accept=".gereh,.json,application/json"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      onImportBackup(file, backupPass.trim());
                      setBackupPass('');
                    }}
                  />
                </div>
              </Section>

              <button
                type="button"
                onClick={() => {
                  onSyncNow();
                  onNotify('پیام‌های جدید بررسی شدند.');
                }}
                className="w-full py-2.5 rounded-2xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text)' }}
              >
                <RefreshCw size={14} /> پاکسازی کش و همگام‌سازی دوباره
              </button>

              <div
                className="p-3.5 rounded-2xl border space-y-2"
                style={{ borderColor: 'var(--tg-danger-soft)', backgroundColor: 'var(--tg-danger-soft)' }}
              >
                <div className="font-bold" style={{ color: 'var(--tg-danger)' }}>
                  حذف کامل داده‌ها
                </div>
                <p className="text-[11px] leading-relaxed" style={{ color: 'var(--tg-text-secondary)' }}>
                  کلیدها، مخاطبان، گروه‌ها، کانال‌ها، پیام‌ها و عکس‌های پروفایل از این دستگاه حذف می‌شوند و بازگشتی ندارند.
                </p>
                {!confirmWipe ? (
                  <button
                    type="button"
                    onClick={() => setConfirmWipe(true)}
                    className="w-full py-2 rounded-xl text-xs font-bold text-white inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    style={{ backgroundColor: 'var(--tg-danger)' }}
                  >
                    <Trash2 size={14} /> حذف همه داده‌ها
                  </button>
                ) : (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={onWipeAll}
                      className="flex-1 py-2 rounded-xl text-xs font-bold text-white cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-danger)' }}
                    >
                      تأیید نهایی حذف
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmWipe(false)}
                      className="px-3 py-2 rounded-xl text-xs font-semibold cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-modal-bg)', color: 'var(--tg-text)' }}
                    >
                      انصراف
                    </button>
                  </div>
                )}
              </div>

              <div
                className="p-3 rounded-2xl text-[11px] flex items-center gap-2"
                style={{ backgroundColor: 'var(--tg-code-bg)', color: 'var(--tg-text-secondary)' }}
              >
                <Shield size={14} style={{ color: 'var(--tg-green)' }} />
                پیام‌ها سرتاسر رمزنگاری می‌شوند و کلیدها فقط روی دستگاه شما هستند.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({ title, children }) => (
  <div
    className="p-3.5 rounded-2xl border space-y-2.5"
    style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}
  >
    <div className="font-bold">{title}</div>
    {children}
  </div>
);

const ToggleRow: React.FC<{
  title: string;
  subtitle: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}> = ({ title, subtitle, checked, onChange }) => (
  <label
    className="flex items-center gap-3 p-3.5 rounded-2xl border cursor-pointer hover:bg-[var(--tg-bg-hover)]"
    style={{ borderColor: 'var(--tg-border)', backgroundColor: 'var(--tg-code-bg)' }}
  >
    <div className="flex-1 min-w-0">
      <div className="font-bold">{title}</div>
      <div className="text-[11px] mt-0.5 leading-snug" style={{ color: 'var(--tg-text-secondary)' }}>
        {subtitle}
      </div>
    </div>
    <input
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      className="w-4 h-4 accent-[var(--tg-accent)] cursor-pointer shrink-0"
    />
  </label>
);

const InfoTile: React.FC<{ label: string; value: string; color?: string }> = ({ label, value, color }) => (
  <div className="rounded-2xl p-3 border" style={{ backgroundColor: 'var(--tg-code-bg)', borderColor: 'var(--tg-border)' }}>
    <div className="text-[10.5px]" style={{ color: 'var(--tg-text-secondary)' }}>
      {label}
    </div>
    <div className="font-bold mt-1 text-sm" style={{ color: color || 'var(--tg-text)' }}>
      {value}
    </div>
  </div>
);
