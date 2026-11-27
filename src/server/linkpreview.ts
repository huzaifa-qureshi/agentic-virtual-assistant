/** Title, description, image and site name of a web page, from its Open Graph / <title> tags. */
export interface LinkMeta {
  title?: string;
  description?: string;
  image?: string;
  site?: string;
}

const cache = new Map<string, { at: number; meta: LinkMeta | null }>();

export async function linkPreview(url: string): Promise<LinkMeta | null> {
  if (!/^https?:\/\//i.test(url)) return null;
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 6 * 3600_000) return hit.meta;
  let meta: LinkMeta | null = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (PersonalVA link preview)', Accept: 'text/html' } });
    clearTimeout(timer);
    if (res.ok && (res.headers.get('content-type') ?? '').includes('html')) {
      const html = (await readCapped(res, 600_000)).slice(0, 600_000);
      const tag = (prop: string) => {
        const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*>`, 'i');
        const m = html.match(re)?.[0];
        return m?.match(/content=["']([^"']*)["']/i)?.[1];
      };
      const title = tag('og:title') ?? tag('twitter:title') ?? html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1];
      const image = tag('og:image') ?? tag('twitter:image');
      meta = {
        title: decode(title)?.trim().slice(0, 200) || undefined,
        description: decode(tag('og:description') ?? tag('description'))?.trim().slice(0, 300) || undefined,
        image: image ? new URL(decode(image)!, res.url || url).toString() : undefined,
        site: decode(tag('og:site_name'))?.trim() || new URL(res.url || url).hostname.replace(/^www\./, ''),
      };
    }
  } catch {
    meta = null;
  }
  cache.set(url, { at: Date.now(), meta });
  return meta;
}

async function readCapped(res: Response, max: number): Promise<string> {
  if (!res.body) return res.text();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < max) {
    const { done, value } = await reader.read();
    if (done || !value) break;
    chunks.push(value);
    total += value.length;
  }
  reader.cancel().catch(() => {});
  return new TextDecoder().decode(Buffer.concat(chunks));
}

function decode(s?: string) {
  return s
    ?.replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}
