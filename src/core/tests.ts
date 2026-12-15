import {
  createChannelKeyPair,
  createSenderKey,
  decodeWirePacket,
  encodeWirePacket,
  generateIdentity,
  initDoubleRatchet,
  ratchetDecrypt,
  sealDirectMessage,
  sealGroupMessage,
  signChannelPost,
  unsealDirectMessage,
  unsealGroupMessage,
  verifyChannelPost,
} from './crypto';
import { base64UrlToBytes, bytesToBase64Url, bytesToHex, utf8ToBytes } from './encoding';
import type { Contact, SecurityTestResult } from './types';

function makeContactPair() {
  const alice = generateIdentity('آلیس');
  const bob = generateIdentity('باب');
  const aliceRatchet = initDoubleRatchet(alice, bob.ed25519Public, bob.x25519Public);
  const bobRatchet = initDoubleRatchet(bob, alice.ed25519Public, alice.x25519Public);
  const aliceAsContactForBob: Contact = {
    id: alice.id,
    displayName: alice.displayName,
    handle: alice.handle,
    avatarColor: alice.avatarColor,
    ed25519Public: alice.ed25519Public,
    x25519Public: alice.x25519Public,
    mailboxTag: alice.mailboxTag,
    verified: true,
    addedAt: Date.now(),
    ratchet: bobRatchet,
  };
  return { alice, bob, aliceRatchet, aliceAsContactForBob };
}

export function runAllSecurityTests(): SecurityTestResult[] {
  const results: SecurityTestResult[] = [];

  // Test 1: Tamper Rejection (Core Protection #1)
  {
    const t0 = performance.now();
    const { alice, bob, aliceRatchet, aliceAsContactForBob } = makeContactPair();
    const sealed = sealDirectMessage({
      sender: alice,
      recipientX25519Pub: bob.x25519Public,
      ratchet: aliceRatchet,
      msgId: 't-tamper-1',
      timestamp: Date.now(),
      text: 'قرار ساعت ۱۸ میدان انقلاب',
      transport: 'relay',
    });

    const env = decodeWirePacket(sealed.wirePacket)!;
    const ctBytes = base64UrlToBytes(env.ct);
    const beforeByte = ctBytes[Math.floor(ctBytes.length / 2)];
    ctBytes[Math.floor(ctBytes.length / 2)] = beforeByte ^ 0x01; // flip exactly 1 bit
    const afterByte = ctBytes[Math.floor(ctBytes.length / 2)];
    const tamperedWire = encodeWirePacket({ ...env, ct: bytesToBase64Url(ctBytes) });

    const outcome = unsealDirectMessage({
      recipient: bob,
      wireOrEnvelope: tamperedWire,
      contacts: [aliceAsContactForBob],
      seenEnvelopeIds: new Set(),
      transport: 'relay',
    });

    const passed = !outcome.ok && outcome.code === 'TAMPERED_ENVELOPE';
    results.push({
      id: 'tamper-rejection',
      stage: 'مرحله ۱ · هسته',
      title: 'دفع پیام دست‌کاری‌شده (ChaCha20-Poly1305 AEAD)',
      description: 'برعکس کردن دقیقاً ۱ بیت در میانه‌ی متن رمزشده‌ی بسته فرستنده مخفی و بررسی رد خودکار توسط گیرنده.',
      passed,
      durationMs: Math.max(0.2, Number((performance.now() - t0).toFixed(2))),
      details: [
        `طول بسته رمزشده: ${ctBytes.length} بایت`,
        `بیت دست‌کاری‌شده: 0x${beforeByte.toString(16).padStart(2, '0')} ← 0x${afterByte.toString(16).padStart(2, '0')}`,
        `نتیجه موتور: ${outcome.ok ? 'خطا! پیام پذیرفته شد' : `${outcome.code} — دور ریخته شد`}`,
      ],
    });
  }

  // Test 2: Unknown Sender Rejection (Core Protection #2)
  {
    const t0 = performance.now();
    const { bob, aliceAsContactForBob } = makeContactPair();
    const mallory = generateIdentity('ناشناس');
    const malloryRatchet = initDoubleRatchet(mallory, bob.ed25519Public, bob.x25519Public);

    const sealed = sealDirectMessage({
      sender: mallory,
      recipientX25519Pub: bob.x25519Public,
      ratchet: malloryRatchet,
      msgId: 't-unknown-1',
      timestamp: Date.now(),
      text: 'سلام از یک فرستنده ناشناس',
      transport: 'nearby',
    });

    const env = decodeWirePacket(sealed.wirePacket)!;
    const leaksSender = JSON.stringify(env).includes(mallory.ed25519Public) || JSON.stringify(env).includes(mallory.id);

    const outcome = unsealDirectMessage({
      recipient: bob,
      wireOrEnvelope: sealed.wirePacket,
      contacts: [aliceAsContactForBob], // Mallory is NOT in Bob's contacts
      seenEnvelopeIds: new Set(),
      transport: 'nearby',
    });

    const passed = !leaksSender && !outcome.ok && outcome.code === 'UNKNOWN_SENDER';
    results.push({
      id: 'unknown-sender',
      stage: 'مرحله ۱ · هسته',
      title: 'دفع فرستنده ناشناس و پنهان‌سازی هویت (Sealed Sender)',
      description: 'تضمین اینکه روی بسته بیرونی هیچ نشانی از فرستنده نیست و پس از باز شدن نیز پیام غیرمخاطبان دور ریخته می‌شود.',
      passed,
      durationMs: Math.max(0.2, Number((performance.now() - t0).toFixed(2))),
      details: [
        `نشت هویت روی لایه رله/شبکه: ${leaksSender ? 'ناموفق' : 'صفر (کاملاً مخفی)'}`,
        `کلید موقت یک‌بارمصرف: ${env.ep?.slice(0, 18)}…`,
        `نتیجه موتور: ${outcome.ok ? 'خطا! پیام پذیرفته شد' : `${outcome.code} — دور ریخته شد`}`,
      ],
    });
  }

  // Test 3: Replay Attack Protection (Core Protection #3)
  {
    const t0 = performance.now();
    const { alice, bob, aliceRatchet, aliceAsContactForBob } = makeContactPair();
    const seen = new Set<string>();

    const sealed = sealDirectMessage({
      sender: alice,
      recipientX25519Pub: bob.x25519Public,
      ratchet: aliceRatchet,
      msgId: 't-replay-1',
      timestamp: Date.now(),
      text: 'تأیید انتقال کلید جلسه',
      transport: 'relay',
    });

    const first = unsealDirectMessage({
      recipient: bob,
      wireOrEnvelope: sealed.wirePacket,
      contacts: [aliceAsContactForBob],
      seenEnvelopeIds: seen,
      transport: 'relay',
    });
    if (first.ok) {
      seen.add(first.data.envelopeId);
    }

    const second = unsealDirectMessage({
      recipient: bob,
      wireOrEnvelope: sealed.wirePacket,
      contacts: first.ok
        ? [{ ...aliceAsContactForBob, ratchet: first.data.nextRatchet }]
        : [aliceAsContactForBob],
      seenEnvelopeIds: seen,
      transport: 'relay',
    });

    const passed = first.ok && !second.ok && second.code === 'REPLAY_ATTACK';
    results.push({
      id: 'replay-protection',
      stage: 'مرحله ۱ · هسته',
      title: 'دفع حمله تکرار (Replay Guard)',
      description: 'تحویل موفق بسته معتبر در بار اول و رد فوری هنگام تزریق مجدد دقیقاً همان بایت‌ها.',
      passed,
      durationMs: Math.max(0.2, Number((performance.now() - t0).toFixed(2))),
      details: [
        `شناسه یکتای بسته: ${sealed.envelope.id}`,
        `تلاش اول: ${first.ok ? `موفق («${first.data.text}»)` : first.code}`,
        `تلاش دوم (تکراری): ${second.ok ? 'خطا! دوباره پذیرفته شد' : `${second.code} — دور ریخته شد`}`,
      ],
    });
  }

  // Test 4: Double Ratchet Forward Secrecy
  {
    const t0 = performance.now();
    const { alice, bob, aliceRatchet, aliceAsContactForBob } = makeContactPair();
    const m1 = sealDirectMessage({
      sender: alice,
      recipientX25519Pub: bob.x25519Public,
      ratchet: aliceRatchet,
      msgId: 't-dr-1',
      timestamp: Date.now(),
      text: 'سلام همیشگی',
      transport: 'nearby',
    });
    const m2 = sealDirectMessage({
      sender: alice,
      recipientX25519Pub: bob.x25519Public,
      ratchet: m1.nextRatchet,
      msgId: 't-dr-2',
      timestamp: Date.now() + 1000,
      text: 'سلام همیشگی', // identical plaintext
      transport: 'nearby',
      rotateDhBeforeSend: true,
    });

    const seen = new Set<string>();
    const r1 = unsealDirectMessage({
      recipient: bob,
      wireOrEnvelope: m1.wirePacket,
      contacts: [aliceAsContactForBob],
      seenEnvelopeIds: seen,
      transport: 'nearby',
    });
    let oldKeyBlocked = false;
    if (r1.ok) {
      seen.add(r1.data.envelopeId);
      const r2 = unsealDirectMessage({
        recipient: bob,
        wireOrEnvelope: m2.wirePacket,
        contacts: [{ ...aliceAsContactForBob, ratchet: r1.data.nextRatchet }],
        seenEnvelopeIds: seen,
        transport: 'nearby',
      });
      if (r2.ok) {
        // Attempt to decrypt message #1 again using advanced DH ratchet state
        try {
          ratchetDecrypt(
            r2.data.nextRatchet,
            { dh: aliceRatchet.dhSendPub, n: 0, pn: 0 },
            m1.envelope.n,
            m1.envelope.ct,
            utf8ToBytes('dm-in')
          );
          oldKeyBlocked = false;
        } catch {
          oldKeyBlocked = true;
        }
      }
    }

    const keysDiffer = m1.messageKeyHexPreview !== m2.messageKeyHexPreview;
    const cipherDiffers = m1.envelope.ct !== m2.envelope.ct;
    const passed = keysDiffer && cipherDiffers && oldKeyBlocked;

    results.push({
      id: 'double-ratchet',
      stage: 'مرحله ۲ · Ratchet',
      title: 'امنیت پیش‌رو و چرخش کلید Double Ratchet',
      description: 'ارسال دو پیام با متن دقیقاً یکسان، تأیید یک‌بارمصرف بودن کلید پیام، DH step و غیرقابل‌بازگشایی بودن پیام قبلی با وضعیت جدید.',
      passed,
      durationMs: Math.max(0.2, Number((performance.now() - t0).toFixed(2))),
      details: [
        `کلید پیام ۱: ${m1.messageKeyHexPreview}… (DH ${m1.proof.dhPubShort})`,
        `کلید پیام ۲: ${m2.messageKeyHexPreview}… (DH ${m2.proof.dhPubShort})`,
        `بازگشایی پیام قدیمی با کلید جدید: ${oldKeyBlocked ? 'مسدود (Forward Secrecy برقرار)' : 'ناموفق'}`,
      ],
    });
  }

  // Test 5: Group Sender Keys & Re-keying after member removal
  {
    const t0 = performance.now();
    const admin = generateIdentity('مدیر گروه');
    const groupId = 'grp-test-1';
    const keyV1 = createSenderKey(admin.displayName, 1);

    const beforeRotate = sealGroupMessage({
      groupId,
      senderKey: keyV1,
      sender: admin,
      msgId: 'g-1',
      timestamp: Date.now(),
      text: 'پیام قبل از چرخش کلید',
      transport: 'mesh',
    });
    const memberReadsV1 = unsealGroupMessage({
      groupId,
      senderKey: keyV1,
      wireOrEnvelope: beforeRotate.wirePacket,
      seenEnvelopeIds: new Set(),
      transport: 'mesh',
    });

    const keyV2 = createSenderKey(admin.displayName, 2); // rotated after removing ex-member
    const afterRotate = sealGroupMessage({
      groupId,
      senderKey: keyV2,
      sender: admin,
      msgId: 'g-2',
      timestamp: Date.now() + 500,
      text: 'پیام محرمانه بعد از حذف عضو',
      transport: 'mesh',
    });
    const exMemberReadsV2 = unsealGroupMessage({
      groupId,
      senderKey: keyV1,
      wireOrEnvelope: afterRotate.wirePacket,
      seenEnvelopeIds: new Set(),
      transport: 'mesh',
    });
    const activeMemberReadsV2 = unsealGroupMessage({
      groupId,
      senderKey: keyV2,
      wireOrEnvelope: afterRotate.wirePacket,
      seenEnvelopeIds: new Set(),
      transport: 'mesh',
    });

    const passed = memberReadsV1.ok && activeMemberReadsV2.ok && !exMemberReadsV2.ok;
    results.push({
      id: 'sender-keys',
      stage: 'مرحله ۳ · گروه',
      title: 'کلید گروهی (Sender Keys) و قطع دسترسی عضو حذف‌شده',
      description: 'پس از چرخش Sender Key از نسخه ۱ به ۲، عضو فعلی پیام را می‌خواند اما کلید قدیمی فوراً رد می‌شود.',
      passed,
      durationMs: Math.max(0.2, Number((performance.now() - t0).toFixed(2))),
      details: [
        `نسخه ۱ (${keyV1.keyId}): ${memberReadsV1.ok ? 'بازگشایی موفق' : 'خطا'}`,
        `نسخه ۲ (${keyV2.keyId}) برای عضو جدید: ${activeMemberReadsV2.ok ? 'بازگشایی موفق' : 'خطا'}`,
        `کلید قدیمی روی پیام جدید: ${exMemberReadsV2.ok ? 'خطا!' : `${exMemberReadsV2.code} — مسدود شد`}`,
      ],
    });
  }

  // Test 6: Channel Ed25519 Publisher Signature Verification
  {
    const t0 = performance.now();
    const channel = createChannelKeyPair();
    const signed = signChannelPost({
      channelId: channel.channelId,
      channelPubKey: channel.publicKey,
      channelPrivKey: channel.privateKey,
      msgId: 'ch-1',
      timestamp: Date.now(),
      text: 'نسخه جدید گره بدون سرور منتشر شد.',
      transport: 'relay',
    });

    const verifiedValid = verifyChannelPost({
      expectedPubKey: channel.publicKey,
      wireOrEnvelope: signed.wirePacket,
      seenEnvelopeIds: new Set(),
      transport: 'relay',
    });

    // Forge altered payload using same signature
    const env = decodeWirePacket(signed.wirePacket)!;
    const forgedBody = bytesToBase64Url(
      utf8ToBytes(
        JSON.stringify({
          channelId: channel.channelId,
          msgId: 'ch-1',
          ts: Date.now(),
          text: 'پیام جعلی تزریق‌شده توسط رله خرابکار!',
        })
      )
    );
    const verifiedForged = verifyChannelPost({
      expectedPubKey: channel.publicKey,
      wireOrEnvelope: encodeWirePacket({ ...env, ct: forgedBody }),
      seenEnvelopeIds: new Set(),
      transport: 'relay',
    });

    const passed = verifiedValid.ok && !verifiedForged.ok;
    results.push({
      id: 'channel-signature',
      stage: 'مرحله ۴ · کانال',
      title: 'امضای دیجیتال ناشر کانال (Ed25519)',
      description: 'تأیید صحت پست امضاشده‌ی ناشر توسط مشترک و رد فوری پستی که رله متن آن را تغییر داده است.',
      passed,
      durationMs: Math.max(0.2, Number((performance.now() - t0).toFixed(2))),
      details: [
        `کلید عمومی کانال: ${bytesToHex(base64UrlToBytes(channel.publicKey), 10)}…`,
        `پست امضاشده اصلی: ${verifiedValid.ok ? 'امضا تأیید شد' : 'خطا'}`,
        `پست دست‌کاری‌شده رله: ${verifiedForged.ok ? 'خطا! پذیرفته شد' : `${verifiedForged.code} — رد شد`}`,
      ],
    });
  }

  return results;
}
