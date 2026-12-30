import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Check, Copy, Terminal } from 'lucide-react';
import { SDK_SNIPPETS } from '../Assets/brandConfig';
import { TECH_ICON_MAP } from '../Assets/techIcons';

export const CodeShowcase: React.FC = () => {
  const [activeId, setActiveId] = useState<string>(SDK_SNIPPETS[0].id);
  const [copied, setCopied] = useState(false);

  const currentSnippet = SDK_SNIPPETS.find((s) => s.id === activeId) || SDK_SNIPPETS[0];
  const ActiveIcon = TECH_ICON_MAP[currentSnippet.id];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentSnippet.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const lines = currentSnippet.code.split('\n');

  return (
    <div className="max-w-4xl mx-auto">
      {/* Runtime selector tabs with official icons */}
      <div className="flex items-center justify-start sm:justify-center gap-2.5 overflow-x-auto pb-4 mb-6">
        {SDK_SNIPPETS.map((item, idx) => {
          const isActive = item.id === activeId;
          const IconComponent = TECH_ICON_MAP[item.id];
          return (
            <motion.button
              key={item.id}
              type="button"
              onClick={() => setActiveId(item.id)}
              whileHover={{ y: -2 }}
              whileTap={{ scale: 0.98 }}
              animate={{ y: isActive ? -2 : [0, idx % 2 === 0 ? -1.5 : 1.5, 0] }}
              transition={{
                y: isActive
                  ? { duration: 0.2 }
                  : { duration: 3.8 + idx * 0.3, repeat: Infinity, ease: 'easeInOut' },
              }}
              className={`px-4 py-2.5 rounded-xl border text-xs font-medium transition-all duration-150 whitespace-nowrap shrink-0 inline-flex items-center gap-2.5 cursor-pointer ${
                isActive
                  ? 'bg-zinc-900 border-white/35 text-white shadow-[0_8px_24px_rgba(0,0,0,0.65)]'
                  : 'bg-[#09090B] border-white/10 text-zinc-400 hover:text-white hover:border-white/25'
              }`}
            >
              {IconComponent && <IconComponent size={16} />}
              <span>{item.label}</span>
            </motion.button>
          );
        })}
      </div>

      {/* Code panel */}
      <div className="rounded-2xl border border-white/12 bg-[#09090B] overflow-hidden text-left">
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 bg-[#0D0D10]">
          <div className="flex items-center gap-2.5 text-xs text-zinc-400 font-mono">
            {ActiveIcon ? (
              <ActiveIcon size={15} />
            ) : (
              <Terminal className="w-3.5 h-3.5 text-zinc-500" />
            )}
            <span>{currentSnippet.filename}</span>
          </div>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs text-zinc-300 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        <div className="p-5 overflow-x-auto font-mono text-[13px] leading-6">
          {lines.map((line, i) => (
            <div key={i} className="flex">
              <span className="w-8 shrink-0 select-none text-zinc-600 tabular-nums text-right pr-4">
                {i + 1}
              </span>
              <span className="text-zinc-200 whitespace-pre">{line}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
