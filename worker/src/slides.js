/* Home page slides (the carousel at the top of shop.enzolhr.com). Kept in the shop settings as S.slides, edited in
   admin > Homepage & content. Until they are first saved, the defaults in data/slides.json stand, with the first slide
   taking the old Homepage banner's button, link and photo, so nothing on the shop changes by itself.
   Photos: slide "hero" uses the banner photos (images tagged hero / hero-m); any other slide uses slide-<id> / slide-<id>-m.
   A slide shows only when it is switched on and has a photo (its own upload or a photo kept with the shop). */
import { Bad, text, longText, imgUrls } from './lib.js';
import D from '../../data/slides.json';

export const TONES = ['navy', 'ivory', 'charcoal'];
export const BUILTIN = ['ayrish', 'wash-wear', 'pv-suiting'];
export const MAX_SLIDES = 8;
export const slideTags = id => id === 'hero' ? ['hero', 'hero-m'] : ['slide-' + id, 'slide-' + id + '-m'];
export const SLIDE_TAG = /^(hero|hero-m|slide-[a-z0-9]{1,12}(-m)?)$/;

export function defaultSlides(S) {
  const h = S.hero || {};
  return D.slides.map(s => s.id !== 'hero' ? { ...s } : {
    ...s, headline: h.headline ? `${h.headline} Collection` : s.headline, button: h.button || s.button,
    link: /^\/[a-z0-9\/-]*$/.test(h.link || '') ? h.link : s.link, photo_alt: h.image_alt || ''
  });
}

// the slides as saved (or the defaults), each with its photo addresses filled in from the images table
export async function resolveSlides(env, S) {
  const list = Array.isArray(S.slides) && S.slides.length ? S.slides.map(s => ({ ...s })) : defaultSlides(S);
  const rows = (await env.DB.prepare("SELECT id, tag, url, small_url FROM images WHERE tag = 'hero' OR tag = 'hero-m' OR tag LIKE 'slide-%' ORDER BY id DESC").all()).results;
  const find = t => rows.find(r => r.tag === t);
  return list.map(s => {
    const [big, phone] = slideTags(s.id).map(find);
    const out = { ...s, image: big ? imgUrls(big).src : '', image_m: phone ? imgUrls(phone).src : '' };
    // the old banner kept a separate description for an uploaded photo
    if (out.image && out.photo_alt) out.alt = out.photo_alt;
    delete out.photo_alt;
    return out;
  });
}

const okLink = l => l === 'whatsapp' || /^\/[a-z0-9\/._-]*$/i.test(l);
export function cleanSlides(input) {
  if (!Array.isArray(input)) throw new Bad(400, 'The slides did not arrive. Reload the page and try again.');
  if (input.length > MAX_SLIDES) throw new Bad(400, `Keep to ${MAX_SLIDES} slides or fewer.`);
  const seen = new Set();
  return input.map((s, i) => {
    const id = String(s.id || '').toLowerCase();
    if (!/^[a-z0-9]{1,12}$/.test(id) || seen.has(id)) throw new Bad(400, 'A slide lost its name. Reload the page and try again.');
    seen.add(id);
    const n = `Slide ${i + 1}`;
    const out = {
      id, on: s.on !== false, tone: TONES.includes(s.tone) ? s.tone : 'navy',
      kicker: text(s.kicker, 60), headline: text(s.headline, 80), text: longText(s.text, 240), button: text(s.button, 30),
      link: String(s.link || '').trim(), alt: text(s.alt, 140)
    };
    if (out.link === 'whatsapp') out.wa_text = text(s.wa_text, 200) || 'Hi ENZO, I have a question about your fabric.';
    if (BUILTIN.includes(s.builtin)) out.builtin = s.builtin;
    if (!out.headline) throw new Bad(400, `${n} needs a headline.`);
    if (out.button && !okLink(out.link)) throw new Bad(400, `${n}: the button link must be a shop page starting with /, or WhatsApp.`);
    if (!out.alt) throw new Bad(400, `${n} needs a photo description, for people who cannot see the photo.`);
    return out;
  });
}
