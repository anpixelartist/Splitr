import React from 'react';
import { m } from 'motion/react';
import { Plus } from 'lucide-react';

type Props = { onCreate: () => void; onJoin: () => void };

/** Two friends and a bill: a small drawing made of SVG, so there's nothing to load */
const Illustration: React.FC = () => (
  <m.svg
    viewBox="0 0 220 150"
    className="w-52 h-auto mx-auto"
    aria-hidden="true"
    initial={{ opacity: 0, scale: 0.92 }}
    animate={{ opacity: 1, scale: 1 }}
    transition={{ type: 'spring', stiffness: 200, damping: 22 }}
  >
    <ellipse cx="110" cy="132" rx="78" ry="8" className="fill-gray-200" opacity="0.6" />
    {/* the bill, floating gently */}
    <m.g animate={{ y: [0, -4, 0] }} transition={{ duration: 4, repeat: Infinity, ease: 'easeInOut' }}>
      <rect x="72" y="20" width="76" height="98" rx="12" className="fill-surface stroke-gray-200" strokeWidth="1.5" />
      <rect x="86" y="38" width="30" height="6" rx="3" className="fill-gray-300" />
      <rect x="86" y="52" width="48" height="5" rx="2.5" className="fill-gray-200" />
      <rect x="86" y="64" width="40" height="5" rx="2.5" className="fill-gray-200" />
      <line x1="86" y1="80" x2="134" y2="80" className="stroke-gray-300" strokeWidth="1.5" strokeDasharray="3 4" />
      <rect x="86" y="90" width="22" height="8" rx="4" className="fill-blue-600" />
      <circle cx="134" cy="94" r="9" className="fill-green-500" />
      <path d="M130 94.5l3 3 5-6" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </m.g>
    {/* two friends either side */}
    <circle cx="42" cy="88" r="20" className="fill-blue-600" opacity="0.9" />
    <circle cx="42" cy="82" r="6" fill="white" opacity="0.9" />
    <path d="M30 100c2-8 22-8 24 0" fill="white" opacity="0.9" />
    <circle cx="178" cy="88" r="20" className="fill-green-500" opacity="0.9" />
    <circle cx="178" cy="82" r="6" fill="white" opacity="0.9" />
    <path d="M166 100c2-8 22-8 24 0" fill="white" opacity="0.9" />
    <circle cx="30" cy="40" r="7" className="fill-amber-400" opacity="0.9" />
    <circle cx="190" cy="38" r="5" className="fill-blue-600" opacity="0.35" />
  </m.svg>
);

export const HomeEmpty: React.FC<Props> = ({ onCreate, onJoin }) => (
  <div className="mt-6 text-center px-4">
    <Illustration />
    <m.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.12, type: 'spring', stiffness: 260, damping: 28 }}
    >
      <p className="mt-4 text-xl font-bold tracking-tight text-gray-900">Split the bill, keep the friends</p>
      <p className="text-[0.9375rem] text-gray-500 mt-1.5 max-w-xs mx-auto">
        Start a group for a trip, a flat or a dinner, or join a friend's with their code.
      </p>
      <div className="mt-6 flex flex-col gap-2.5 max-w-xs mx-auto">
        <button
          onClick={onCreate}
          className="w-full bg-blue-600 text-white py-3 rounded-full font-semibold hover:bg-blue-700 transition-transform active:scale-[0.98] flex items-center justify-center gap-2"
        >
          <Plus className="w-5 h-5" strokeWidth={2.5} aria-hidden="true" />
          New group
        </button>
        <button
          onClick={onJoin}
          className="w-full py-3 rounded-full font-semibold text-blue-600 dark:text-blue-400 bg-blue-50 hover:bg-blue-100 transition-colors"
        >
          Join with a code
        </button>
      </div>
    </m.div>
  </div>
);
