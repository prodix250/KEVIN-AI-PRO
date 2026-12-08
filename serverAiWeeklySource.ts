export interface AiWeeklyItem {
  title: string;
  url: string;
  description?: string;
  pubDate?: string;
  pubMs: number;
  kind: 'live_alert' | 'issue';
  sourceName: string;
}

const AI_WEEKLY_HOME_URL = 'https://aiweekly.co/';
const AI_WEEKLY_RSS_URL = 'https://aiweekly.co/issues.rss';
const CACHE_TTL_MS = 5 * 60 * 1000;

let cachedItems: AiWeeklyItem[] = [];
let cachedAtMs = 0;
let inFlightFetch: Promise<AiWeeklyItem[]> | null = null;

function decodeHtmlAndXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#039;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x27;/gi, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isAiNewsQuery(rawText: string): boolean {
  const text = (rawText || '').trim();
  if (!text) return false;
  if (/\baiweekly(?:\.co)?\b|\bai\s+weekly\b/i.test(text)) {
    return true;
  }

  const mentionsAi = /\b(?:ai|artificial\s+intelligence|ubwenge\s+bukorano|llm|openai|chatgpt|anthropic|claude|gemini|deepmind|grok|xai|llama|mistral|perplexity|nvidia|deepseek|qwen|copilot|ai\s+agents?)\b/i.test(text);
  const hasNewsOrFreshIntent = /\b(?:news|latest|today|recent|recently|breaking|update|updates|trending|release|released|new|newest|headlines?|digest|issue|happening|this\s+week|amakuru|agezweho|bigezweho|ibigezweho|mashya|masha|ibishya|yasohotse|zasohotse|avugwa|bivugwa|yiriwe|byiriwe|uyu\s+munsi)\b/i.test(text);

  if (mentionsAi && hasNewsOrFreshIntent) {
    return true;
  }

  if (/\b(?:tech\s+news|ikoranabuhanga\s+(?:rya\s+)?(?:none|uyu\s+munsi|rishya|mashya)|amakuru\s+y['’]?ikoranabuhanga)\b/i.test(text)) {
    return true;
  }

  return false;
}

function parseAiWeeklyRss(xml: string): AiWeeklyItem[] {
  const items: AiWeeklyItem[] = [];
  const itemMatches = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 8);
  for (const match of itemMatches) {
    const block = match[1];
    const rawTitle = block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '';
    const rawDesc = block.match(/<description>([\s\S]*?)<\/description>/)?.[1] || '';
    const rawLink = block.match(/<link>([\s\S]*?)<\/link>/)?.[1] || '';
    const rawDate = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/)?.[1] || '';

    const title = decodeHtmlAndXmlEntities(rawTitle).replace(/<[^>]+>/g, '').trim();
    const description = decodeHtmlAndXmlEntities(rawDesc)
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 360);
    const url = decodeHtmlAndXmlEntities(rawLink);
    const pubDate = decodeHtmlAndXmlEntities(rawDate);
    const parsedMs = pubDate ? Date.parse(pubDate) : NaN;
    const pubMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();

    if (title && url) {
      items.push({
        title,
        url,
        ...(description ? { description } : {}),
        ...(pubDate ? { pubDate } : {}),
        pubMs,
        kind: 'issue',
        sourceName: 'AI Weekly',
      });
    }
  }
  return items;
}

function parseAiWeeklyHomepage(html: string): AiWeeklyItem[] {
  const items: AiWeeklyItem[] = [];
  const seenUrls = new Set<string>();
  const nowMs = Date.now();
  const anchorRegex = /<a\b[^>]*href=["']((?:https?:\/\/aiweekly\.co)?\/(?:alerts|issues)\/[^"'#?]+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  let match: RegExpExecArray | null;
  let indexOffset = 0;
  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = match[1].trim();
    const fullUrl = rawHref.startsWith('http') ? rawHref : `https://aiweekly.co${rawHref}`;
    const rawText = match[2].replace(/<[^>]+>/g, ' ');
    const title = decodeHtmlAndXmlEntities(rawText);

    if (!title || title.length < 14 || /^(read\s+more|view\s+all|subscribe|previous|next)$/i.test(title)) {
      continue;
    }
    if (seenUrls.has(fullUrl)) continue;
    seenUrls.add(fullUrl);

    const isAlert = fullUrl.includes('/alerts/');
    items.push({
      title,
      url: fullUrl,
      kind: isAlert ? 'live_alert' : 'issue',
      sourceName: isAlert ? 'AI Weekly Live Alerts' : 'AI Weekly',
      // Preserve homepage ordering so top Live Alerts rank right at the top
      pubMs: nowMs - indexOffset * 60_000,
    });
    indexOffset += 1;
    if (items.length >= 14) break;
  }

  return items;
}

async function fetchTextWithTimeout(url: string, timeoutMs: number): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Accept: 'text/html,application/rss+xml,application/xml;q=0.9,*/*;q=0.8',
      },
    });
    if (!res.ok) return '';
    return await res.text();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchAiWeeklyItems(timeoutMs = 1700): Promise<AiWeeklyItem[]> {
  const now = Date.now();
  if (cachedItems.length > 0 && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedItems;
  }
  if (inFlightFetch) {
    return inFlightFetch;
  }

  inFlightFetch = (async () => {
    try {
      const [rssXml, homeHtml] = await Promise.all([
        fetchTextWithTimeout(AI_WEEKLY_RSS_URL, timeoutMs),
        fetchTextWithTimeout(AI_WEEKLY_HOME_URL, timeoutMs),
      ]);

      const rssItems = rssXml ? parseAiWeeklyRss(rssXml) : [];
      const homeItems = homeHtml ? parseAiWeeklyHomepage(homeHtml) : [];

      const byUrl = new Map<string, AiWeeklyItem>();
      // Add RSS items first (they carry pubDate & rich descriptions)
      for (const item of rssItems) {
        byUrl.set(item.url, item);
      }
      // Merge homepage Live Alerts & recent issues without losing RSS descriptions/dates
      const mergedAlerts: AiWeeklyItem[] = [];
      const mergedIssues: AiWeeklyItem[] = [];
      for (const item of homeItems) {
        if (item.kind === 'live_alert') {
          if (!byUrl.has(item.url)) {
            byUrl.set(item.url, item);
            mergedAlerts.push(item);
          }
        } else if (!byUrl.has(item.url)) {
          byUrl.set(item.url, item);
          mergedIssues.push(item);
        }
      }

      const combined: AiWeeklyItem[] = [
        ...mergedAlerts.slice(0, 6),
        ...rssItems.slice(0, 5),
        ...mergedIssues.slice(0, 3),
      ];

      if (combined.length > 0) {
        cachedItems = combined;
        cachedAtMs = Date.now();
      }
      return combined.length > 0 ? combined : cachedItems;
    } catch {
      return cachedItems;
    } finally {
      inFlightFetch = null;
    }
  })();

  return inFlightFetch;
}

export function buildAiWeeklyPromptContext(
  items: AiWeeklyItem[],
  maxItems = 8
): {
  contextText: string;
  sources: Array<{ title: string; url: string }>;
} {
  if (!Array.isArray(items) || items.length === 0) {
    return { contextText: '', sources: [] };
  }

  const selected = items.slice(0, maxItems);
  const lines = selected.map((it, idx) => {
    const tag = it.kind === 'live_alert'
      ? 'Live Alert / AI News Today'
      : it.pubDate
        ? `Issue Date: ${it.pubDate}`
        : 'Issue';
    const descPart = it.description ? ` — Summary: ${it.description}` : '';
    return `${idx + 1}. "${it.title}" [${tag}]${descPart} — ${it.url}`;
  });

  const contextText = `[VERIFIED AI WEEKLY UPDATES FROM https://aiweekly.co/]:\nUse these latest verified headlines and summaries from https://aiweekly.co/ alongside your normal Google Search across other trusted news outlets. Prefer the newest stories and state real dates/facts accurately without inventing details:\n${lines.join('\n')}`;

  const sources = selected.map((it) => ({
    title: `${it.sourceName}: ${it.title}`,
    url: it.url,
  }));

  return { contextText, sources };
}
