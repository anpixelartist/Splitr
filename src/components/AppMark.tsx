import React, { useId } from 'react';

/**
 * Splitr's mark: a coin in four shares, one of them (the green one) paid and
 * moving off. The same drawing as public/favicon.svg and the app icons, without
 * the tile: put it on the blue tile it is used on.
 */
export const AppMark: React.FC<{ className?: string }> = ({ className = '' }) => {
  const share = `share-${useId()}`;
  return (
    <svg viewBox="0 0 512 512" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={share} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#5BE584" />
          <stop offset="1" stopColor="#2FC0A8" />
        </linearGradient>
      </defs>
      <g fill="#fff">
        <path d="M247.5 247.5H107.5A140 140 0 0 1 247.5 107.5Z" />
        <path d="M264.5 247.5H404.5A140 140 0 0 0 264.5 107.5Z" />
        <path d="M247.5 264.5H107.5A140 140 0 0 0 247.5 404.5Z" />
      </g>
      <path d="M282.9 282.9H422.9A140 140 0 0 1 282.9 422.9Z" fill={`url(#${share})`} />
    </svg>
  );
};
