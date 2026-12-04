// Apple's system colours, picked from an id so each group or person keeps the
// same colour everywhere
const TINTS = ['bg-[#0A84FF]', 'bg-[#30B0C7]', 'bg-[#34C759]', 'bg-[#FF9F0A]', 'bg-[#FF375F]', 'bg-[#BF5AF2]', 'bg-[#5E5CE6]'];

export const tintFor = (id: string) => TINTS[[...id].reduce((h, c) => h + c.charCodeAt(0), 0) % TINTS.length];

/** The first letter of a name, for avatars (handles emoji and accents) */
export const initialOf = (name: string) => [...name.trim()][0]?.toUpperCase() ?? '?';
