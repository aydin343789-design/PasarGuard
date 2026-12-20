import type { MediaAttachment } from './types';

export const TELEGRAM_API_BASE = 'https://api.telegram.org';

export interface TelegramConfig {
  botToken: string;
  chatId: string;
  apiBase?: string;
}

interface TelegramResponse<T> {
  ok: boolean;
  result?: T;
  description?: string;
}

export interface TelegramChat {
  id: number;
  title?: string;
  username?: string;
  type?: string;
  description?: string;
  photo?: { small_file_id?: string; big_file_id?: string };
}

export interface TelegramMessage {
  message_id: number;
  date: number;
  chat: TelegramChat;
  text?: string;
  caption?: string;
  photo?: Array<{ file_id: string; width: number; height: number; file_size?: number }>;
  video?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number; width?: number; height?: number; duration?: number };
  document?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number };
  audio?: { file_id: string; file_name?: string; mime_type?: string; file_size?: number; duration?: number };
  voice?: { file_id: string; mime_type?: string; file_size?: number; duration?: number };
}

export interface TelegramUpdate {
  update_id: number;
  channel_post?: TelegramMessage;
  message?: TelegramMessage;
}

const apiUrl = (config: TelegramConfig, method: string) =>
  `${(config.apiBase || TELEGRAM_API_BASE).replace(/\/+$/, '')}/bot${encodeURIComponent(config.botToken)}/${method}`;

async function call<T>(config: TelegramConfig, method: string, body?: Record<string, unknown>): Promise<T> {
  const response = await fetch(apiUrl(config, method), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
  const data = (await response.json().catch(() => ({}))) as TelegramResponse<T>;
  if (!response.ok || !data.ok) throw new Error(data.description || `Telegram API ${response.status}`);
  return data.result as T;
}

export async function testTelegramBot(config: TelegramConfig): Promise<{ username: string; chat: TelegramChat }> {
  const me = await call<{ username?: string; first_name?: string }>(config, 'getMe');
  const chat = await call<TelegramChat>(config, 'getChat', { chat_id: config.chatId });
  return { username: me.username || me.first_name || 'bot', chat };
}

export async function getTelegramUpdates(config: TelegramConfig, offset?: number): Promise<TelegramUpdate[]> {
  return call<TelegramUpdate[]>(config, 'getUpdates', {
    offset: offset || undefined,
    timeout: 0,
    allowed_updates: ['channel_post', 'message'],
  });
}

async function dataUrlFromTelegramFile(config: TelegramConfig, fileId: string): Promise<{ dataUrl: string; sizeBytes: number }> {
  const file = await call<{ file_path?: string; file_size?: number }>(config, 'getFile', { file_id: fileId });
  if (!file.file_path) throw new Error('Telegram file path is unavailable');
  const url = `${(config.apiBase || TELEGRAM_API_BASE).replace(/\/bot.*$/, '')}/file/bot${encodeURIComponent(config.botToken)}/${file.file_path}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Telegram media download failed (${response.status})`);
  const blob = await response.blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Media conversion failed'));
    reader.readAsDataURL(blob);
  });
  return { dataUrl, sizeBytes: blob.size || file.file_size || 0 };
}

export async function telegramMessageToMedia(config: TelegramConfig, message: TelegramMessage): Promise<MediaAttachment | undefined> {
  if (message.photo?.length) {
    const photo = message.photo[message.photo.length - 1];
    const downloaded = await dataUrlFromTelegramFile(config, photo.file_id);
    return {
      kind: 'image', name: `telegram-photo-${message.message_id}.jpg`, mimeType: 'image/jpeg',
      sizeBytes: downloaded.sizeBytes, chunkCount: 1, chunkSize: downloaded.sizeBytes, sha256Hex: '',
      dataUrl: downloaded.dataUrl, width: photo.width, height: photo.height,
    };
  }
  if (message.video) {
    const downloaded = await dataUrlFromTelegramFile(config, message.video.file_id);
    return {
      kind: 'video', name: message.video.file_name || `telegram-video-${message.message_id}.mp4`,
      mimeType: message.video.mime_type || 'video/mp4', sizeBytes: downloaded.sizeBytes, chunkCount: 1,
      chunkSize: downloaded.sizeBytes, sha256Hex: '', dataUrl: downloaded.dataUrl,
      width: message.video.width, height: message.video.height, durationSec: message.video.duration,
    };
  }
  const document = message.document || message.audio || message.voice;
  if (document) {
    const downloaded = await dataUrlFromTelegramFile(config, document.file_id);
    return {
      kind: message.voice ? 'voice' : 'file',
      name: ('file_name' in document && document.file_name) || `telegram-file-${message.message_id}`,
      mimeType: document.mime_type || (message.voice ? 'audio/ogg' : 'application/octet-stream'),
      sizeBytes: downloaded.sizeBytes, chunkCount: 1, chunkSize: downloaded.sizeBytes, sha256Hex: '',
      dataUrl: downloaded.dataUrl, durationSec: 'duration' in document ? document.duration : undefined,
    };
  }
  return undefined;
}

export async function sendTelegramMessage(config: TelegramConfig, text: string, media?: MediaAttachment): Promise<TelegramMessage> {
  if (!media) return call<TelegramMessage>(config, 'sendMessage', { chat_id: config.chatId, text: text || ' ' });
  const blob = await (await fetch(media.dataUrl)).blob();
  const form = new FormData();
  form.append('chat_id', config.chatId);
  if (text) form.append('caption', text);
  const field = media.kind === 'image' ? 'photo' : media.kind === 'video' ? 'video' : media.kind === 'voice' ? 'voice' : 'document';
  form.append(field, blob, media.name);
  const response = await fetch(apiUrl(config, media.kind === 'image' ? 'sendPhoto' : media.kind === 'video' ? 'sendVideo' : media.kind === 'voice' ? 'sendVoice' : 'sendDocument'), { method: 'POST', body: form });
  const data = (await response.json().catch(() => ({}))) as TelegramResponse<TelegramMessage>;
  if (!response.ok || !data.ok) throw new Error(data.description || `Telegram API ${response.status}`);
  return data.result as TelegramMessage;
}

export function telegramErrorMessage(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/chat not found/i.test(message)) return 'Chat ID پیدا نشد؛ ربات را به کانال اضافه و Chat ID را دقیق وارد کنید.';
  if (/unauthorized|invalid token/i.test(message)) return 'توکن ربات نامعتبر است.';
  if (/forbidden|not enough rights/i.test(message)) return 'ربات دسترسی کافی ندارد؛ آن را در کانال مدیر کنید.';
  return message || 'خطا در ارتباط با Telegram';
}
