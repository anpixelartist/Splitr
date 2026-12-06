import { describe, expect, it } from 'vitest';
import { isBot, parseAgent } from '../src/ua';

const UA = {
  androidChrome: 'Mozilla/5.0 (Linux; Android 14; moto g54 5G) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  firefoxLinux: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
  androidTablet: 'Mozilla/5.0 (Linux; Android 13; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

describe('parseAgent', () => {
  it.each([
    ['androidChrome', 'mobile', 'Android', 'Chrome'],
    ['iphone', 'mobile', 'iOS', 'Safari'],
    ['ipad', 'tablet', 'iOS', 'Safari'],
    ['macChrome', 'desktop', 'macOS', 'Chrome'],
    ['winEdge', 'desktop', 'Windows', 'Edge'],
    ['samsung', 'mobile', 'Android', 'Samsung Internet'],
    ['firefoxLinux', 'desktop', 'Linux', 'Firefox'],
    ['androidTablet', 'tablet', 'Android', 'Chrome'],
  ] as const)('%s', (k, device, os, browser) => {
    expect(parseAgent(UA[k])).toEqual({ device, os, browser });
  });
});

describe('isBot', () => {
  it('drops crawlers, tools and empty agents', () => {
    expect(isBot('Mozilla/5.0 (compatible; Googlebot/2.1)')).toBe(true);
    expect(isBot('curl/8.7.1')).toBe(true);
    expect(isBot('WhatsApp/2.23')).toBe(true);
    expect(isBot('')).toBe(true);
    expect(isBot(UA.iphone)).toBe(false);
  });
});
