import React, { useId } from 'react';

/**
 * The AI assistant's mark: an emerald orb with a gold four-point star and a small companion star, in the platform's
 * emerald-and-gold colours. Used wherever the chat is offered, so people learn to recognise it.
 */
export const AiMark: React.FC<{ size?: number; className?: string; glow?: boolean }> = ({ size = 24, className = '', glow = false }) => {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true" className={`shrink-0 ${glow ? 'drop-shadow-[0_0_6px_rgba(251,191,36,0.55)]' : ''} ${className}`}>
      <defs>
        <linearGradient id={`${id}-orb`} x1="6" y1="4" x2="42" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#34d399" />
          <stop offset="0.55" stopColor="#059669" />
          <stop offset="1" stopColor="#0f766e" />
        </linearGradient>
        <linearGradient id={`${id}-star`} x1="14" y1="10" x2="34" y2="38" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#fef3c7" />
          <stop offset="0.45" stopColor="#fcd34d" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
        <radialGradient id={`${id}-shine`} cx="16" cy="12" r="18" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.45" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="24" cy="24" r="22" fill={`url(#${id}-orb)`} />
      <circle cx="24" cy="24" r="22" fill={`url(#${id}-shine)`} />
      <circle cx="24" cy="24" r="21.25" fill="none" stroke="#fcd34d" strokeOpacity="0.55" strokeWidth="1.5" />
      {/* Main star: four curved points. */}
      <path d="M22 9.5c.9 6.6 3.4 9.4 10 10.5-6.6 1.1-9.1 3.9-10 10.5-.9-6.6-3.4-9.4-10-10.5 6.6-1.1 9.1-3.9 10-10.5Z" transform="translate(0 4)" fill={`url(#${id}-star)`} />
      {/* Companion star. */}
      <path d="M34 9c.4 2.6 1.4 3.6 4 4-2.6.4-3.6 1.4-4 4-.4-2.6-1.4-3.6-4-4 2.6-.4 3.6-1.4 4-4Z" fill="#fef3c7" />
      <circle cx="35.5" cy="33" r="1.6" fill="#fde68a" fillOpacity="0.85" />
    </svg>
  );
};
