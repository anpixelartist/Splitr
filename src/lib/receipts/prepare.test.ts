import { describe, expect, it } from 'vitest';
import { greyAndInvert, READ_MAX_HEIGHT, READ_WIDTH, readSize } from './prepare';

describe('readSize', () => {
  it('reads phone screenshots at the read width', () => {
    expect(readSize(1440, 3120)).toEqual({ width: READ_WIDTH, height: Math.round(3120 * READ_WIDTH / 1440) });
  });
  it('never enlarges', () => {
    expect(readSize(720, 1280)).toEqual({ width: 720, height: 1280 });
  });
  it('caps very tall screenshots', () => {
    const s = readSize(1080, 20000);
    expect(s.height).toBe(READ_MAX_HEIGHT);
    expect(s.width).toBeLessThan(1080);
  });
});

describe('greyAndInvert', () => {
  it('greys a light image and leaves it', () => {
    const px = new Uint8ClampedArray([250, 250, 250, 255, 200, 220, 240, 255]);
    greyAndInvert(px);
    expect(px[0]).toBe(250);
    expect(px[4]).toBe(px[5]);
  });
  it('turns a dark image dark-on-light', () => {
    const px = new Uint8ClampedArray([10, 10, 10, 255, 30, 30, 30, 255]);
    greyAndInvert(px);
    expect([px[0], px[4]]).toEqual([245, 225]);
  });
});
