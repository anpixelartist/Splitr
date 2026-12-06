// Pinned groups are stored as `pins: { groupId: when pinned (ms) }` on my user
// doc, one entry per group, so a pin made on one device and an unpin on another
// merge instead of one device's whole list replacing the other's. Older apps
// kept a `pinned` list: it is still read, and a group leaves it when unpinned.

/** Newest pin first; old-style pins after, in their old order */
export function pinnedOrder({ pins, legacy }: { pins: Record<string, number>; legacy: string[] }): string[] {
  const byTime = Object.entries(pins).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  return [...new Set([...byTime, ...legacy])];
}
