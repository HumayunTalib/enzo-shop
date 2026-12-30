/* Rules for counting a shop page view (used by /api/hit). No imports, so worker/test-visits.mjs can run them in Node.
   Keep PAGE in step with the pages scripts/build.js writes: a page missing here loads shop.js but is never counted. */

// every shop page that loads shop.js, except /offline/ (shown by the app when there is no connection)
export const PAGE = /^\/(|bag\/|bespoke\/|mens-unstitched-fabric-lahore\/|404\.html|collections\/|account\/((register|login|forgot|verify|save|settings)\/)?|(collections|products|pages)\/[a-z0-9-]{1,80}\/)$/;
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

/* ---------- enzolhr.com (the main site, GitHub Pages) ---------- */
// its pages: the home page, top-level .html pages, journal articles, and folder pages such as /tools/gsm-calculator/
export const MAIN_PAGE = /^\/((journal\/)?[a-z0-9-]{1,100}\.html|(products|manufacturing|international-buyers|tools|knowledge-centre|quote|resources)\/([a-z0-9-]{1,100}\/)?)?$/;
export const countedMainPath = path => MAIN_PAGE.test(path);
export const SITES = { 'shop.enzolhr.com': 'shop', 'enzolhr.com': 'main', 'www.enzolhr.com': 'main' };

/* ---------- likely robots ----------
   Some checks (Google Merchant Center, safety scanners, cloud test browsers) use an ordinary Chrome, so their user agent
   looks like a person. Their network does not: these are cloud and data-centre networks (ASN = the network's number,
   given by Cloudflare). Home, office and mobile networks are never on this list. Cloudflare (13335) and Akamai (20940)
   are left off on purpose: iCloud Private Relay and Cloudflare WARP send real people through them. */
export const BOT_ASNS = new Set([
  15169, 396982, 19527, 36040, 36384, 43515,        // Google, Google Cloud
  16509, 14618, 8987,                               // Amazon Web Services
  8075, 8068, 8069,                                 // Microsoft, Azure
  31898,                                            // Oracle Cloud
  14061, 63949, 20473, 16276, 24940, 51167, 12876,  // DigitalOcean, Linode, Vultr, OVH, Hetzner, Contabo, Scaleway
  45102, 37963, 132203,                             // Alibaba Cloud, Tencent Cloud
  32934, 63293,                                     // Meta (link checks)
  9009, 212238, 60068, 136787, 46562                // M247, Datacamp, CDN77, TefinCom, Performive (VPN and proxy hosts)
]);
// for rows saved before the network number was kept: Google's own address ranges
const GOOGLE_IP = /^(66\.249\.|74\.125\.|192\.178\.|34\.|35\.|2001:4860:|2a00:79e0:|2404:6800:|2607:f8b0:)/i;
export const likelyBot = (asn, ip) => (BOT_ASNS.has(Number(asn) || 0) || (!Number(asn) && GOOGLE_IP.test(ip || ''))) ? 1 : 0;
export const GOOGLE_IP_SQL = ["66.249.%", "74.125.%", "192.178.%", "34.%", "35.%", "2001:4860:%", "2a00:79e0:%", "2404:6800:%", "2607:f8b0:%"];
