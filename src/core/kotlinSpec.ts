export interface ArchitectureStageItem {
  stage: string;
  title: string;
  webImpl: string;
  androidEquivalent: string;
  status: 'active';
}

export const ARCHITECTURE_STAGES: ArchitectureStageItem[] = [
  {
    stage: 'مرحله ۱',
    title: 'هویت محلی و فرستنده مخفی (Sealed Sender)',
    webImpl: 'Ed25519 + X25519 + ChaCha20-Poly1305 (@noble) + Replay/Unknown/Tamper guard',
    androidEquivalent: 'LazySodium / BouncyCastle + Tink ChaCha20-Poly1305 در هسته mlm-chat',
    status: 'active',
  },
  {
    stage: 'مرحله ۲',
    title: 'چت خصوصی Double Ratchet + انتقال نزدیک',
    webImpl: 'HKDF-SHA256 Symmetric & DH Ratchet + BroadcastChannel (بین تب‌ها)',
    androidEquivalent: 'Noise / Olm Double Ratchet + Nearby Connections (Bluetooth LE / Wi-Fi Direct)',
    status: 'active',
  },
  {
    stage: 'مرحله ۳',
    title: 'گروه‌ها با Sender Keys و چرخش کلید',
    webImpl: 'SenderKeyState با نسخه/تکرار، لینک دعوت gereh://group و Re-keying',
    androidEquivalent: 'Megolm / Signal Sender Keys + توزیع مجدد کلید پس از تغییر اعضا',
    status: 'active',
  },
  {
    stage: 'مرحله ۴',
    title: 'کانال‌های امضاشده ناشر',
    webImpl: 'امضای Ed25519 روی بسته کاننیکال و تأیید خودکار مشترک',
    androidEquivalent: 'Broadcast امضاشده Ed25519 + تخمین همتابه‌همتا تعداد مشترکان',
    status: 'active',
  },
  {
    stage: 'مرحله ۵',
    title: 'رسانه تکه‌بندی‌شده (عکس، فایل، ویس)',
    webImpl: 'تقسیم به تکه‌های ۴۸ کیلوبایتی + بررسی هش SHA-256 + ضبط صوت MediaRecorder',
    androidEquivalent: 'Chunked Blob Store (48 KiB) + Opus Voice + رمزنگاری هر قطعه',
    status: 'active',
  },
  {
    stage: 'مرحله ۶',
    title: 'رله‌های کور برای تحویل آفلاین',
    webImpl: 'صندوق کور بدون متادیتا (mailboxTag = SHA-256) + WebSocket / Apps Script',
    androidEquivalent: 'Blind Relay Mailbox (Google Apps Script / Nostr-like WS / رله داوطلب)',
    status: 'active',
  },
];

export const KOTLIN_CORE_SNIPPET = `// ساختار ماژولار پیشنهادی Kotlin هم‌سبک mlmvpn_android
interface GerehTransport {
    val name: String
    suspend fun send(mailboxTag: ByteArray, sealedPacket: ByteArray): Result<Unit>
    fun incoming(tags: Set<String>): Flow<ByteArray>
}

// هویت و انبار فقط روی دستگاه (Android Keystore + SQLCipher، بدون بک‌آپ ابری)
// android:allowBackup="false" و android:fullBackupContent="false"
data class LocalIdentity(
    val ed25519Public: ByteArray,   // 32B امضا
    val x25519Public: ByteArray,    // 32B تبادل کلید و Sealed Sender
    val handle: String              // e.g. ehsan·4821
)

sealed interface UnsealOutcome {
    data class Accepted(val senderId: String, val plaintext: ByteArray) : UnsealOutcome
    data object RejectedTampered : UnsealOutcome
    data object RejectedUnknownSender : UnsealOutcome
    data object RejectedReplay : UnsealOutcome
}`;

export const GOOGLE_RELAY_APPS_SCRIPT = `// رله کور شخصی روی Google Apps Script (گوگل فقط بایت رمزشده می‌بیند)
function doPost(e) {
  const body = JSON.parse(e.postData.contents || '{}');
  const cache = CacheService.getScriptCache();
  if (body.action === 'put' && body.mailboxTag && body.wire) {
    const key = 'mb_' + String(body.mailboxTag).slice(0, 32);
    const list = JSON.parse(cache.get(key) || '[]');
    list.push({ id: body.id, wire: body.wire, ts: Date.now() });
    cache.put(key, JSON.stringify(list.slice(-40)), 21600); // 6h TTL
    return ContentService.createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: false }))
    .setMimeType(ContentService.MimeType.JSON);
}`;
