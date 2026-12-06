import { describe, expect, it, vi } from 'vitest';
import { statsPath, track } from './stats';

describe('statsPath', () => {
  it('drops ids and keeps the screen', () => {
    expect(statsPath('/')).toBe('/');
    expect(statsPath('/group/AbC123')).toBe('/group');
    expect(statsPath('/group/AbC123/settle')).toBe('/group');
    expect(statsPath('/add')).toBe('/add');
  });
});

describe('track', () => {
  it('sends nothing outside a production build with a stats address', () => {
    const beacon = vi.fn();
    Object.defineProperty(navigator, 'sendBeacon', { value: beacon, configurable: true });
    track('open', '/');
    expect(beacon).not.toHaveBeenCalled();
  });
});
