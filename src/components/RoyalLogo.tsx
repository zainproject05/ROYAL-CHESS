interface RoyalLogoProps {
  size?: 'sm' | 'md' | 'lg';
  showWordmark?: boolean;
  showEdition?: boolean;
  className?: string;
}

export function RoyalLogo({
  size = 'md',
  showWordmark = true,
  showEdition = false,
  className = '',
}: RoyalLogoProps) {
  const dim = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-12 h-12' : 'w-10 h-10';
  const titleCls =
    size === 'sm'
      ? 'text-sm tracking-[0.18em]'
      : size === 'lg'
        ? 'text-xl tracking-[0.22em]'
        : 'text-base md:text-lg tracking-[0.2em]';

  return (
    <div className={`inline-flex items-center gap-3 select-none ${className}`}>
      <div
        className={`${dim} rounded-xl bg-gradient-to-br from-[#191C26] to-[#0B0D13] border border-[#D4AF37]/45 shadow-[0_6px_18px_rgba(0,0,0,0.65)] flex items-center justify-center shrink-0`}
      >
        <svg viewBox="0 0 64 64" className="w-[72%] h-[72%]" fill="none" aria-hidden="true">
          <defs>
            <linearGradient id="rcLogoGold" x1="8" y1="6" x2="56" y2="58" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#F7EAC4" />
              <stop offset="50%" stopColor="#D4AF37" />
              <stop offset="100%" stopColor="#9B751C" />
            </linearGradient>
          </defs>
          <path d="M32 9V17M28 13H36" stroke="url(#rcLogoGold)" strokeWidth="3.4" strokeLinecap="round" />
          <path
            d="M15 26L22.5 34.5L32 20.5L41.5 34.5L49 26L44 45H20L15 26Z"
            fill="url(#rcLogoGold)"
            stroke="#F7EAC4"
            strokeWidth="1.2"
            strokeLinejoin="round"
          />
          <rect x="18" y="48" width="28" height="5" rx="2.5" fill="url(#rcLogoGold)" />
        </svg>
      </div>
      {showWordmark && (
        <div className="min-w-0">
          <span className={`font-display font-semibold text-[#E8D5A3] whitespace-nowrap block leading-none ${titleCls}`}>
            ROYAL CHESS
          </span>
          {showEdition && (
            <span className="text-[10px] tracking-[0.2em] text-[#9297A3] uppercase block mt-1 whitespace-nowrap">
              Grandmaster Luxury Edition V9.0
            </span>
          )}
        </div>
      )}
    </div>
  );
}
