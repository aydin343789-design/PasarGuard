import React from 'react';
import { Download, ShieldCheck, X } from 'lucide-react';
import { formatBytesFa } from '../core/encoding';
import type { MediaAttachment } from '../core/types';

interface ImageLightboxProps {
  item: { media: MediaAttachment; caption: string } | null;
  onClose: () => void;
}

export const ImageLightbox: React.FC<ImageLightboxProps> = ({ item, onClose }) => {
  if (!item) return null;

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = item.media.dataUrl;
    a.download = item.media.name;
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 flex flex-col items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl flex items-center justify-between text-white mb-3"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0">
          <div className="text-sm font-bold truncate">{item.media.name}</div>
          <div className="text-xs text-white/70 inline-flex items-center gap-1.5 tabular-nums">
            <ShieldCheck size={13} className="text-emerald-400" />
            {formatBytesFa(item.media.sizeBytes)}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownload}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            aria-label="دانلود تصویر"
          >
            <Download size={18} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
            aria-label="بستن"
          >
            <X size={20} />
          </button>
        </div>
      </div>

      <img
        src={item.media.dataUrl}
        alt={item.media.name}
        className="max-h-[78vh] max-w-full rounded-2xl object-contain shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      />

      {item.caption && (
        <p
          className="mt-3 text-sm text-white/95 max-w-2xl text-center leading-relaxed"
          onClick={(e) => e.stopPropagation()}
        >
          {item.caption}
        </p>
      )}
    </div>
  );
};
