import { NextRequest, NextResponse } from "next/server";
import type {
  CompetitionType,
  MatchStat,
  StatValue,
  UpcomingMatch,
} from "@/data/mockStats";

const FS_FEED_BASE = "https://local-global.flashscore.ninja/2/x/feed";
const FS_HEADERS = {
  "x-fsign": "SW9D1eZo",
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Referer: "https://www.flashscore.com/",
  Origin: "https://www.flashscore.com",
};

const cache = new Map<
  string,
  { matches: MatchStat[]; fixtures: UpcomingMatch[]; expiresAt: number }
>();

function parseFeedBlocks(raw: string): Record<string, string>[] {
  return raw
    .split("~")
    .filter(Boolean)
    .map((block) => {
      const obj: Record<string, string> = {};
      for (const pair of block.split("¬")) {
        const sepIdx = pair.indexOf("÷");
        if (sepIdx > 0) {
          obj[pair.slice(0, sepIdx)] = pair.slice(sepIdx + 1);
        }
      }
      return obj;
    });
}

function extractMainFeed(html: string): string {
  // 1. Szukaj bloków w backtickach (odporne na apostrofy w nazwach drużyn/lig)
  const backtickCandidates = Array.from(
    html.matchAll(/`([^`]*~AA÷[^`]*)`/g),
    (m) => m[1]
  );

  if (backtickCandidates.length > 0) {
    return backtickCandidates.sort(
      (a, b) =>
        (b.match(/~AA÷/g)?.length || 0) - (a.match(/~AA÷/g)?.length || 0)
    )[0];
  }

  // 2. Fallback dla cudzysłowów
  const quoteCandidates = Array.from(
    html.matchAll(/"([^"]*~AA÷[^"]*)"/g),
    (m) => m[1]
  );

  return (
    quoteCandidates.sort(
      (a, b) =>
        (b.match(/~AA÷/g)?.length || 0) - (a.match(/~AA÷/g)?.length || 0)
    )[0] || ""
  );
}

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

  // 1. Mecze towarzyskie — całkowicie pomijamy
  if (
    lower.includes("friendly") ||
    lower.includes("towarzysk") ||
    lower.includes("pre-season") ||
    lower.includes("exhibition")
  ) {
    return "friendly";
  }

  // 2. Puchary międzynarodowe
  const internationalPrefixes = [
    "europe:",
    "world:",
    "south america:",
    "africa:",
    "asia:",
    "north & central america:",
  ];
  const internationalKeywords = [
    "champions league",
    "europa league",
    "conference league",
    "club world cup",
    "uefa super cup",
    "libertadores",
    "sudamericana",
  ];
  if (
    internationalPrefixes.some((p) => lower.startsWith(p)) ||
    internationalKeywords.some((k) => lower.includes(k))
  ) {
    return "international_cup";
  }

  // 3. Puchary lokalne
  const domesticCupKeywords = [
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
    "supercoppa",
    "trophée",
    "superpuchar",
  ];
  if (domesticCupKeywords.some((k) => lower.includes(k))) {
    return "domestic_cup";
  }

  // 4. Domyślnie: rozgrywki ligowe
  return "league";
}

function parseStatNumber(val?: string): StatValue {
  if (!val) return null;
  const cleaned = val.trim();
  const match = cleaned.match(/-?\d+(\.\d+)?/);
  return match ? parseFloat(match[0]) : null;
}

function parseTotalFromFraction(val?: string): StatValue {
  if (!val) return null;
  const fractionMatch = val.match(/\((\d+)\/(\d+)\)/);
  if (fractionMatch) return parseInt(fractionMatch[2], 10);
  return parseStatNumber(val);
}

function parseMatchStats(
  rawStats: string,
  isHome: boolean
): Record<string, string> {
  const blocks = parseFeedBlocks(rawStats);
  const statsMap: Record<string, string> = {};
  let inFullMatchSection = false;

  for (const b of blocks) {
    if (b.SE) {
      inFullMatchSection = b.SE === "Match";
      continue;
    }
    if (!inFullMatchSection || !b.SG) continue;

    const rawValue = isHome ? b.SH : b.SI;
    if (rawValue !== undefined) {
      statsMap[b.SG.toLowerCase().trim()] = rawValue;
    }
  }

  return statsMap;
}

function getStat(map: Record<string, string>, aliases: string[]): StatValue {
  for (const alias of aliases) {
    const val = map[alias.toLowerCase()];
    if (val !== undefined) return parseStatNumber(val);
  }
  return null;
}

function getPassesTotal(
  map: Record<string, string>,
  aliases: string[]
): StatValue {
  for (const alias of aliases) {
    const val = map[alias.toLowerCase()];
    if (val !== undefined) return parseTotalFromFraction(val);
  }
  return null;
}

function parseFixtures(html: string, teamId: string): UpcomingMatch[] {
  const feedCandidates = Array.from(
    html.matchAll(/`([^`]*~AA÷[^`]*)`/g),
    (m) => m[1]
  );

  if (feedCandidates.length === 0) return [];

  const nowSec = Math.floor(Date.now() / 1000);
  const seenIds = new Set<string>();
  const upcoming: (UpcomingMatch & { timestamp: number })[] = [];

  for (const rawFeed of feedCandidates) {
    const blocks = parseFeedBlocks(rawFeed);
    let currentRawZa = "";

    for (const b of blocks) {
      if (b.ZA) {
        currentRawZa = b.ZA;
        continue;
      }

      if (!b.AA || !b.AE || !b.AF || seenIds.has(b.AA)) continue;

      const timestamp = parseInt(b.AD || "0", 10);
      if (!timestamp || timestamp < nowSec || b.AB === "3") continue;

      seenIds.add(b.AA);

      const isHome = b.PX === teamId;
      const opponent = isHome ? b.AF : b.AE;
      const opponentId = isHome ? b.PY : b.PX;
      const opponentSlug = (isHome ? b.WV : b.WU) || toSlug(opponent);
      const dt = new Date(timestamp * 1000);

      const classified = classifyCompetition(currentRawZa);
      const competition = currentRawZa.includes(":")
        ? currentRawZa.split(":")[1].trim()
        : currentRawZa;

      upcoming.push({
        id: b.AA,
        date: dt.toISOString().slice(0, 10),
        time: dt.toLocaleTimeString("pl-PL", {
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Europe/Warsaw",
        }),
        opponent,
        opponentId,
        opponentSlug,
        isHome,
        competition,
        competitionType: classified === "friendly" ? undefined : classified,
        timestamp,
      });
    }
  }

  return upcoming
    .sort((a, b) => a.timestamp - b.timestamp)
    .slice(0, 5)
    .map(({ timestamp, ...match }) => match);
}

export async function GET(request: NextRequest) {
  const teamId = request.nextUrl.searchParams.get("teamId") || "SKbpVP5K";
  const rawSlug = request.nextUrl.searchParams.get("slug") || "barcelona";
  const slug = rawSlug.replace(/^\/+|\/+$/g, "");

  if (!slug || /^\d+$/.test(teamId)) {
    return NextResponse.json(
      {
        error: `Otrzymano ID z ESPN (${teamId}) zamiast Flashscore. Użyj wyszukiwarki lub zaktualizuj kafelki.`,
      },
      { status: 400 }
    );
  }

  const cacheKey = `${slug}:${teamId}`;
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({
      matches: cached.matches,
      fixtures: cached.fixtures,
    });
  }

  const resultsUrl = `https://www.flashscore.com/team/${slug}/${teamId}/results/`;
  const fixturesUrl = `https://www.flashscore.com/team/${slug}/${teamId}/fixtures/`;

  try {
    const [resultsPageRes, fixturesPageRes] = await Promise.all([
      fetch(resultsUrl, {
        headers: { "User-Agent": FS_HEADERS["User-Agent"] },
      }),
      fetch(fixturesUrl, {
        headers: { "User-Agent": FS_HEADERS["User-Agent"] },
      }),
    ]);

    if (!resultsPageRes.ok) {
      return NextResponse.json(
        {
          error: `Flashscore zwrócił status ${resultsPageRes.status} dla: ${resultsUrl}`,
        },
        { status: resultsPageRes.status }
      );
    }

    const fixtures = fixturesPageRes.ok
      ? parseFixtures(await fixturesPageRes.text(), teamId)
      : [];

    const html = await resultsPageRes.text();
    const rawFeed = extractMainFeed(html);

    if (!rawFeed) {
      return NextResponse.json(
        {
          error: `Nie znaleziono listy wyników w HTML Flashscore dla: ${slug}/${teamId}`,
        },
        { status: 404 }
      );
    }

    const blocks = parseFeedBlocks(rawFeed);
    let currentCompetition = "";
    const matchEntries: {
      m: Record<string, string>;
      competition: string;
      competitionType: CompetitionType;
    }[] = [];

    for (const b of blocks) {
      if (b.ZA) {
        currentCompetition = b.ZA;
        continue;
      }

      if (
        !b.AA ||
        !b.AE ||
        !b.AF ||
        b.AG === undefined ||
        b.AH === undefined
      ) {
        continue;
      }

      const competitionType = classifyCompetition(currentCompetition);
      if (competitionType === "friendly") continue;

      const competition = currentCompetition.includes(":")
        ? currentCompetition.split(":")[1].trim()
        : currentCompetition;

      matchEntries.push({ m: b, competition, competitionType });
      if (matchEntries.length >= 30) break;
    }

    matchEntries.reverse();

    const matches: MatchStat[] = await Promise.all(
      matchEntries.map(async ({ m, competition, competitionType }) => {
        const matchId = m.AA;
        const isHome = m.PX === teamId;
        const opponent = isHome ? m.AF : m.AE;

        const goalsFor = parseInt(isHome ? m.AG : m.AH, 10) || 0;
        const goalsAgainst = parseInt(isHome ? m.AH : m.AG, 10) || 0;
        const result: "W" | "D" | "L" =
          goalsFor > goalsAgainst ? "W" : goalsFor === goalsAgainst ? "D" : "L";

        const statsRes = await fetch(`${FS_FEED_BASE}/df_st_1_${matchId}`, {
          headers: FS_HEADERS,
        });

        const s = statsRes.ok
          ? parseMatchStats(await statsRes.text(), isHome)
          : {};

        const timestamp = parseInt(m.AD || "0", 10);
        const date = timestamp
          ? new Date(timestamp * 1000).toISOString().slice(0, 10)
          : "";

        return {
          id: matchId,
          date,
          opponent,
          isHome,
          competition,
          competitionType,
          result,
          score: `${goalsFor}:${goalsAgainst}`,
          goals: goalsFor,

          // Top & Strzały
          xg: getStat(s, ["expected goals (xg)", "xg"]),
          xgot: getStat(s, [
            "xg on target (xgot)",
            "expected goals on target (xgot)",
          ]),
          possession: getStat(s, ["ball possession", "possession"]),
          shots: getStat(s, ["total shots", "goal attempts", "shots"]),
          shotsOnTarget: getStat(s, ["shots on target", "shots on goal"]),
          shotsOffTarget: getStat(s, ["shots off target", "shots off goal"]),
          blockedShots: getStat(s, ["blocked shots"]),shotsInsideBox: getStat(s, [
            "shots inside the box",
            "shots inside box",
          ]),
          shotsOutsideBox: getStat(s, [
            "shots outside the box",
            "shots outside box",
          ]),
          hitWoodwork: getStat(s, ["hit the woodwork", "hit woodwork"]),
          headedGoals: getStat(s, ["headed goals"]),

          // Atak
          bigChances: getStat(s, ["big chances"]),
          corners: getStat(s, ["corner kicks"]),
          touchesInOppBox: getStat(s, [
            "touches in opposition box",
            "touches in opponent's box",
          ]),
          accurateThroughBalls: getStat(s, [
            "accurate through passes",
            "through passes",
          ]),
          offsides: getStat(s, ["offsides"]),
          freeKicks: getStat(s, ["free kicks"]),

          // Podania
          passes: getPassesTotal(s, [
            "passes",
            "total passes",
            "completed passes",
          ]),
          passAccuracy: getStat(s, [
            "passes",
            "pass accuracy",
            "completed passes",
          ]),
          longBalls: getPassesTotal(s, ["long passes", "long balls"]),
          passesInFinalThird: getPassesTotal(s, [
            "passes in final third",
            "final third passes",
          ]),
          crosses: getPassesTotal(s, ["crosses"]),
          xa: getStat(s, ["expected assists (xa)"]),
          throwIns: getStat(s, ["throw-ins", "throw ins"]),

          // Obrona
          fouls: getStat(s, ["fouls"]),
          yellowCards: getStat(s, ["yellow cards"]),
          tackles: getPassesTotal(s, ["tackles", "total tackles"]),
          duelsWon: getStat(s, ["duels won"]),
          clearances: getStat(s, ["clearances"]),
          interceptions: getStat(s, ["interceptions"]),
          errorsLeadingToShot: getStat(s, ["errors leading to shot"]),
          errorsLeadingToGoal: getStat(s, ["errors leading to goal"]),

          // Statystyki bramkarza
          gkSaves: getStat(s, ["goalkeeper saves"]),
          xgotFaced: getStat(s, ["xgot faced"]),
          goalsPrevented: getStat(s, ["goals prevented"]),
          goalKicks: getStat(s, ["goal kicks"]),
        };
      })
    );

    cache.set(cacheKey, {
      matches,
      fixtures,
      expiresAt: Date.now() + 3600_000,
    });
    return NextResponse.json({ matches, fixtures });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || "Błąd podczas pobierania danych z Flashscore" },
      { status: 500 }
    );
  }
}