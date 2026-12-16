import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { FrameAssembler, splitFrame } from './frameChunks';

interface NearbyPlugin {
  start(): Promise<{ ok: boolean; reason?: string }>;
  stop(): Promise<void>;
  send(o: { data: string }): Promise<void>;
  addListener(event: 'frame', cb: (e: { data: string }) => void): Promise<PluginListenerHandle>;
  addListener(event: 'peers', cb: (e: { count: number }) => void): Promise<PluginListenerHandle>;
}

const Plugin = registerPlugin<NearbyPlugin>('Nearby');

interface Handlers {
  onFrame: (frame: string) => void;
  onPeers: (count: number) => void;
}

/**
 * پل به افزونه‌ی بومی Nearby (بلوتوث / Wi‑Fi Direct / هات‌اسپات بدون اینترنت).
 * یک نمونه‌ی مشترک برای کل برنامه؛ هر Bus فقط handler خودش را متصل می‌کند.
 */
class NativeNearby {
  private owner: object | null = null;
  private handlers: Handlers | null = null;
  private asm = new FrameAssembler();
  private started = false;
  private starting: Promise<{ ok: boolean; reason?: string }> | null = null;
  private handles: PluginListenerHandle[] = [];
  peers = 0;

  supported(): boolean {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('Nearby');
  }

  attach(owner: object, h: Handlers) {
    this.owner = owner;
    this.handlers = h;
  }

  detach(owner: object) {
    if (this.owner === owner) {
      this.owner = null;
      this.handlers = null;
    }
  }

  start(): Promise<{ ok: boolean; reason?: string }> {
    if (!this.supported()) return Promise.resolve({ ok: false, reason: 'unsupported' });
    if (this.started) return Promise.resolve({ ok: true });
    if (this.starting) return this.starting;
    this.starting = (async () => {
      try {
        this.handles.push(
          await Plugin.addListener('frame', (e) => {
            const f = this.asm.push(e.data);
            if (f) this.handlers?.onFrame(f);
          })
        );
        this.handles.push(
          await Plugin.addListener('peers', (e) => {
            this.peers = e.count;
            this.handlers?.onPeers(e.count);
          })
        );
        const r = await Plugin.start();
        this.started = r.ok;
        if (!r.ok) await this.cleanup();
        return r;
      } catch (e) {
        await this.cleanup();
        return { ok: false, reason: String((e as Error)?.message || e) };
      } finally {
        this.starting = null;
      }
    })();
    return this.starting;
  }

  private async cleanup() {
    for (const h of this.handles) {
      try { await h.remove(); } catch { /* ignore */ }
    }
    this.handles = [];
    this.peers = 0;
  }

  async stop() {
    if (!this.started) return;
    this.started = false;
    try { await Plugin.stop(); } catch { /* ignore */ }
    await this.cleanup();
  }

  send(frame: string) {
    if (!this.started || this.peers === 0) return;
    const id = Math.random().toString(36).slice(2, 12);
    for (const piece of splitFrame(frame, id)) Plugin.send({ data: piece }).catch(() => {});
  }
}

export const nearbyNative = new NativeNearby();
