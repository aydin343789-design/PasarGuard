import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { formatDurationFa } from '../core/encoding';
import type { MediaAttachment } from '../core/types';

interface VoicePlayerProps {
  media: MediaAttachment;
  outgoing: boolean;
}

const DEFAULT_BARS = [
  0.32, 0.55, 0.78, 0.45, 0.92, 0.68, 0.35, 0.62, 0.88, 0.74, 0.48, 0.82, 0.96, 0.64,
  0.4, 0.7, 0.85, 0.52, 0.66, 0.9, 0.58, 0.42, 0.76, 0.6, 0.38, 0.54, 0.44, 0.3,
];

export const VoicePlayer: React.FC<VoicePlayerProps> = ({ media, outgoing }) => {
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const synthTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const duration = Math.max(1, media.durationSec || 3);
  const bars = media.waveform && media.waveform.length >= 12 ? media.waveform.slice(0, 28) : DEFAULT_BARS;

  const stopSynth = () => {
    if (synthTimerRef.current) {
      window.clearInterval(synthTimerRef.current);
      synthTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      stopSynth();
    };
  }, []);

  const togglePlay = async () => {
    if (playing) {
      audioRef.current?.pause();
      stopSynth();
      setPlaying(false);
      return;
    }

    if (media.syntheticTone || !media.dataUrl.startsWith('data:audio')) {
      setPlaying(true);
      const startAt = Date.now() - progress * duration * 1000;
      try {
        const ctx = new AudioContext();
        audioCtxRef.current = ctx;
        const notes = [392, 440, 523.25, 493.88, 587.33];
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          const t0 = ctx.currentTime + idx * (duration / notes.length);
          const t1 = t0 + duration / notes.length - 0.04;
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.exponentialRampToValueAtTime(0.06, t0 + 0.05);
          gain.gain.exponentialRampToValueAtTime(0.001, Math.max(t0 + 0.06, t1));
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(t0);
          osc.stop(Math.max(t0 + 0.08, t1 + 0.02));
        });
      } catch {
        // Fallback silently to progress bar animation
      }
      synthTimerRef.current = window.setInterval(() => {
        const elapsed = (Date.now() - startAt) / 1000;
        if (elapsed >= duration) {
          setProgress(0);
          setPlaying(false);
          stopSynth();
        } else {
          setProgress(elapsed / duration);
        }
      }, 60);
      return;
    }

    try {
      if (!audioRef.current) {
        const audio = new Audio(media.dataUrl);
        audioRef.current = audio;
        audio.ontimeupdate = () => {
          const d = audio.duration && isFinite(audio.duration) ? audio.duration : duration;
          setProgress(Math.min(1, audio.currentTime / d));
        };
        audio.onended = () => {
          setPlaying(false);
          setProgress(0);
        };
      }
      await audioRef.current.play();
      setPlaying(true);
    } catch {
      setPlaying(false);
    }
  };

  const handleSeek = (idx: number) => {
    const ratio = (idx + 0.5) / bars.length;
    setProgress(ratio);
    if (audioRef.current && isFinite(audioRef.current.duration)) {
      audioRef.current.currentTime = ratio * audioRef.current.duration;
    }
  };

  const activeColor = outgoing ? 'var(--tg-bubble-out-meta)' : 'var(--tg-accent)';
  const idleColor = outgoing ? 'rgba(79, 174, 78, 0.28)' : 'rgba(51, 144, 236, 0.24)';

  return (
    <div className="flex items-center gap-2.5 min-w-[215px] max-w-[270px] py-0.5">
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? 'توقف پیام صوتی' : 'پخش پیام صوتی'}
        className="w-10 h-10 rounded-full flex items-center justify-center text-white shrink-0 transition-transform active:scale-95 cursor-pointer"
        style={{ backgroundColor: activeColor }}
      >
        {playing ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" className="mr-0.5" />}
      </button>

      <div className="flex-1 min-w-0">
        <div className="flex items-end gap-[2.5px] h-7 cursor-pointer" dir="ltr">
          {bars.map((val, i) => {
            const filled = i / bars.length <= progress;
            return (
              <button
                key={i}
                type="button"
                onClick={() => handleSeek(i)}
                className="flex-1 rounded-full transition-colors cursor-pointer p-0 border-0"
                style={{
                  height: `${Math.max(22, Math.round(val * 100))}%`,
                  backgroundColor: filled ? activeColor : idleColor,
                }}
                aria-label={`جابه‌جایی صدا به ${Math.round((i / bars.length) * 100)} درصد`}
              />
            );
          })}
        </div>
        <div
          className="flex items-center justify-between text-[11px] mt-1 tabular-nums"
          style={{ color: outgoing ? 'var(--tg-bubble-out-meta)' : 'var(--tg-text-secondary)' }}
        >
          <span>{formatDurationFa(playing ? progress * duration : duration)}</span>
        </div>
      </div>
    </div>
  );
};
