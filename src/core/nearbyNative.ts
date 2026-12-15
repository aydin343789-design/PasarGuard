import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';

type NearbyPlugin = {
  start(): Promise<void>;
  stop(): Promise<void>;
  send(options: { payload: string }): Promise<void>;
  addListener(
    eventName: 'payloadReceived' | 'peerFound' | 'connectionState',
    listener: (event: { payload?: string; endpointId?: string; endpointName?: string; state?: string }) => void
  ): Promise<PluginListenerHandle>;
};

const NativeNearby = registerPlugin<NearbyPlugin>('GerehNearby');
const CHUNK_BYTES = 18_000;
const MAX_FRAME_BYTES = 900_000;

type ChunkFrame = { __gerehChunk: 1; id: string; index: number; total: number; data: string };

export class NativeNearbyBridge {
  private handles: PluginListenerHandle[] = [];
  private started = false;
  private permissionAttemptFailed = false;
  private chunks = new Map<string, { total: number; parts: Map<number, string>; timer: number }>();

  async start(onFrame: (frame: unknown) => void): Promise<void> {
    if (!Capacitor.isNativePlatform() || this.started || this.permissionAttemptFailed) return;
    this.started = true;
    const payloadHandle = await NativeNearby.addListener('payloadReceived', (event) => {
      if (!event.payload) return;
      try {
        const parsed = JSON.parse(event.payload) as ChunkFrame | unknown;
        if (parsed && typeof parsed === 'object' && '__gerehChunk' in parsed) {
          this.acceptChunk(parsed as ChunkFrame, onFrame);
        } else {
          onFrame(parsed);
        }
      } catch { /* ignore malformed frame */ }
    });
    this.handles.push(payloadHandle);
    try {
      await NativeNearby.start();
    } catch (error) {
      this.started = false;
      this.permissionAttemptFailed = true;
      await payloadHandle.remove();
      this.handles = this.handles.filter((item) => item !== payloadHandle);
      throw error;
    }
  }

  private acceptChunk(chunk: ChunkFrame, onFrame: (frame: unknown) => void) {
    if (!chunk.id || chunk.total < 1 || chunk.total > 60 || chunk.index < 0 || chunk.index >= chunk.total) return;
    let entry = this.chunks.get(chunk.id);
    if (!entry) {
      const timer = window.setTimeout(() => this.chunks.delete(chunk.id), 30_000);
      entry = { total: chunk.total, parts: new Map(), timer };
      this.chunks.set(chunk.id, entry);
    }
    if (entry.total !== chunk.total) return;
    entry.parts.set(chunk.index, chunk.data);
    if (entry.parts.size !== entry.total) return;
    window.clearTimeout(entry.timer);
    this.chunks.delete(chunk.id);
    try {
      const binary = atob(Array.from({ length: entry.total }, (_, i) => entry!.parts.get(i) || '').join(''));
      const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
      onFrame(JSON.parse(new TextDecoder().decode(bytes)));
    } catch { /* ignore incomplete/corrupt chunk sets */ }
  }

  async send(frame: unknown): Promise<void> {
    if (!Capacitor.isNativePlatform() || !this.started) return;
    try {
      const bytes = new TextEncoder().encode(JSON.stringify(frame));
      if (bytes.length > MAX_FRAME_BYTES) return;
      const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 9)}`;
      const total = Math.ceil(bytes.length / CHUNK_BYTES);
      for (let index = 0; index < total; index += 1) {
        const slice = bytes.slice(index * CHUNK_BYTES, (index + 1) * CHUNK_BYTES);
        let binary = '';
        for (let offset = 0; offset < slice.length; offset += 1) binary += String.fromCharCode(slice[offset]);
        const packet: ChunkFrame = { __gerehChunk: 1, id, index, total, data: btoa(binary) };
        await NativeNearby.send({ payload: JSON.stringify(packet) });
      }
    } catch { /* no nearby peer; internet relay remains available */ }
  }

  async close(): Promise<void> {
    if (!this.started) return;
    this.started = false;
    try { await NativeNearby.stop(); } catch { /* best effort */ }
    await Promise.all(this.handles.map((handle) => handle.remove()));
    this.handles = [];
    for (const entry of this.chunks.values()) window.clearTimeout(entry.timer);
    this.chunks.clear();
  }
}
