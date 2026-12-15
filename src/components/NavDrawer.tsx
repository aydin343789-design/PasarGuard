import React from 'react';
import {
  Copy,
  KeyRound,
  Lock,
  Megaphone,
  Moon,
  Settings,
  Sun,
  UserPlus,
  Users,
} from 'lucide-react';
import { toFaDigits } from '../core/encoding';
import { makeShortCode } from '../core/shortLinks';
import type { LocalIdentity, ThemeMode } from '../core/types';
import { Avatar } from './Avatar';

interface NavDrawerProps {
  open: boolean;
  identity: LocalIdentity;
  theme: ThemeMode;
  online: boolean;
  relayPoolCount: number;
  nearbyCount: number;
  passcodeEnabled: boolean;
  onClose: () => void;
  onToggleTheme: () => void;
  onCopyHandle: () => void;
  onOpenIdentity: () => void;
  onOpenAddContact: () => void;
  onOpenCreateGroup: () => void;
  onOpenCreateChannel: () => void;
  onOpenSettings: () => void;
  onLockNow: () => void;
}

export const NavDrawer: React.FC<NavDrawerProps> = ({
  open,
  identity,
  theme,
  online,
  relayPoolCount,
  nearbyCount,
  passcodeEnabled,
  onClose,
  onToggleTheme,
  onCopyHandle,
  onOpenIdentity,
  onOpenAddContact,
  onOpenCreateGroup,
  onOpenCreateChannel,
  onOpenSettings,
  onLockNow,
}) => {
  if (!open) return null;

  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex"
      style={{ backgroundColor: 'var(--tg-overlay)' }}
      onClick={onClose}
    >
      <div
        className="w-[300px] max-w-[85vw] h-full flex flex-col shadow-2xl anim-drawer-rtl overflow-hidden"
        style={{ backgroundColor: 'var(--tg-modal-bg)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Drawer Header */}
        <div
          className="px-5 pt-6 pb-5 text-white"
          style={{ backgroundColor: 'var(--tg-drawer-header)' }}
        >
          <div className="flex items-start justify-between">
            <button
              type="button"
              onClick={() => run(onOpenIdentity)}
              className="cursor-pointer rounded-full ring-2 ring-white/25"
            >
              <Avatar name={identity.displayName} color={identity.avatarColor} src={identity.avatarUrl} size="lg" />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="تغییر تم روز و شب"
              className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition-colors cursor-pointer"
            >
              {theme === 'light' ? <Moon size={18} /> : <Sun size={18} />}
            </button>
          </div>

          <div className="mt-3.5">
            <div className="font-bold text-base truncate">{identity.displayName}</div>
            <button
              type="button"
              onClick={onCopyHandle}
              className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-white/85 hover:text-white cursor-pointer"
            >
              <span className="font-mono-ltr">@{makeShortCode('u', identity.ed25519Public)}</span>
              <Copy size={12} />
            </button>
          </div>
        </div>

        {/* Drawer Items */}
        <nav className="flex-1 overflow-y-auto tg-scroll py-2">
          <DrawerRow
            icon={<KeyRound size={19} />}
            label="پروفایل و لینک دعوت"
            hint="QR"
            onClick={() => run(onOpenIdentity)}
          />
          <DrawerRow
            icon={<UserPlus size={19} />}
            label="مخاطبین / افزودن"
            badge={nearbyCount > 0 ? toFaDigits(nearbyCount) : undefined}
            badgeColor="var(--tg-green)"
            onClick={() => run(onOpenAddContact)}
          />
          <DrawerRow
            icon={<Users size={19} />}
            label="گروه جدید"
            onClick={() => run(onOpenCreateGroup)}
          />
          <DrawerRow
            icon={<Megaphone size={19} />}
            label="کانال جدید"
            onClick={() => run(onOpenCreateChannel)}
          />

          <div className="my-2 border-t" style={{ borderColor: 'var(--tg-border)' }} />

          <DrawerRow
            icon={<Settings size={19} />}
            label="تنظیمات"
            onClick={() => run(onOpenSettings)}
          />
          
          {passcodeEnabled && (
            <DrawerRow
              icon={<Lock size={19} style={{ color: 'var(--tg-warn)' }} />}
              label="قفل کردن فوری برنامه"
              onClick={() => run(onLockNow)}
            />
          )}
        </nav>

        {/* Attribution footer matching mlmvpn GPLv3 notice */}
        <div
          className="px-5 py-3 border-t text-[11px] leading-relaxed"
          style={{ borderColor: 'var(--tg-border)', color: 'var(--tg-text-muted)' }}
        >
          <div className="font-semibold" style={{ color: 'var(--tg-text-secondary)' }}>
            گره · بدون سرور مرکزی
          </div>
          <div className="inline-flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: online ? 'var(--tg-green)' : 'var(--tg-warn)' }} />
            {online ? 'آماده ارسال پیام' : 'حالت آفلاین'}
            {relayPoolCount > 0 ? ` · ${relayPoolCount} پیام در صف` : ''}
          </div>
        </div>
      </div>
    </div>
  );
};

interface DrawerRowProps {
  icon: React.ReactNode;
  label: string;
  hint?: string;
  hintColor?: string;
  badge?: string;
  badgeColor?: string;
  onClick: () => void;
}

const DrawerRow: React.FC<DrawerRowProps> = ({
  icon,
  label,
  hint,
  hintColor,
  badge,
  badgeColor,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    className="w-full px-5 py-3 flex items-center gap-3.5 text-sm font-medium transition-colors cursor-pointer hover:bg-[var(--tg-bg-hover)] text-right"
    style={{ color: 'var(--tg-text)' }}
  >
    <span style={{ color: 'var(--tg-text-secondary)' }} className="shrink-0">
      {icon}
    </span>
    <span className="flex-1 truncate">{label}</span>
    {badge && (
      <span
        className="min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold text-white flex items-center justify-center tabular-nums"
        style={{ backgroundColor: badgeColor || 'var(--tg-accent)' }}
      >
        {badge}
      </span>
    )}
    {hint && !badge && (
      <span
        className="text-[11px] font-semibold"
        style={{ color: hintColor || 'var(--tg-text-muted)' }}
      >
        {hint}
      </span>
    )}
  </button>
);
