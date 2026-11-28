import { NextRequest, NextResponse } from "next/server";

export interface LeagueTeamTile {
  id: string;
  slug: string;
  name: string;
  shortName: string;
  logo: string;
  color: string;
  league: string;
}

const cache = new Map<string, { data: LeagueTeamTile[]; expiresAt: number }>();

const LEAGUE_NAMES: Record<string, string> = {
  "england/premier-league": "Premier League",
  "spain/laliga": "La Liga",
  "italy/serie-a": "Serie A",
  "germany/bundesliga": "Bundesliga",
  "france/ligue-1": "Ligue 1",
  "poland/ekstraklasa": "Ekstraklasa",
  "netherlands/eredivisie": "Eredivisie",
  "portugal/liga-portugal": "Primeira Liga",
  "europe/champions-league": "Liga Mistrzów",
  "europe/europa-league": "Liga Europy",
};

function toSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export async function GET(request: NextRequest) {
  const path =
    request.nextUrl.searchParams.get("slug") || "england/premier-league";

  const cached = cache.get(path);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ teams: cached.data });
  }

  try {
    const res = await fetch(`https://www.flashscore.com/football/${path}/results/`, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      },
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `Flashscore zwrócił status ${res.status} dla ligi ${path}` },
        { status: res.status }
      );
    }

    const html = await res.text();
    const feedMatch = html.match(
      /initialFeeds\['results'\][\s\S]*?data:\s*`([^`]+)`/
    );
    const rawFeed = feedMatch?.[1] || "";

    const uniqueTeams = new Map<string, LeagueTeamTile>();
    const leagueLabel = LEAGUE_NAMES[path] || path;

    for (const block of rawFeed.split("~")) {
      const obj: Record<string, string> = {};
      for (const pair of block.split("¬")) {
        const idx = pair.indexOf("÷");
        if (idx > 0) obj[pair.slice(0, idx)] = pair.slice(idx + 1);
      }

      if (obj.PX && obj.AE && !uniqueTeams.has(obj.PX)) {
        uniqueTeams.set(obj.PX, {
          id: obj.PX,
          slug: obj.WU || toSlug(obj.AE),
          name: obj.AE,
          shortName: obj.AE,
          logo: obj.OA
            ? `https://static.flashscore.com/res/image/data/${obj.OA}`
            : "",
          color: "#2563eb",
          league: leagueLabel,
        });
      }

      if (obj.PY && obj.AF && !uniqueTeams.has(obj.PY)) {
        uniqueTeams.set(obj.PY, {
          id: obj.PY,
          slug: obj.WV || toSlug(obj.AF),
          name: obj.AF,
          shortName: obj.AF,
          logo: obj.OB
            ? `https://static.flashscore.com/res/image/data/${obj.OB}`
            : "",
          color: "#2563eb",
          league: leagueLabel,
        });
      }
    }

    const teams = Array.from(uniqueTeams.values()).sort((a, b) =>
      a.name.localeCompare(b.name)
    );

    cache.set(path, { data: teams, expiresAt: Date.now() + 24 * 3600_000 });
    return NextResponse.json({ teams });
  } catch {
    return NextResponse.json(
      { error: "Nie udało się pobrać drużyn z Flashscore" },
      { status: 500 }
    );
  }
}