// Device, OS and browser from a User-Agent: a few patterns, no library.

export interface Agent { device: 'mobile' | 'tablet' | 'desktop'; os: string; browser: string }

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|curl|wget|python|node-fetch|axios|go-http|java\/|facebookexternalhit|whatsapp|telegram|discord|monitor|uptime/i;

export const isBot = (ua: string): boolean => !ua || BOT.test(ua);

export function parseAgent(ua: string): Agent {
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile\//.test(ua));
  const os =
    /Android/.test(ua) ? 'Android'
    : /iPhone|iPod/.test(ua) || ipad ? 'iOS'
    : /Windows/.test(ua) ? 'Windows'
    : /CrOS/.test(ua) ? 'ChromeOS'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /Linux/.test(ua) ? 'Linux'
    : 'Other';
  const browser =
    /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
    : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) && /Version\//.test(ua) ? 'Safari'
    : 'Other';
  const device =
    ipad || /Tablet/.test(ua) || (os === 'Android' && !/Mobile/.test(ua)) ? 'tablet'
    : /Mobi|iPhone|iPod|Android/.test(ua) ? 'mobile'
    : 'desktop';
  return { device, os, browser };
}
