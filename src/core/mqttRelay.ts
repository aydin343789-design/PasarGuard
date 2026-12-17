/**
 * Minimal MQTT 3.1.1 over WebSocket client for Gereh's blind relay.
 *
 * Only QoS 0 PUBLISH / SUBSCRIBE are implemented. The broker sees:
 *   - a pseudonymous hashed topic (mailbox tag, group/channel tag)
 *   - opaque GEREH1 ciphertext bytes
 * It never sees identities, phone numbers, accounts or plaintext.
 */

export interface RelayConnectionSnapshot {
  connected: boolean;
  connecting: boolean;
  brokerUrl: string;
  brokersTried: number;
  publishedCount: number;
  receivedCount: number;
  lastError?: string;
  topics: string[];
}

export interface RelayHandlers {
  onStatus: (snapshot: RelayConnectionSnapshot) => void;
  onMessage: (topic: string, payload: string) => void;
}

export const PUBLIC_RELAY_BROKERS = [
  'wss://broker.hivemq.com:8884/mqtt',
  'wss://broker.emqx.io:8084/mqtt',
  'wss://test.mosquitto.org:8081/mqtt',
  'wss://broker.hivemq.com:8000/mqtt',
  'wss://broker.emqx.io:8083/mqtt',
  'wss://test.mosquitto.org:8080/mqtt',
];

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function utf8(str: string): Uint8Array {
  return encoder.encode(str);
}

function encodeRemainingLength(length: number): number[] {
  const bytes: number[] = [];
  let x = length;
  do {
    let encoded = x % 128;
    x = Math.floor(x / 128);
    if (x > 0) encoded = encoded | 0x80;
    bytes.push(encoded);
  } while (x > 0);
  return bytes;
}

function concat(...parts: (Uint8Array | number[])[]): Uint8Array {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const p of parts) {
    out.set(p instanceof Uint8Array ? p : new Uint8Array(p), offset);
    offset += p.length;
  }
  return out;
}

function utf8Field(str: string): Uint8Array {
  const bytes = utf8(str);
  return concat([(bytes.length >> 8) & 0xff, bytes.length & 0xff], bytes);
}

export class PublicMqttRelay {
  private handlers: RelayHandlers;
  private socket: WebSocket | null = null;
  private subscriptions = new Set<string>();
  private packetId = 1;
  private buffer: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  private pingTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private readyTimer: number | null = null;
  private manualClose = false;
  private brokerIndex = 0;
  private subscriptionsReady = false;
  private publishQueue: { topic: string; payload: string; retain?: boolean }[] = [];
  private snapshot: RelayConnectionSnapshot = {
    connected: false,
    connecting: false,
    brokerUrl: PUBLIC_RELAY_BROKERS[0],
    brokersTried: 0,
    publishedCount: 0,
    receivedCount: 0,
    topics: [],
  };

  private brokers: string[];

  constructor(handlers: RelayHandlers, customBrokerUrl?: string) {
    this.handlers = handlers;
    const custom =
      customBrokerUrl && /^wss?:\/\//i.test(customBrokerUrl) ? customBrokerUrl : undefined;
    this.brokers = custom
      ? [custom, ...PUBLIC_RELAY_BROKERS.filter((url) => url !== custom)]
      : [...PUBLIC_RELAY_BROKERS];
    this.snapshot.brokerUrl = this.brokers[0];
  }

  getSnapshot(): RelayConnectionSnapshot {
    return { ...this.snapshot, topics: [...this.subscriptions] };
  }

  private emit(patch: Partial<RelayConnectionSnapshot>) {
    this.snapshot = { ...this.snapshot, ...patch, topics: [...this.subscriptions] };
    this.handlers.onStatus(this.getSnapshot());
  }

  connect() {
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.manualClose = false;
    this.openSocket();
  }

  private openSocket() {
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const url = this.brokers[this.brokerIndex % this.brokers.length];
    this.emit({ connecting: true, connected: false, brokerUrl: url, brokersTried: this.brokerIndex + 1 });

    let socket: WebSocket;
    try {
      socket = new WebSocket(url, 'mqtt');
    } catch {
      this.handleFailure('ساخت اتصال WebSocket ممکن نشد.');
      return;
    }
    socket.binaryType = 'arraybuffer';
    this.socket = socket;
    this.buffer = new Uint8Array(0);

    const connectTimeout = window.setTimeout(() => {
      if (this.socket === socket && (!this.snapshot.connected || socket.readyState !== WebSocket.OPEN)) {
        try {
          socket.close();
        } catch {
          /* noop */
        }
      }
    }, 8000);

    socket.onopen = () => {
      this.sendConnectPacket();
    };

    socket.onmessage = (ev: MessageEvent) => {
      const raw = ev.data instanceof ArrayBuffer ? new Uint8Array(ev.data) : new Uint8Array(0);
      this.consumeBytes(raw, () => {
        window.clearTimeout(connectTimeout);
      });
    };

    socket.onerror = () => {
      this.emit({ lastError: 'خطا در اتصال به رله عمومی.' });
    };

    socket.onclose = () => {
      window.clearTimeout(connectTimeout);
      if (this.pingTimer) {
        window.clearInterval(this.pingTimer);
        this.pingTimer = null;
      }
      if (this.socket === socket) this.socket = null;
      this.emit({ connected: false, connecting: false });
      if (!this.manualClose) {
        this.brokerIndex += 1;
        this.reconnectTimer = window.setTimeout(() => this.openSocket(), 3500);
      }
    };
  }

  private handleFailure(error: string) {
    this.emit({ connected: false, connecting: false, lastError: error });
    this.brokerIndex += 1;
    if (!this.manualClose) {
      this.reconnectTimer = window.setTimeout(() => this.openSocket(), 3500);
    }
  }

  private clientId = `gereh-${Math.random().toString(16).slice(2, 10)}`;

  private sendConnectPacket() {
    const variableHeader = concat(
      utf8Field('MQTT'),
      [4, 0x02], // protocol level 4, clean session
      [0, 60], // keepalive 60s
    );
    const payload = utf8Field(this.clientId);
    const remaining = variableHeader.length + payload.length;
    const packet = concat([0x10], encodeRemainingLength(remaining), variableHeader, payload);
    this.sendRaw(packet);
  }

  private subscribePacket(topic: string): Uint8Array {
    this.packetId = (this.packetId % 65000) + 1;
    const pid = this.packetId;
    const payload = concat([(pid >> 8) & 0xff, pid & 0xff], utf8Field(topic), [0]);
    return concat([0x82], encodeRemainingLength(payload.length), payload);
  }

  private publishPacket(topic: string, payloadStr: string, retain = false): Uint8Array {
    const payload = utf8(payloadStr);
    const body = concat(utf8Field(topic), payload);
    return concat([retain ? 0x31 : 0x30], encodeRemainingLength(body.length), body);
  }

  private sendRaw(bytes: Uint8Array) {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(bytes);
    }
  }

  private consumeBytes(chunk: Uint8Array, onConnack: () => void) {
    this.buffer = concat(this.buffer, chunk);
    while (this.buffer.length >= 2) {
      const buffer = this.buffer;
      let multiplier = 1;
      let remaining = 0;
      let index = 1;
      let encodedByte = 0;
      do {
        if (index >= buffer.length) return; // incomplete
        encodedByte = buffer[index];
        remaining += (encodedByte & 0x7f) * multiplier;
        multiplier *= 128;
        index += 1;
        if (multiplier > 128 * 128 * 128) return;
      } while ((encodedByte & 0x80) !== 0);

      const total = index + remaining;
      if (buffer.length < total) return; // wait for more bytes
      const packet = buffer.slice(0, total);
      this.buffer = buffer.slice(total);
      this.handlePacket(packet, remaining, index, onConnack);
    }
  }

  private handlePacket(packet: Uint8Array, remaining: number, headerLen: number, onConnack: () => void) {
    const type = packet[0] >> 4;
    if (type === 2) {
      // CONNACK
      onConnack();
      this.subscriptionsReady = this.subscriptions.size === 0;
      this.emit({ connected: true, connecting: false, lastError: undefined });
      for (const topic of this.subscriptions) {
        this.sendRaw(this.subscribePacket(topic));
      }
      if (this.readyTimer) window.clearTimeout(this.readyTimer);
      // Fallback: even if a broker does not return SUBACK, allow publishing shortly.
      this.readyTimer = window.setTimeout(() => {
        this.subscriptionsReady = true;
        this.flushPublishQueue();
      }, 1400);
      if (this.pingTimer) window.clearInterval(this.pingTimer);
      this.pingTimer = window.setInterval(() => {
        if (this.socket?.readyState === WebSocket.OPEN) {
          this.sendRaw(new Uint8Array([0xc0, 0x00]));
        }
      }, 25_000);
      return;
    }

    if (type === 3) {
      // PUBLISH, QoS 0 only
      const body = packet.slice(headerLen);
      if (body.length < 2) return;
      const topicLen = (body[0] << 8) | body[1];
      if (body.length < 2 + topicLen) return;
      const topic = decoder.decode(body.slice(2, 2 + topicLen));
      const payload = decoder.decode(body.slice(2 + topicLen));
      this.snapshot.receivedCount += 1;
      this.handlers.onMessage(topic, payload);
      this.emit({ receivedCount: this.snapshot.receivedCount });
      return;
    }

    if (type === 9) {
      // SUBACK: our subscriptions are now active on the broker
      this.subscriptionsReady = true;
      if (this.readyTimer) {
        window.clearTimeout(this.readyTimer);
        this.readyTimer = null;
      }
      this.flushPublishQueue();
      return;
    }

    if (type === 13) {
      // PINGRESP keepalive is handled silently
      return;
    }
    void remaining;
  }

  private flushPublishQueue() {
    if (!this.subscriptionsReady || !this.snapshot.connected) return;
    const queued = this.publishQueue.splice(0);
    for (const item of queued) {
      this.sendRaw(this.publishPacket(item.topic, item.payload, item.retain));
      this.snapshot.publishedCount += 1;
    }
    if (queued.length > 0) {
      this.emit({ publishedCount: this.snapshot.publishedCount });
    }
  }

  setSubscriptions(topics: string[]) {
    const next = new Set(topics.filter(Boolean));
    const removed = [...this.subscriptions].filter((t) => !next.has(t));
    for (const topic of removed) {
      this.subscriptions.delete(topic);
    }
    for (const topic of next) {
      if (this.subscriptions.has(topic)) continue;
      this.subscriptions.add(topic);
      if (this.snapshot.connected) {
        this.sendRaw(this.subscribePacket(topic));
      }
    }
    this.emit({});
  }

  addSubscription(topic: string) {
    if (!topic) return;
    const isNew = !this.subscriptions.has(topic);
    this.subscriptions.add(topic);
    if (this.snapshot.connected) {
      // Always re-send SUBSCRIBE on demand so retained messages are pushed immediately
      this.sendRaw(this.subscribePacket(topic));
    }
    if (isNew) this.emit({});
  }

  removeSubscription(topic: string) {
    if (this.subscriptions.delete(topic)) {
      this.emit({});
    }
  }

  publish(topic: string, payload: string, retain = false): boolean {
    if (!this.snapshot.connected || !this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return false;
    }
    if (!this.subscriptionsReady) {
      this.publishQueue.push({ topic, payload, retain });
      if (this.publishQueue.length > 60) this.publishQueue.shift();
      return true;
    }
    this.sendRaw(this.publishPacket(topic, payload, retain));
    this.snapshot.publishedCount += 1;
    this.emit({ publishedCount: this.snapshot.publishedCount });
    return true;
  }

  close() {
    this.manualClose = true;
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.reconnectTimer) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    try {
      this.socket?.close();
    } catch {
      /* noop */
    }
    this.socket = null;
    this.emit({ connected: false, connecting: false });
  }

  retry() {
    this.close();
    this.manualClose = false;
    this.brokerIndex = 0;
    this.openSocket();
  }
}
