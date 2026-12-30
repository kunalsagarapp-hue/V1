import React, { useEffect, useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../lib/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { canInstall, promptInstall } = usePWAInstall();
  const [showIosGuide, setShowIosGuide] = useState(false);

  if (!canInstall) return null;

  const handleInstall = async () => {
    const result = await promptInstall();
    if (result === 'ios') {
      setShowIosGuide(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleInstall()}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/15 bg-white/[0.04] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        title="Install Varkyro App"
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install App</span>
      </button>

      {showIosGuide && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 p-4"
          onClick={() => setShowIosGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-white/15 bg-[#0b0b0e] p-6 text-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold">Install Varkyro</h3>
              <button
                type="button"
                onClick={() => setShowIosGuide(false)}
                className="p-1 text-zinc-400 hover:text-white cursor-pointer"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-zinc-400 leading-relaxed">
              Add Varkyro to your iPhone or iPad Home Screen for instant standalone access:
            </p>
            <ol className="mt-4 space-y-2.5 text-xs text-zinc-200">
              <li className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-white text-black font-semibold flex items-center justify-center shrink-0">
                  1
                </span>
                <span>
                  Tap <Share className="w-3.5 h-3.5 inline mx-0.5" /> Share in Safari
                </span>
              </li>
              <li className="flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-white text-black font-semibold flex items-center justify-center shrink-0">
                  2
                </span>
                <span>Select &ldquo;Add to Home Screen&rdquo;</span>
              </li>
            </ol>
          </div>
        </div>
      )}
    </>
  );
};

export const OfflineIndicator: React.FC = () => {
  const [offline, setOffline] = useState(
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  );

  useEffect(() => {
    const goOffline = () => setOffline(true);
    const goOnline = () => setOffline(false);
    window.addEventListener('offline', goOffline);
    window.addEventListener('online', goOnline);
    return () => {
      window.removeEventListener('offline', goOffline);
      window.removeEventListener('online', goOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 z-50 px-3.5 py-2 rounded-xl border border-white/15 bg-zinc-950/95 text-xs text-zinc-200 shadow-lg"
    >
      Offline mode — cached UI remains active
    </div>
  );
};
