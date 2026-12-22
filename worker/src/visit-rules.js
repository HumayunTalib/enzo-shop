/* Rules for counting a shop page view (used by /api/hit). No imports, so worker/test-visits.mjs can run them in Node.
   Keep PAGE in step with the pages scripts/build.js writes: a page missing here loads shop.js but is never counted. */

// every shop page that loads shop.js, except /offline/ (shown by the app when there is no connection)
export const PAGE = /^\/(|bag\/|bespoke\/|mens-unstitched-fabric-lahore\/|404\.html|account\/((register|login|forgot|verify|save|settings)\/)?|(collections|products|pages)\/[a-z0-9-]{1,80}\/)$/;
export const countedPath = path => PAGE.test(path);

// user agents that announce themselves as robots or link previews
export const BOT_UA = /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|whatsapp/i;
export const isBotUa = ua => BOT_UA.test(ua || '');

const pick = s => /google/.test(s) ? 'Google' : /bing/.test(s) ? 'Bing' : /^ig$|instagram/.test(s) ? 'Instagram' : /facebook|^fb|\.fb\./.test(s) ? 'Facebook'
  : /whatsapp|wa\.me/.test(s) ? 'WhatsApp' : /tiktok/.test(s) ? 'TikTok' : /youtube/.test(s) ? 'YouTube' : '';

// where the page view came from: the utm_source tag if there is one, otherwise the referring site
export function sourceOf(utm, host) {
  const u = String(utm || '').toLowerCase().replace(/[^a-z0-9._-]/g, '').slice(0, 40);
  const h = String(host || '').toLowerCase().replace(/^www\./, '');
  return ((u && (pick(u) || u)) || (!h ? 'Direct' : h === 'shop.enzolhr.com' ? 'Inside the shop' : h === 'enzolhr.com' ? 'enzolhr.com' : pick(h) || h)).slice(0, 40);
}

export const deviceOf = ua => /ipad|tablet/i.test(ua) ? 'Tablet' : /mobi|android|iphone/i.test(ua) ? 'Phone' : 'Computer';
