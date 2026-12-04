import React from 'react';
import { tintFor, initialOf } from '../lib/tint';

const SIZES = { sm: 'w-7 h-7 text-[0.6875rem]', md: 'w-9 h-9 text-sm' } as const;

export const PersonAvatar: React.FC<{ id: string; name: string; size?: keyof typeof SIZES; className?: string }> = ({ id, name, size = 'md', className = '' }) => (
  <span aria-hidden="true" className={`${SIZES[size]} ${tintFor(id)} rounded-full flex items-center justify-center font-semibold text-white shrink-0 ${className}`}>
    {initialOf(name)}
  </span>
);
