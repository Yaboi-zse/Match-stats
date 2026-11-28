import { NextRequest, NextResponse } from "next/server";
import type { CompetitionType } from "@/data/mockStats";

export interface DailyFixture {
  id: string;
  date: string;
  time: string;
  timestamp: number;
  status: "scheduled" | "live" | "finished";
  score: string | null;
  competition: string;
  competitionType: CompetitionType;
  home: { id: string; slug: string; name: string; logo: string };
  away: { id: string; slug: string; name: string; logo: string };
}

const FS_FEED_BASE = "https://local-global.flashscore.ninja/2/x/feed";
const FS_HEADERS = {
  "x-fsign": "SW9D1eZo",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Referer: "https://www.flashscore.com/",
  Origin: "https://www.flashscore.com",
};

const cache = new Map<string, { data: DailyFixture[]; expiresAt: number }>();

function toSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function classifyCompetition(rawZa: string): CompetitionType | "friendly" {
  const lower = rawZa.toLowerCase();
  if (
    lower.includes("friendly") ||
    lower.includes("towarzysk") ||
    lower.includes("pre-season") ||
    lower.includes("exhibition")
  ) {
    return "friendly";
  }

  const internationalPrefixes = [
    "europe:",
    "world:",
    "south america:",
    "africa:",
    "asia:",
    "north & central america:",
  ];
  if (
    internationalPrefixes.some((p) => lower.startsWith(p)) ||
    lower.includes("champions league") ||
    lower.includes("europa league") ||
    lower.includes("conference league")
  ) {
    return "international_cup";
  }

  const cupKeywords = [
    "cup",
    "puchar",
    "copa",
    "coppa",
    "coupe",
    "pokal",
    "taça",
    "taca",
    "beker",
    "trophy",
    "shield",
    "supercopa",
    "superpuchar",
  ];
  if (cupKeywords.some((k) => lower.includes(k))) {
    return "domestic_cup";
  }

  return "league";
}

export async function GET(request: NextRequest) {
  const rawOffset = Number(request.nextUrl.searchParams.get("dayOffset") ?? "0");
  const dayOffset = Number.isNaN(rawOffset)
    ? 0
    : Math.max(-7, Math.min(7, Math.trunc(rawOffset)));

  const cacheKey = `day:${dayOffset}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ fixtures: cached.data });
  }

  try {
    // f_1_<dayOffset>_1_en-gb_1 -> piłka nożna, przesunięcie dnia, strefa CET (+1)
    const res = await fetch(`${FS_FEED_BASE}/f_1_${dayOffset}_1_en-gb_1`, {
      headers: FS_HEADERS,
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `Flashscore zwrócił status ${res.status}` },
        { status: res.status }
      );
    }

    const rawFeed = await res.text();
    const fixtures: DailyFixture[] = [];
    let currentRawZa = "";

    for (const block of rawFeed.split("~")) {
      if (!block) continue;
      const b: Record<string, string> = {};
      for (const pair of block.split("¬")) {
        const idx = pair.indexOf("÷");
        if (idx > 0) b[pair.slice(0, idx)] = pair.slice(idx + 1);
      }

      if (b.ZA) {
        currentRawZa = b.ZA;
        continue;
      }

      if (!b.AA || !b.AE || !b.AF || !b.PX || !b.PY) continue;

      const classified = classifyCompetition(currentRawZa);
      if (classified === "friendly") continue;

      const timestamp = parseInt(b.AD || "0", 10);
      const dt = timestamp ? new Date(timestamp * 1000) : null;

      const status: DailyFixture["status"] =
        b.AB === "2" ? "live" : b.AB === "3" ? "finished" : "scheduled";

      const score =
        b.AG !== undefined && b.AH !== undefined ? `${b.AG}:${b.AH}` : null;

      fixtures.push({
        id: b.AA,
        date: dt ? dt.toISOString().slice(0, 10) : "",
        time: dt
          ? dt.toLocaleTimeString("pl-PL", {
              hour: "2-digit",
              minute: "2-digit",
              timeZone: "Europe/Warsaw",
            })
          : "",
        timestamp,
        status,
        score,
        competition: currentRawZa || "Inne rozgrywki",
        competitionType: classified,
        home: {
          id: b.PX,
          slug: b.WU || toSlug(b.AE),
          name: b.AE,
          logo: b.OA
            ? `https://static.flashscore.com/res/image/data/${b.OA}`
            : "",
        },
        away: {
          id: b.PY,
          slug: b.WV || toSlug(b.AF),
          name: b.AF,
          logo: b.OB
            ? `https://static.flashscore.com/res/image/data/${b.OB}`
            : "",
        },
      });
    }

    // Krótki cache (2 min), żeby statusy LIVE i wyniki były aktualne
    cache.set(cacheKey, { data: fixtures, expiresAt: Date.now() + 120_000 });
    return NextResponse.json({ fixtures });
  } catch {
    return NextResponse.json(
      { error: "Nie udało się pobrać meczów na wybrany dzień z Flashscore" },
      { status: 500 }
    );
  }
}