import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 30;

const HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept:
    "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8",
  "Accept-Language": "pl-PL,pl;q=0.9,en-US;q=0.8,en;q=0.7",
  "Cache-Control": "no-cache",
};

interface ParsedPreview {
  hasPreview: boolean;
  lang: "pl" | "en";
  bettingTip: string | null;
  highlightedTip: string | null;
  statCorner: string[];
  playersToWatch: string[];
}

function stripTags(text: string): string {
  return text
    .replace(/\[image[^\]]*\/?\]/gi, "")
    .replace(/\[\/?(a|b|i|u|strong|em|p|h2)[^\]]*\]/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&ndash;|&#8211;/g, "–")
    .replace(/&mdash;|&#8212;/g, "—")
    .replace(/\s+/g, " ")
    .trim();
}

function isBoilerplate(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.startsWith("autor:") ||
    lower.startsWith("author:") ||
    lower.includes("przetłumaczono przy użyciu sztucznej inteligencji") ||
    lower.includes("translated using ai") ||
    lower.includes("centrum meczowym flashscore") ||
    lower.includes("flashscore match centre")
  );
}

function extractParagraphs(sectionRaw: string, isHtml: boolean): string[] {
  const regex = isHtml
    ? /<p[^>]*>([\s\S]*?)<\/p>/gi
    : /\[p\]([\s\S]*?)\[\/p\]/gi;
  return [...sectionRaw.matchAll(regex)]
    .map((m) => stripTags(m[1]))
    .filter((p) => p.length > 0 && !isBoilerplate(p));
}

function parseSections(
  raw: string,
  lang: "pl" | "en",
  isHtml: boolean
): ParsedPreview {
  const headingRegex = isHtml
    ? /<h2[^>]*>([\s\S]*?)<\/h2>/gi
    : /\[h2\]([\s\S]*?)\[\/h2\]/gi;
  const headings = [...raw.matchAll(headingRegex)];

  const sections: { heading: string; body: string }[] = [];
  for (let i = 0; i < headings.length; i++) {
    const heading = stripTags(headings[i][1]).toLowerCase();
    const start = (headings[i].index ?? 0) + headings[i][0].length;
    const end =
      i + 1 < headings.length ? headings[i + 1].index ?? raw.length : raw.length;
    sections.push({ heading, body: raw.slice(start, end) });
  }

  let bettingTip: string | null = null;
  let highlightedTip: string | null = null;
  let statCorner: string[] = [];
  let playersToWatch: string[] = [];

  for (const sec of sections) {
    if (
      sec.heading.includes("typy bukmacherskie") ||
      sec.heading.includes("typ bukmacherski") ||
      sec.heading.includes("analiza bukmacherska") ||
      sec.heading.includes("betting tip") ||
      sec.heading.includes("betting analysis") ||
      sec.heading.includes("betting") ||
      sec.heading.includes("prediction")
    ) {
      const boldRegex = isHtml
        ? /<(?:b|strong)[^>]*>([\s\S]*?)<\/(?:b|strong)>/i
        : /\[b\]([\s\S]*?)\[\/b\]/i;
      const boldMatch = sec.body.match(boldRegex);
      if (boldMatch) highlightedTip = stripTags(boldMatch[1]);

      const paragraphs = extractParagraphs(sec.body, isHtml);
      if (paragraphs.length > 0) bettingTip = paragraphs.join(" ");
    } else if (
      sec.heading.includes("kącik statystyczny") ||
      sec.heading.includes("hot stat") ||
      sec.heading.includes("stat")
    ) {
      statCorner = extractParagraphs(sec.body, isHtml);
    } else if (
      sec.heading.includes("zawodnicy pod lupą") ||
      sec.heading.includes("nieobecni") ||
      sec.heading.includes("players to watch") ||
      sec.heading.includes("team news")
    ) {
      playersToWatch = extractParagraphs(sec.body, isHtml);
    }
  }

  const hasPreview = Boolean(
    bettingTip || statCorner.length > 0 || playersToWatch.length > 0
  );

  return {
    hasPreview,
    lang,
    bettingTip,
    highlightedTip,
    statCorner,
    playersToWatch,
  };
}

async function fetchPreviewFromDomain(matchId: string, lang: "pl" | "en") {
  const url =
    lang === "pl"
      ? `https://www.flashscore.pl/mecz/${encodeURIComponent(matchId)}/`
      : `https://www.flashscore.com/match/${encodeURIComponent(matchId)}/`;

  const res = await fetch(url, {
    headers: HEADERS,
    redirect: "follow",
    cache: "no-store",
  });

  const debugInfo = {
    lang,
    requestedUrl: url,
    finalUrl: res.url,
    status: res.status,
    htmlLength: 0,
    hasEventPreviewKey: false,
    hasHtmlHeading: false,
  };

  if (!res.ok) return { parsed: null, debugInfo };

  const html = await res.text();
  debugInfo.htmlLength = html.length;
  debugInfo.hasEventPreviewKey = html.includes("eventPreview");
  debugInfo.hasHtmlHeading =
    html.includes("Typy bukmacherskie") ||
    html.includes("Betting tip") ||
    html.includes("Betting Analysis");

  // 1. Próba z JSON-a eventPreview.contentParsed
  const contentMatches = html.matchAll(
    /"contentParsed"\s*:\s*("(?:[^"\\]|\\.)*")/g
  );
  for (const contentMatch of contentMatches) {
    try {
      const contentParsed = JSON.parse(contentMatch[1]) as string;
      const parsed = parseSections(contentParsed, lang, false);
      if (parsed.hasPreview) return { parsed, debugInfo };
    } catch {
      // przejdź do kolejnego dopasowania lub fallbacku HTML
    }
  }

  // 2. Fallback: parsowanie bezpośrednio z wyrenderowanego HTML (<article>)
  const articleMatch = html.match(/<article[\s\S]*?<\/article>/i);
  if (articleMatch) {
    const parsed = parseSections(articleMatch[0], lang, true);
    if (parsed.hasPreview) return { parsed, debugInfo };
  }

  return { parsed: null, debugInfo };
}

export async function GET(request: NextRequest) {
  const matchId = request.nextUrl.searchParams.get("matchId")?.trim();
  const debug = request.nextUrl.searchParams.get("debug") === "1";

  if (!matchId) {
    return NextResponse.json({ hasPreview: false });
  }

  try {
    const pl = await fetchPreviewFromDomain(matchId, "pl");
    if (pl.parsed) {
      return NextResponse.json(
        debug ? { ...pl.parsed, debug: pl.debugInfo } : pl.parsed
      );
    }

    const en = await fetchPreviewFromDomain(matchId, "en");
    if (en.parsed) {
      return NextResponse.json(
        debug ? { ...en.parsed, debug: en.debugInfo } : en.parsed
      );
    }

    return NextResponse.json(
      debug
        ? { hasPreview: false, debug: [pl.debugInfo, en.debugInfo] }
        : { hasPreview: false }
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Błąd pobierania analizy Flashscore";
    return NextResponse.json(
      { hasPreview: false, error: message },
      { status: 500 }
    );
  }
}