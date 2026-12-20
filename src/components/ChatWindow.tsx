import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Check,
  CheckCheck,
  Clock,
  Copy,
  Download,
  Eye,
  FileText,
  Image as ImageIcon,
  Info,
  Lock,
  Mic,
  MoreVertical,
  Paperclip,
  Pin,
  Reply,
  Search,
  SendHorizontal,
  ShieldCheck,
  Smile,
  Trash2,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { computeDataUrlHash, computeSafetyEmojis } from '../core/crypto';
import {
  formatBytesFa,
  formatDateLabelFa,
  formatDurationFa,
  formatTimeFa,
  MEDIA_CHUNK_SIZE,
  toFaDigits,
} from '../core/encoding';
import type {
  Chat,
  ChatMessage,
  Contact,
  LocalIdentity,
  MediaAttachment,
  MessageReplyRef,
  TransportConfig,
} from '../core/types';
import { Avatar } from './Avatar';
import { VoicePlayer } from './VoicePlayer';

interface ChatWindowProps {
  identity: LocalIdentity;
  chat: Chat | null;
  contact?: Contact;
  messages: ChatMessage[];
  transport: TransportConfig;
  relayLive: boolean;
  isPeerTyping: boolean;
  textSize: number;
  onBack: () => void;
  onSendMessage: (payload: {
    text: string;
    media?: MediaAttachment;
    replyTo?: MessageReplyRef;
  }) => void;
  onInspectMessage?: (msg: ChatMessage) => void;
  onDeleteMessage: (chatId: string, msgId: string) => void;
  onToggleReaction: (chatId: string, msgId: string, emoji: string) => void;
  onOpenInfo: () => void;
  onToggleMute: (chatId: string) => void;
  onTogglePin: (chatId: string) => void;
  onClearHistory: (chatId: string) => void;
  onRotateGroupKey?: (chatId: string) => void;
  onPreviewImage: (media: MediaAttachment, caption: string) => void;
  onJoinInvite: (payload: string) => void;
  onNotify: (msg: string) => void;
}

const QUICK_REACTIONS = ['👍', '❤️', '🔥', '😂', '👏', '🔐'];
const EMOJI_GRID = [
  '😊', '😂', '❤️', '🙏', '👍', '👏', '🔥', '✨',
  '😍', '🤝', '🎉', '💯', '🤔', '😎', '🥳', '😌',
  '🔐', '🛡️', '🔑', '📡', '📶', '🚀', '🌿', '☕',
  '📌', '📎', '🎙️', '📷', '✅', '⚡', '🌙', '🕊️',
];

const MAX_FILE_BYTES = 8 * 1024 * 1024; // 8 MiB practical cap for encrypted vault + relay packet size

async function compressImageFile(file: File): Promise<{
  dataUrl: string;
  sizeBytes: number;
  width: number;
  height: number;
  mimeType: string;
}> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('خواندن تصویر ناموفق بود'));
    reader.readAsDataURL(file);
  });

  return await new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 2048;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = maxDim / Math.max(width, height);
        width = Math.round(width * scale);
        height = Math.round(height * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ dataUrl: rawUrl, sizeBytes: file.size, width, height, mimeType: file.type });
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const outUrl = canvas.toDataURL('image/jpeg', 0.90);
      const approxBytes = Math.round((outUrl.length * 3) / 4);
      resolve({ dataUrl: outUrl, sizeBytes: approxBytes, width, height, mimeType: 'image/jpeg' });
    };
    img.onerror = () => {
      resolve({ dataUrl: rawUrl, sizeBytes: file.size, width: 0, height: 0, mimeType: file.type });
    };
    img.src = rawUrl;
  });
}

export const ChatWindow: React.FC<ChatWindowProps> = ({
  identity,
  chat,
  contact,
  messages,
  transport,
  relayLive,
  isPeerTyping,
  textSize,
  onBack,
  onSendMessage,
  onInspectMessage: _onInspectMessage,
  onDeleteMessage,
  onToggleReaction,
  onOpenInfo,
  onToggleMute,
  onTogglePin,
  onClearHistory,
  onRotateGroupKey: _onRotateGroupKey,
  onPreviewImage,
  onJoinInvite,
  onNotify,
}) => {
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<MessageReplyRef | null>(null);
  const [pendingMedia, setPendingMedia] = useState<MediaAttachment | null>(null);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeActionMsgId, setActiveActionMsgId] = useState<string | null>(null);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [isSynthRecording, setIsSynthRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordSamplesRef = useRef<number[]>([]);
  const recordStartRef = useRef<number>(0);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const msgNodesRef = useRef<Record<string, HTMLDivElement | null>>({});
  const moreRef = useRef<HTMLDivElement | null>(null);

  // Reset transient UI when switching chats
  useEffect(() => {
    setReplyTo(null);
    setPendingMedia(null);
    setShowAttachMenu(false);
    setShowEmojiPicker(false);
    setShowMoreMenu(false);
    setSearchOpen(false);
    setSearchQuery('');
    setActiveActionMsgId(null);
  }, [chat?.id]);

  // Scroll smoothly to latest message
  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat?.id, messages.length, isPeerTyping]);

  // Close menus on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setShowMoreMenu(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  // Cleanup recorder on unmount
  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  const safetyEmojis = useMemo(() => {
    if (!contact) return [];
    return computeSafetyEmojis(identity.ed25519Public, contact.ed25519Public);
  }, [identity.ed25519Public, contact]);

  const displayedMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        m.media?.name.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q)
    );
  }, [messages, searchQuery]);

  if (!chat) {
    return (
      <main className="hidden md:flex flex-1 h-full tg-wallpaper items-center justify-center p-6">
        <div
          className="relative z-10 px-5 py-2.5 rounded-full text-sm font-medium backdrop-blur-xs shadow-xs"
          style={{
            backgroundColor: 'var(--tg-system-bg)',
            color: 'var(--tg-system-text)',
          }}
        >
          یک گفتگو را برای شروع پیام‌رسانی بدون سرور انتخاب کنید
        </div>
      </main>
    );
  }

  const isChannelAdmin = Boolean(chat.adminIds?.includes(identity.id));
  const isOpenPublicChannel = chat.kind === 'channel' && chat.channelSettings?.onlyAdminsPost === false;
  const canWrite =
    chat.kind !== 'channel' ||
    Boolean(chat.isOwner && chat.channelPrivKey) ||
    isChannelAdmin ||
    isOpenPublicChannel;

  const headerSubtitle = () => {
    if (chat.kind === 'saved') return 'یادداشت‌های شخصی';
    if (chat.kind === 'direct') {
      if (isPeerTyping) return 'در حال نوشتن…';
      if (!transport.online) return 'آفلاین';
      if (contact?.isNearbyOnline && transport.nearbyEnabled) return 'آنلاین · نزدیک';
      return relayLive ? 'آنلاین' : 'در حال اتصال…';
    }
    if (chat.kind === 'group') {
      const count = chat.members?.length || 1;
      return `${toFaDigits(count)} عضو`;
    }
    const subs = chat.estimatedSubscribers || 1;
    return isOpenPublicChannel
      ? `${toFaDigits(subs.toLocaleString('en-US'))} عضو · کانال عمومی`
      : `${toFaDigits(subs.toLocaleString('en-US'))} مشترک`;
  };

  const handleFilePick = async (e: React.ChangeEvent<HTMLInputElement>, asImage: boolean) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    setShowAttachMenu(false);
    if (!file) return;

    const extensionLooksLikeImage = /\.(avif|bmp|gif|heic|heif|jpe?g|png|webp)$/i.test(file.name);
    const isImageSelection = asImage && (file.type.startsWith('image/') || extensionLooksLikeImage);

    if (isImageSelection) {
      try {
        const compressed = await compressImageFile(file);
        const { sha256Hex, chunkCount } = computeDataUrlHash(compressed.dataUrl);
        setPendingMedia({
          kind: 'image',
          name: file.name,
          mimeType: compressed.mimeType,
          sizeBytes: compressed.sizeBytes,
          chunkCount,
          chunkSize: MEDIA_CHUNK_SIZE,
          sha256Hex,
          dataUrl: compressed.dataUrl,
          width: compressed.width,
          height: compressed.height,
        });
      } catch {
        onNotify('خطا در خواندن تصویر انتخاب‌شده.');
      }
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      onNotify('حداکثر حجم فایل ۸ مگابایت است. برای ویدئوهای بزرگ‌تر، ابتدا آن‌ها را کوتاه یا فشرده کنید.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const { sha256Hex, chunkCount } = computeDataUrlHash(dataUrl);
      setPendingMedia({
        kind: file.type.startsWith('video/') ? 'video' : 'file',
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        chunkCount,
        chunkSize: MEDIA_CHUNK_SIZE,
        sha256Hex,
        dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const startVoiceRecording = async () => {
    setShowAttachMenu(false);
    setShowEmojiPicker(false);
    recordSamplesRef.current = [];
    recordStartRef.current = Date.now();
    setRecordSec(0);

    const beginTimer = () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = window.setInterval(() => {
        const sec = (Date.now() - recordStartRef.current) / 1000;
        setRecordSec(sec);
        recordSamplesRef.current.push(0.25 + Math.random() * 0.72);
      }, 140);
    };

    if (navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined') {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        streamRef.current = stream;
        audioChunksRef.current = [];
        const recorder = new MediaRecorder(stream);
        recorderRef.current = recorder;
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        recorder.start();
        setIsSynthRecording(false);
        setRecording(true);
        beginTimer();
        return;
      } catch {
        // Gracefully fall back to synthetic encrypted voice note when mic permission is denied
      }
    }

    setIsSynthRecording(true);
    setRecording(true);
    beginTimer();
    onNotify('میکروفون در دسترس نبود؛ حالت ضبط صوتی آزمایشی فعال شد.');
  };

  const stopVoiceRecording = (send: boolean) => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const elapsedSec = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000));
    const rawSamples = recordSamplesRef.current;
    const waveform: number[] = [];
    for (let i = 0; i < 28; i++) {
      const idx = Math.floor((i / 28) * rawSamples.length);
      waveform.push(Number((rawSamples[idx] ?? 0.3 + ((i * 19) % 7) * 0.1).toFixed(2)));
    }

    const finalizeSynth = () => {
      const markerPayload = `data:application/octet-stream;base64,${btoa(`gereh-voice-demo:${Date.now()}:${elapsedSec}s`)}`;
      const { sha256Hex, chunkCount } = computeDataUrlHash(markerPayload);
      onSendMessage({
        text: '',
        replyTo: replyTo || undefined,
        media: {
          kind: 'voice',
          name: `voice-${elapsedSec}s.ogg`,
          mimeType: 'audio/ogg',
          sizeBytes: elapsedSec * 3840,
          chunkCount,
          chunkSize: MEDIA_CHUNK_SIZE,
          sha256Hex,
          dataUrl: markerPayload,
          durationSec: elapsedSec,
          waveform,
          syntheticTone: true,
        },
      });
      setReplyTo(null);
    };

    const recorder = recorderRef.current;
    const stream = streamRef.current;
    recorderRef.current = null;
    streamRef.current = null;
    setRecording(false);
    setRecordSec(0);

    if (!recorder || isSynthRecording) {
      stream?.getTracks().forEach((t) => t.stop());
      if (send) finalizeSynth();
      return;
    }

    if (!send) {
      recorder.stop();
      stream?.getTracks().forEach((t) => t.stop());
      return;
    }

    recorder.onstop = () => {
      stream?.getTracks().forEach((t) => t.stop());
      const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = String(reader.result || '');
        const { sha256Hex, chunkCount } = computeDataUrlHash(dataUrl);
        onSendMessage({
          text: '',
          replyTo: replyTo || undefined,
          media: {
            kind: 'voice',
            name: `voice-${elapsedSec}s.webm`,
            mimeType: blob.type || 'audio/webm',
            sizeBytes: blob.size,
            chunkCount,
            chunkSize: MEDIA_CHUNK_SIZE,
            sha256Hex,
            dataUrl,
            durationSec: elapsedSec,
            waveform,
          },
        });
        setReplyTo(null);
      };
      reader.readAsDataURL(blob);
    };
    recorder.stop();
  };

  const handleSubmit = () => {
    const trimmed = text.trim();
    if (!trimmed && !pendingMedia) return;
    onSendMessage({
      text: trimmed,
      media: pendingMedia || undefined,
      replyTo: replyTo || undefined,
    });
    setText('');
    setPendingMedia(null);
    setReplyTo(null);
    setShowEmojiPicker(false);
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto';
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmit();
    }
  };

  const scrollToMessage = (id: string) => {
    const node = msgNodesRef.current[id];
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    node.classList.add('ring-2', 'ring-[var(--tg-accent)]', 'rounded-2xl');
    setTimeout(() => {
      node.classList.remove('ring-2', 'ring-[var(--tg-accent)]', 'rounded-2xl');
    }, 1200);
  };

  const triggerDownload = (media: MediaAttachment) => {
    const a = document.createElement('a');
    a.href = media.dataUrl;
    a.download = media.name;
    a.click();
  };

  let lastDateLabel = '';

  return (
    <main className="flex flex-col flex-1 h-full min-w-0 tg-wallpaper">
      {/* Telegram Chat Header */}
      <header
        className="relative z-20 flex items-center gap-2.5 px-2.5 sm:px-4 h-15 shrink-0 border-b shadow-2xs"
        style={{
          backgroundColor: 'var(--tg-bg)',
          borderColor: 'var(--tg-border)',
        }}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label="بازگشت به فهرست گفتگوها"
          className="md:hidden w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
          style={{ color: 'var(--tg-text-secondary)' }}
        >
          <ArrowRight size={20} />
        </button>

        <button
          type="button"
          onClick={onOpenInfo}
          className="flex items-center gap-3 flex-1 min-w-0 text-right cursor-pointer py-1 rounded-xl"
        >
          <Avatar
            name={chat.title}
            color={chat.avatarColor}
            src={chat.avatarUrl}
            kind={chat.kind}
            size="sm"
            online={Boolean(contact?.isNearbyOnline && transport.online)}
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              {chat.kind === 'direct' && (
                <Lock size={13} style={{ color: 'var(--tg-green)' }} className="shrink-0" />
              )}
              <h2 className="text-[15px] font-bold truncate" style={{ color: 'var(--tg-text)' }}>
                {chat.title}
              </h2>
              {chat.kind === 'channel' && (
                <BadgeCheck size={15} style={{ color: 'var(--tg-accent)' }} className="shrink-0" />
              )}
              {chat.kind === 'channel' && chat.isOwner && (
                <span
                  className="text-[9.5px] font-bold px-1.5 py-0.5 rounded-full shrink-0"
                  style={{ backgroundColor: 'var(--tg-green-soft)', color: 'var(--tg-green)' }}
                  title="شما مالک این کانال هستید"
                >
                  مالک
                </span>
              )}
              {contact?.verified && (
                <ShieldCheck
                  size={15}
                  style={{ color: 'var(--tg-green)' }}
                  className="shrink-0"
                  aria-label="کد ۴ نمادی تأیید شد"
                />
              )}
              {contact?.isSimulatedPeer && (
                <span
                  className="text-[9.5px] font-bold px-1.5 py-0.5 rounded-full shrink-0"
                  style={{ backgroundColor: 'var(--tg-warn-soft)', color: 'var(--tg-warn)' }}
                  title="این مخاطب یک همتای آزمایشی داخلی با کلیدهای مستقل است؛ برای پیام واقعی از لینک دعوت استفاده کنید."
                >
                  آزمایشی
                </span>
              )}
            </div>
            <p
              className="text-xs truncate tabular-nums"
              style={{
                color: isPeerTyping
                  ? 'var(--tg-accent)'
                  : !transport.online && chat.kind !== 'saved'
                    ? 'var(--tg-warn)'
                    : 'var(--tg-text-secondary)',
              }}
            >
              {headerSubtitle()}
            </p>
          </div>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          {chat.kind === 'direct' && safetyEmojis.length === 4 && (
            <button
              type="button"
              onClick={onOpenInfo}
              title="کد تأیید ۴ نمادی رمزنگاری سرتاسری"
              className="hidden sm:inline-flex items-center gap-0.5 px-2.5 py-1 rounded-full text-xs border cursor-pointer hover:bg-[var(--tg-bg-hover)] ml-1"
              style={{ borderColor: 'var(--tg-border)' }}
            >
              {safetyEmojis.map((em, i) => (
                <span key={i}>{em}</span>
              ))}
            </button>
          )}

          {chat.kind === 'channel' && (
            <button
              type="button"
              onClick={onOpenInfo}
              title={chat.isOwner ? 'مدیریت کانال: ویرایش، لینک اشتراک و آمار' : 'اطلاعات کانال'}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer hover:bg-[var(--tg-bg-hover)]"
              style={{ color: 'var(--tg-accent)', backgroundColor: 'var(--tg-accent-soft)' }}
            >
              <Info size={13} />
              <span className="hidden sm:inline">
                {chat.isOwner ? 'مدیریت کانال' : 'اطلاعات کانال'}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              setSearchOpen((v) => !v);
              setSearchQuery('');
            }}
            aria-label="جستجو در پیام‌ها"
            className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
            style={{ color: searchOpen ? 'var(--tg-accent)' : 'var(--tg-text-secondary)' }}
          >
            <Search size={19} />
          </button>



          <div ref={moreRef} className="relative">
            <button
              type="button"
              onClick={() => setShowMoreMenu((v) => !v)}
              aria-label="گزینه‌های بیشتر"
              className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer hover:bg-[var(--tg-bg-hover)]"
              style={{ color: 'var(--tg-text-secondary)' }}
            >
              <MoreVertical size={19} />
            </button>

            {showMoreMenu && (
              <div
                className="absolute left-0 top-11 w-52 rounded-2xl py-1.5 shadow-xl border anim-modal z-30"
                style={{
                  backgroundColor: 'var(--tg-modal-bg)',
                  borderColor: 'var(--tg-border)',
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    onOpenInfo();
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-sm hover:bg-[var(--tg-bg-hover)] cursor-pointer"
                  style={{ color: 'var(--tg-text)' }}
                >
                  <Info size={16} style={{ color: 'var(--tg-text-secondary)' }} />
                  اطلاعات و امنیت
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    onTogglePin(chat.id);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-sm hover:bg-[var(--tg-bg-hover)] cursor-pointer"
                  style={{ color: 'var(--tg-text)' }}
                >
                  <Pin size={16} style={{ color: 'var(--tg-text-secondary)' }} />
                  {chat.pinned ? 'برداشتن سنجاق' : 'سنجاق به بالا'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    onToggleMute(chat.id);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-sm hover:bg-[var(--tg-bg-hover)] cursor-pointer"
                  style={{ color: 'var(--tg-text)' }}
                >
                  {chat.muted ? (
                    <Volume2 size={16} style={{ color: 'var(--tg-text-secondary)' }} />
                  ) : (
                    <VolumeX size={16} style={{ color: 'var(--tg-text-secondary)' }} />
                  )}
                  {chat.muted ? 'فعال‌سازی اعلان' : 'بی‌صدا کردن'}
                </button>
                <div className="my-1 border-t" style={{ borderColor: 'var(--tg-border)' }} />
                <button
                  type="button"
                  onClick={() => {
                    setShowMoreMenu(false);
                    onClearHistory(chat.id);
                  }}
                  className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-sm hover:bg-[var(--tg-bg-hover)] cursor-pointer"
                  style={{ color: 'var(--tg-danger)' }}
                >
                  <Trash2 size={16} />
                  پاکسازی تاریخچه محلی
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Optional in-chat search strip */}
      {searchOpen && (
        <div
          className="relative z-10 flex items-center gap-2 px-4 py-2 border-b"
          style={{ backgroundColor: 'var(--tg-bg)', borderColor: 'var(--tg-border)' }}
        >
          <Search size={16} style={{ color: 'var(--tg-text-muted)' }} />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="جستجو در پیام‌های رمزگشایی‌شده این گفتگو…"
            autoFocus
            className="flex-1 bg-transparent text-sm outline-none"
            style={{ color: 'var(--tg-text)' }}
          />
          {searchQuery && (
            <span className="text-xs tabular-nums" style={{ color: 'var(--tg-text-secondary)' }}>
              {toFaDigits(displayedMessages.length)} نتیجه
            </span>
          )}
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
            className="cursor-pointer"
            style={{ color: 'var(--tg-text-muted)' }}
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Offline delivery reminder strip */}
      {!transport.online && chat.kind !== 'saved' && canWrite && (
        <div
          className="relative z-10 px-4 py-1.5 text-xs flex items-center justify-center gap-2 font-medium"
          style={{ backgroundColor: 'var(--tg-warn-soft)', color: 'var(--tg-warn)' }}
        >
          <WifiOff size={13} />
          <span>آفلاین هستید — پیام‌ها پس از اتصال ارسال می‌شوند.</span>
        </div>
      )}

      {/* Message Stream */}
      <div
        className="relative z-10 flex-1 overflow-y-auto tg-scroll px-3 sm:px-6 md:px-10 py-4"
        onClick={() => setActiveActionMsgId(null)}
      >
        <div className="max-w-3xl mx-auto space-y-2">
          {/* End-to-end encryption notice pill */}
          {!searchQuery && chat.kind === 'direct' && (
            <div className="flex justify-center my-2">
              <button
                type="button"
                onClick={onOpenInfo}
                className="max-w-md text-center px-4 py-2 rounded-2xl text-[12px] leading-relaxed backdrop-blur-xs cursor-pointer transition-opacity hover:opacity-95"
                style={{
                  backgroundColor: 'var(--tg-system-bg)',
                  color: 'var(--tg-system-text)',
                }}
              >
                <span className="inline-flex items-center gap-1 font-semibold">
                  <Lock size={12} />
                  گفتگوی امن با رمزنگاری سرتاسری
                </span>
              </button>
            </div>
          )}

          {displayedMessages.map((msg) => {
            const dateLabel = formatDateLabelFa(msg.timestamp);
            const showDate = dateLabel !== lastDateLabel;
            lastDateLabel = dateLabel;

            if (msg.isSystem) {
              return (
                <React.Fragment key={msg.id}>
                  {showDate && (
                    <div className="flex justify-center my-3">
                      <span
                        className="px-3 py-1 rounded-full text-[11px] font-medium backdrop-blur-xs"
                        style={{
                          backgroundColor: 'var(--tg-system-bg)',
                          color: 'var(--tg-system-text)',
                        }}
                      >
                        {dateLabel}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-center my-2">
                    <span
                      className="px-3.5 py-1 rounded-full text-[11px] font-medium backdrop-blur-xs text-center"
                      style={{
                        backgroundColor: 'var(--tg-system-bg)',
                        color: 'var(--tg-system-text)',
                      }}
                    >
                      {msg.text}
                    </span>
                  </div>
                </React.Fragment>
              );
            }

            const isOut = msg.outgoing && (chat.kind !== 'channel' || isOpenPublicChannel);
            const actionsVisible = activeActionMsgId === msg.id;

            return (
              <React.Fragment key={msg.id}>
                {showDate && (
                  <div className="flex justify-center my-3">
                    <span
                      className="px-3 py-1 rounded-full text-[11px] font-medium backdrop-blur-xs"
                      style={{
                        backgroundColor: 'var(--tg-system-bg)',
                        color: 'var(--tg-system-text)',
                      }}
                    >
                      {dateLabel}
                    </span>
                  </div>
                )}

                <div
                  ref={(el) => {
                    msgNodesRef.current[msg.id] = el;
                  }}
                  className={`group flex items-end gap-2 anim-msg transition-all ${
                    chat.kind === 'channel' && !isOpenPublicChannel
                      ? 'justify-start'
                      : isOut
                        ? 'justify-start'
                        : 'justify-end'
                  }`}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setActiveActionMsgId(actionsVisible ? null : msg.id);
                  }}
                >
                  {/* Group avatar on incoming */}
                  {chat.kind === 'group' && !isOut && (
                    <Avatar
                      name={msg.senderName}
                      color={msg.senderColor || chat.avatarColor}
                      size="xs"
                      className="order-2 mb-0.5"
                    />
                  )}

                  <div
                    className={`relative max-w-[85%] sm:max-w-[74%] px-3 py-2 ${
                      isOut ? 'bubble-out' : 'bubble-in'
                    }`}
                  >
                    {/* Sender title inside groups or channels */}
                    {chat.kind === 'group' && !isOut && (
                      <div
                        className="text-[12px] font-bold mb-0.5 truncate"
                        style={{ color: 'var(--tg-accent)' }}
                      >
                        {msg.senderName}
                      </div>
                    )}
                    {chat.kind === 'channel' && (
                      <div className="flex items-center gap-1.5 mb-1">
                        <span className="text-[12px] font-bold" style={{ color: 'var(--tg-accent)' }}>
                          {isOpenPublicChannel && msg.senderName && msg.senderName !== chat.title
                            ? msg.senderName
                            : chat.title}
                        </span>
                        {msg.senderId === chat.channelId && (
                          <BadgeCheck size={13} style={{ color: 'var(--tg-accent)' }} />
                        )}
                      </div>
                    )}

                    {/* Reply preview bar */}
                    {msg.replyTo && (
                      <button
                        type="button"
                        onClick={() => scrollToMessage(msg.replyTo!.id)}
                        className="w-full text-right rounded-lg px-2.5 py-1 mb-1.5 border-r-[3px] block cursor-pointer"
                        style={{
                          backgroundColor: isOut
                            ? 'var(--tg-bubble-out-reply-bg)'
                            : 'var(--tg-bubble-in-reply-bg)',
                          borderColor: isOut
                            ? 'var(--tg-bubble-out-reply-bar)'
                            : 'var(--tg-bubble-in-reply-bar)',
                        }}
                      >
                        <div
                          className="text-[11px] font-bold truncate"
                          style={{
                            color: isOut
                              ? 'var(--tg-bubble-out-reply-bar)'
                              : 'var(--tg-bubble-in-reply-bar)',
                          }}
                        >
                          {msg.replyTo.senderName}
                        </div>
                        <div
                          className="text-[11px] truncate opacity-85"
                          style={{ color: 'var(--tg-text)' }}
                        >
                          {msg.replyTo.preview}
                        </div>
                      </button>
                    )}

                    {/* Telegram-style group/channel invite card */}
                    {msg.invite && (
                      <div
                        className="rounded-xl overflow-hidden border mb-1.5 min-w-[230px]"
                        style={{ borderColor: 'var(--tg-border)', backgroundColor: 'var(--tg-bg)' }}
                      >
                        <div className="flex items-center gap-2.5 p-2.5">
                          <Avatar
                            name={msg.invite.title}
                            color={msg.invite.avatarColor}
                            kind={msg.invite.kind === 'group' ? 'group' : 'channel'}
                            size="sm"
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[12.5px] font-bold truncate" style={{ color: 'var(--tg-text)' }}>
                              {msg.invite.title}
                            </div>
                            <div className="text-[10.5px]" style={{ color: 'var(--tg-text-secondary)' }}>
                              {msg.invite.membersLabel}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onJoinInvite(msg.invite!.payload);
                          }}
                          className="w-full py-2 text-[12px] font-bold cursor-pointer"
                          style={{ backgroundColor: 'var(--tg-accent)', color: '#ffffff' }}
                        >
                          {msg.invite.kind === 'group' ? 'عضویت در گروه' : 'مشاهده و عضویت در کانال'}
                        </button>
                      </div>
                    )}

                    {/* Media payload: Image */}
                    {msg.media?.kind === 'image' && (
                      <div className="mb-1.5 -mx-1 -mt-0.5 overflow-hidden rounded-xl relative">
                        <img
                          src={msg.media.dataUrl}
                          alt={msg.media.name}
                          onClick={() => onPreviewImage(msg.media!, msg.text)}
                          className="max-h-72 w-full object-cover cursor-pointer block"
                        />
                        <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-black/55 text-white backdrop-blur-xs">
                          {formatBytesFa(msg.media.sizeBytes)}
                        </span>
                      </div>
                    )}

                    {msg.media?.kind === 'video' && (
                      <div className="mb-1.5 -mx-1 -mt-0.5 overflow-hidden rounded-xl relative">
                        <video src={msg.media.dataUrl} controls playsInline className="max-h-72 w-full object-cover block" />
                        <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full text-[10px] font-medium bg-black/55 text-white">{formatBytesFa(msg.media.sizeBytes)}</span>
                      </div>
                    )}

                    {/* Media payload: File */}
                    {msg.media?.kind === 'file' && (
                      <button
                        type="button"
                        onClick={() => triggerDownload(msg.media!)}
                        className="flex items-center gap-2.5 py-1 pr-0.5 pl-2 mb-1 rounded-xl text-right cursor-pointer hover:opacity-90 min-w-[205px]"
                      >
                        <div
                          className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0"
                          style={{
                            backgroundColor: isOut ? 'var(--tg-bubble-out-meta)' : 'var(--tg-accent)',
                          }}
                        >
                          <Download size={17} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div
                            className="text-[13px] font-semibold truncate selectable"
                            style={{ color: 'var(--tg-text)' }}
                          >
                            {msg.media.name}
                          </div>
                          <div
                            className="text-[11px] tabular-nums"
                            style={{
                              color: isOut ? 'var(--tg-bubble-out-meta)' : 'var(--tg-text-secondary)',
                            }}
                          >
                            {formatBytesFa(msg.media.sizeBytes)}
                          </div>
                        </div>
                      </button>
                    )}

                    {/* Media payload: Voice */}
                    {msg.media?.kind === 'voice' && (
                      <div className="mb-0.5">
                        <VoicePlayer media={msg.media} outgoing={isOut} />
                      </div>
                    )}

                    {/* Text content */}
                    {msg.text && (
                      <p
                        className="leading-[1.65] whitespace-pre-wrap break-words selectable"
                        style={{ color: 'var(--tg-text)', fontSize: `${textSize}px` }}
                      >
                        {renderTextWithLinks(msg.text, onJoinInvite)}
                      </p>
                    )}

                    {/* Reactions row */}
                    {msg.reactions && Object.keys(msg.reactions).length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-1.5">
                        {Object.entries(msg.reactions).map(([emoji, users]) => {
                          if (!users.length) return null;
                          const mine = users.includes(identity.id);
                          return (
                            <button
                              key={emoji}
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onToggleReaction(chat.id, msg.id, emoji);
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border cursor-pointer transition-transform active:scale-95"
                              style={{
                                backgroundColor: mine
                                  ? 'var(--tg-accent-soft)'
                                  : 'rgba(128,128,128,0.09)',
                                borderColor: mine ? 'var(--tg-accent)' : 'transparent',
                                color: 'var(--tg-text)',
                              }}
                            >
                              <span>{emoji}</span>
                              <span className="text-[10px] font-semibold tabular-nums">
                                {toFaDigits(users.length)}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Footer meta row: time, transport hint, views, delivery ticks, quick inspect */}
                    <div
                      className="flex items-center justify-end gap-1.5 mt-1 text-[10.5px] tabular-nums"
                      style={{
                        color: isOut ? 'var(--tg-bubble-out-meta)' : 'var(--tg-bubble-in-meta)',
                      }}
                    >


                      {chat.kind === 'channel' && typeof msg.views === 'number' && (
                        <span className="inline-flex items-center gap-0.5 ml-1">
                          <Eye size={11} />
                          {toFaDigits(msg.views)}
                        </span>
                      )}

                      <span>{formatTimeFa(msg.timestamp)}</span>

                      {isOut && (
                        <span
                          title={
                            msg.status === 'queued'
                              ? 'در حال ارسال'
                              : msg.status === 'relayed'
                                ? 'ارسال شد'
                                : 'تحویل داده شد'
                          }
                        >
                          {msg.status === 'queued' ? (
                            <Clock size={12} />
                          ) : msg.status === 'relayed' ? (
                            <Check size={14} />
                          ) : (
                            <CheckCheck size={14} />
                          )}
                        </span>
                      )}
                    </div>

                    {/* Floating action bar on right-click or hover */}
                    {actionsVisible && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className={`absolute bottom-full mb-1.5 z-30 rounded-2xl shadow-xl border p-1.5 anim-modal ${
                          isOut ? 'right-0' : 'left-0'
                        }`}
                        style={{
                          backgroundColor: 'var(--tg-modal-bg)',
                          borderColor: 'var(--tg-border)',
                        }}
                      >
                        <div className="flex items-center gap-0.5 px-1 pb-1.5 mb-1 border-b" style={{ borderColor: 'var(--tg-border)' }}>
                          {QUICK_REACTIONS.map((em) => (
                            <button
                              key={em}
                              type="button"
                              onClick={() => {
                                onToggleReaction(chat.id, msg.id, em);
                                setActiveActionMsgId(null);
                              }}
                              className="w-7 h-7 rounded-full hover:bg-[var(--tg-bg-hover)] flex items-center justify-center text-sm cursor-pointer transition-transform hover:scale-125"
                            >
                              {em}
                            </button>
                          ))}
                        </div>
                        <div className="flex flex-col min-w-[168px]">
                          {canWrite && (
                            <button
                              type="button"
                              onClick={() => {
                                setReplyTo({
                                  id: msg.id,
                                  senderName: msg.outgoing ? 'شما' : msg.senderName,
                                  preview:
                                    msg.text ||
                                    (msg.media?.kind === 'image'
                                      ? 'عکس'
                                      : msg.media?.kind === 'voice'
                                        ? 'پیام صوتی'
                                        : msg.media?.name || ''),
                                });
                                setActiveActionMsgId(null);
                                textareaRef.current?.focus();
                              }}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-[var(--tg-bg-hover)] cursor-pointer"
                              style={{ color: 'var(--tg-text)' }}
                            >
                              <Reply size={14} /> پاسخ
                            </button>
                          )}

                          {msg.text && (
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard?.writeText(msg.text);
                                onNotify('متن پیام کپی شد.');
                                setActiveActionMsgId(null);
                              }}
                              className="px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-[var(--tg-bg-hover)] cursor-pointer"
                              style={{ color: 'var(--tg-text)' }}
                            >
                              <Copy size={14} /> کپی متن
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              onDeleteMessage(chat.id, msg.id);
                              setActiveActionMsgId(null);
                            }}
                            className="px-2.5 py-1.5 rounded-xl text-xs font-medium flex items-center gap-2 hover:bg-[var(--tg-bg-hover)] cursor-pointer"
                            style={{ color: 'var(--tg-danger)' }}
                          >
                            <Trash2 size={14} /> حذف از دستگاه
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Subtle hover quick triggers beside bubble */}
                  <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 self-center shrink-0">
                    {canWrite && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setReplyTo({
                            id: msg.id,
                            senderName: msg.outgoing ? 'شما' : msg.senderName,
                            preview: msg.text || msg.media?.name || 'رسانه',
                          });
                          textareaRef.current?.focus();
                        }}
                        title="پاسخ"
                        className="w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-xs cursor-pointer"
                        style={{ backgroundColor: 'var(--tg-system-bg)', color: '#fff' }}
                      >
                        <Reply size={13} />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveActionMsgId(actionsVisible ? null : msg.id);
                      }}
                      title="گزینه‌های بیشتر"
                      className="w-7 h-7 rounded-full flex items-center justify-center backdrop-blur-xs cursor-pointer"
                      style={{ backgroundColor: 'var(--tg-system-bg)', color: '#fff' }}
                    >
                      <MoreVertical size={13} />
                    </button>
                  </div>
                </div>
              </React.Fragment>
            );
          })}

          {isPeerTyping && (
            <div className="flex justify-end anim-msg">
              <div className="bubble-in px-4 py-2.5 inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[var(--tg-accent)] anim-pulse-dot" />
                <span
                  className="w-2 h-2 rounded-full bg-[var(--tg-accent)] anim-pulse-dot"
                  style={{ animationDelay: '0.2s' }}
                />
                <span
                  className="w-2 h-2 rounded-full bg-[var(--tg-accent)] anim-pulse-dot"
                  style={{ animationDelay: '0.4s' }}
                />
              </div>
            </div>
          )}

          <div ref={listEndRef} className="h-2" />
        </div>
      </div>

      {/* Bottom Composer or Read-Only Channel Mute Footer */}
      <div className="relative z-20 px-2.5 sm:px-6 pb-3 pt-1">
        <div className="max-w-3xl mx-auto">
          {!canWrite ? (
            <button
              type="button"
              onClick={() => onToggleMute(chat.id)}
              className="w-full h-12 rounded-2xl shadow-md border flex items-center justify-center gap-2 text-sm font-bold cursor-pointer transition-colors hover:bg-[var(--tg-bg-hover)]"
              style={{
                backgroundColor: 'var(--tg-input-bg)',
                borderColor: 'var(--tg-border)',
                color: 'var(--tg-accent)',
              }}
            >
              {chat.muted ? <Volume2 size={18} /> : <VolumeX size={18} />}
              <span>{chat.muted ? 'فعال کردن اعلان‌های کانال' : 'بی‌صدا کردن کانال'}</span>
            </button>
          ) : (
            <div className="relative flex items-end gap-2">
              {/* Hidden file pickers */}
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFilePick(e, true)}
              />
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => handleFilePick(e, false)}
              />

              {/* Emoji popover */}
              {showEmojiPicker && (
                <div
                  className="absolute bottom-15 right-0 w-72 p-3 rounded-2xl shadow-xl border grid grid-cols-8 gap-1 anim-modal z-30"
                  style={{
                    backgroundColor: 'var(--tg-modal-bg)',
                    borderColor: 'var(--tg-border)',
                  }}
                >
                  {EMOJI_GRID.map((em) => (
                    <button
                      key={em}
                      type="button"
                      onClick={() => {
                        setText((prev) => prev + em);
                        textareaRef.current?.focus();
                      }}
                      className="w-8 h-8 rounded-lg hover:bg-[var(--tg-bg-hover)] flex items-center justify-center text-lg cursor-pointer"
                    >
                      {em}
                    </button>
                  ))}
                </div>
              )}

              {/* Attachment popover */}
              {showAttachMenu && (
                <div
                  className="absolute bottom-15 left-14 w-48 py-1.5 rounded-2xl shadow-xl border anim-modal z-30"
                  style={{
                    backgroundColor: 'var(--tg-modal-bg)',
                    borderColor: 'var(--tg-border)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => imageInputRef.current?.click()}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-sm font-medium hover:bg-[var(--tg-bg-hover)] cursor-pointer"
                    style={{ color: 'var(--tg-text)' }}
                  >
                    <ImageIcon size={17} style={{ color: '#3390ec' }} />
                    <span>ارسال عکس</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-sm font-medium hover:bg-[var(--tg-bg-hover)] cursor-pointer"
                    style={{ color: 'var(--tg-text)' }}
                  >
                    <FileText size={17} style={{ color: '#2ea043' }} />
                    <span>ارسال فایل / سند</span>
                  </button>
                </div>
              )}

              {/* Input Card */}
              <div
                className="flex-1 rounded-3xl shadow-md border overflow-hidden"
                style={{
                  backgroundColor: 'var(--tg-input-bg)',
                  borderColor: 'var(--tg-border)',
                }}
              >
                {/* Reply bar */}
                {replyTo && (
                  <div
                    className="flex items-center gap-2.5 px-4 py-2 border-b text-xs"
                    style={{ borderColor: 'var(--tg-border)' }}
                  >
                    <Reply size={15} style={{ color: 'var(--tg-accent)' }} className="shrink-0" />
                    <div
                      className="flex-1 min-w-0 border-r-2 pr-2"
                      style={{ borderColor: 'var(--tg-accent)' }}
                    >
                      <div className="font-bold truncate" style={{ color: 'var(--tg-accent)' }}>
                        پاسخ به {replyTo.senderName}
                      </div>
                      <div className="truncate" style={{ color: 'var(--tg-text-secondary)' }}>
                        {replyTo.preview}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      className="cursor-pointer"
                      style={{ color: 'var(--tg-text-muted)' }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                )}

                {/* Pending media attachment bar */}
                {pendingMedia && (
                  <div
                    className="flex items-center gap-3 px-4 py-2 border-b"
                    style={{ borderColor: 'var(--tg-border)' }}
                  >
                    {pendingMedia.kind === 'image' ? (
                      <img
                        src={pendingMedia.dataUrl}
                        alt={pendingMedia.name}
                        className="w-11 h-11 rounded-xl object-cover shrink-0"
                      />
                    ) : (
                      <div
                        className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
                        style={{
                          backgroundColor: 'var(--tg-accent-soft)',
                          color: 'var(--tg-accent)',
                        }}
                      >
                        <FileText size={18} />
                      </div>
                    )}
                    <div className="flex-1 min-w-0">
                      <div className="text-xs font-bold truncate" style={{ color: 'var(--tg-text)' }}>
                        {pendingMedia.name}
                      </div>
                      <div
                        className="text-[11px] tabular-nums"
                        style={{ color: 'var(--tg-text-secondary)' }}
                      >
                        {formatBytesFa(pendingMedia.sizeBytes)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingMedia(null)}
                      className="cursor-pointer"
                      style={{ color: 'var(--tg-text-muted)' }}
                    >
                      <X size={16} />
                    </button>
                  </div>
                )}

                {recording ? (
                  <div className="flex items-center justify-between gap-3 px-4 h-12">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-2.5 h-2.5 rounded-full anim-pulse-dot"
                        style={{ backgroundColor: 'var(--tg-danger)' }}
                      />
                      <span
                        className="text-sm font-bold tabular-nums"
                        style={{ color: 'var(--tg-text)' }}
                      >
                        {formatDurationFa(recordSec)}
                      </span>
                      <div className="flex items-center gap-0.5 h-5 mr-1">
                        {[0.5, 0.9, 0.65, 1, 0.7, 0.45, 0.85, 0.6].map((h, i) => (
                          <span
                            key={i}
                            className="w-[3px] rounded-full"
                            style={{
                              height: `${h * 18}px`,
                              backgroundColor: 'var(--tg-danger)',
                              animation: `recWave 0.7s ease-in-out ${i * 0.08}s infinite`,
                            }}
                          />
                        ))}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => stopVoiceRecording(false)}
                      className="text-xs font-bold px-2.5 py-1 rounded-lg cursor-pointer"
                      style={{ color: 'var(--tg-danger)' }}
                    >
                      لغو
                    </button>
                  </div>
                ) : (
                  <div className="flex items-end gap-1 px-2 py-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setShowEmojiPicker((v) => !v);
                        setShowAttachMenu(false);
                      }}
                      aria-label="ایموجی"
                      className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
                      style={{
                        color: showEmojiPicker ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
                      }}
                    >
                      <Smile size={21} />
                    </button>

                    <textarea
                      ref={textareaRef}
                      rows={1}
                      value={text}
                      onChange={(e) => {
                        setText(e.target.value);
                        e.target.style.height = 'auto';
                        e.target.style.height = `${Math.min(120, e.target.scrollHeight)}px`;
                      }}
                      onKeyDown={handleKeyDown}
                      placeholder={
                        chat.kind === 'channel'
                          ? isOpenPublicChannel
                            ? 'پیام…'
                            : 'انتشار پیام در کانال…'
                          : 'پیام…'
                      }
                      className="flex-1 bg-transparent text-sm leading-6 py-1.5 px-1 outline-none resize-none max-h-[120px] tg-scroll"
                      style={{ color: 'var(--tg-text)' }}
                    />

                    <button
                      type="button"
                      onClick={() => {
                        setShowAttachMenu((v) => !v);
                        setShowEmojiPicker(false);
                      }}
                      aria-label="پیوست عکس یا فایل"
                      className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
                      style={{
                        color: showAttachMenu ? 'var(--tg-accent)' : 'var(--tg-text-secondary)',
                      }}
                    >
                      <Paperclip size={20} />
                    </button>
                  </div>
                )}
              </div>

              {/* Circular Telegram Send / Mic Button */}
              {recording ? (
                <button
                  type="button"
                  onClick={() => stopVoiceRecording(true)}
                  aria-label="ارسال پیام صوتی"
                  className="w-12 h-12 rounded-full text-white flex items-center justify-center shrink-0 shadow-md transition-transform active:scale-95 cursor-pointer"
                  style={{ backgroundColor: 'var(--tg-accent)' }}
                >
                  <SendHorizontal size={20} className="rotate-180" />
                </button>
              ) : text.trim() || pendingMedia ? (
                <button
                  type="button"
                  onClick={handleSubmit}
                  aria-label="ارسال پیام"
                  className="w-12 h-12 rounded-full text-white flex items-center justify-center shrink-0 shadow-md transition-transform active:scale-95 cursor-pointer"
                  style={{ backgroundColor: 'var(--tg-accent)' }}
                >
                  <SendHorizontal size={20} className="rotate-180" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={startVoiceRecording}
                  aria-label="ضبط پیام صوتی"
                  className="w-12 h-12 rounded-full flex items-center justify-center shrink-0 shadow-md border transition-transform active:scale-95 cursor-pointer hover:bg-[var(--tg-bg-hover)]"
                  style={{
                    backgroundColor: 'var(--tg-input-bg)',
                    borderColor: 'var(--tg-border)',
                    color: 'var(--tg-text-secondary)',
                  }}
                >
                  <Mic size={20} />
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </main>
  );
};


function renderTextWithLinks(
  text: string,
  onJoinInvite?: (payload: string) => void
): React.ReactNode {
  const parts = text.split(/(https?:\/\/[^\s]+)/g);
  return parts.map((part, index) => {
    if (!/^https?:\/\//.test(part)) {
      return <React.Fragment key={index}>{part}</React.Fragment>;
    }
    const isInternalInvite =
      typeof window !== 'undefined' &&
      part.startsWith(window.location.origin) &&
      (/#(j=|[ucg]~)/.test(part) || /[?&](j|invite)=/.test(part));
    return (
      <a
        key={index}
        href={part}
        target={isInternalInvite ? undefined : '_blank'}
        rel={isInternalInvite ? undefined : 'noopener noreferrer'}
        onClick={(e) => {
          e.stopPropagation();
          if (isInternalInvite && onJoinInvite) {
            e.preventDefault();
            onJoinInvite(part);
          }
        }}
        className="underline break-all"
        style={{ color: 'var(--tg-accent)' }}
      >
        {part.length > 44 ? `${part.slice(0, 42)}…` : part}
      </a>
    );
  });
}
