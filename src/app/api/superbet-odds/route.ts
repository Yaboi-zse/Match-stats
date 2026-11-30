import { NextRequest, NextResponse } from "next/server";

const OFFER_BASE = "https://production-superbet-offer-pl.freetls.fastly.net";
const BMB_BASE = "https://production-superbet-bmb.freetls.fastly.net";

const SB_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Referer: "https://superbet.pl/",
  Origin: "https://superbet.pl",
  Accept: "application/json",
};

// Mapowanie ID rynków Superbet -> Twoje klucze statystyk z Flashscore
const MARKET_TO_STAT_KEY: Record<string, string> = {
  "236218": "SHOTS_TOTAL",
  "236220": "SHOTS_ON_TARGET",
  "236216": "FOULS_COMMITTED",
  "238449": "FOULS_SUFFERED",
  "236224": "OFFSIDES",
  "238481": "SHOTS_HEAD",
};

function resolveStatKey(marketId: string, marketName: string): string | null {
  if (MARKET_TO_STAT_KEY[marketId]) return MARKET_TO_STAT_KEY[marketId];

  const name = normalizeText(marketName);
  if (!name.includes("zawodnik")) return null;

  if (name.includes("strzalow spoza pola karnego") && !name.includes("celnych")) {
    return "SHOTS_BOX_OUT";
  }
  if (name.includes("strzalow glowa") && !name.includes("celnych")) {
    return "SHOTS_HEAD";
  }
  if (name.includes("celnych strzalow") && !name.includes("noga") && !name.includes("glowa") && !name.includes("spoza")) {
    return "SHOTS_ON_TARGET";
  }
  if (name.includes("liczba strzalow") && !name.includes("noga") && !name.includes("glowa") && !name.includes("spoza") && !name.includes("celnych")) {
    return "SHOTS_TOTAL";
  }
  if (name.includes("popelnionych fauli")) return "FOULS_COMMITTED";
  if (name.includes("fauli na zawodniku")) return "FOULS_SUFFERED";
  if (name.includes("spalonych")) return "OFFSIDES";
  if (name.includes("odbiorow")) return "TACKLES_WON";
  if (name.includes("celnych podan") || name.includes("udanych podan")) return "PASSES_ACCURATE";
  if (name.includes("obron")) return "SAVES_TOTAL";

  return null;
}

export interface SuperbetPlayerOdd {
  playerName: string;
  normalizedName: string;
  statKey: string;
  line: number;
  price: number;
}

function normalizeText(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/ß/g, "ss")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function teamMatches(eventName: string, teamName: string): boolean {
  const ev = normalizeText(eventName);
  const words = normalizeText(teamName)
    .split(" ")
    .filter((w) => w.length >= 3 && !["fc", "ks", "mks", "gks", "ts", "rk", "ac", "sc"].includes(w));
  if (words.length === 0) return false;
  return words.some((w) => ev.includes(w));
}

async function findSuperbetMatchId(
  teamA: string,
  teamB: string,
  dateParam?: string
): Promise<{ matchId: string; matchName: string } | null> {
  const baseDate = dateParam ? new Date(dateParam) : new Date();
  const start = new Date(baseDate);
  start.setDate(start.getDate() - 1);
  const end = new Date(baseDate);
  end.setDate(end.getDate() + 5);

  const fmt = (d: Date, time: string) =>
    `${d.toISOString().slice(0, 10)}+${time}`;

  const url = `${OFFER_BASE}/v2/pl-PL/events/by-date?offerState=prematch&startDate=${fmt(
    start,
    "00:00:00"
  )}&endDate=${fmt(end, "23:59:59")}&sportId=5`;

  const res = await fetch(url, { headers: SB_HEADERS, cache: "no-store" });
  if (!res.ok) return null;

  const json = await res.json();
  const events: any[] = Array.isArray(json?.data) ? json.data : [];

  const found = events.find((ev) => {
    const name = String(ev.matchName || ev.event_name || "");
    return teamMatches(name, teamA) && teamMatches(name, teamB);
  });

  if (!found) return null;
  return {
    matchId: String(found.eventId || found.event_id),
    matchName: String(found.matchName || found.event_name || ""),
  };
}

export async function GET(request: NextRequest) {
  const homeName = request.nextUrl.searchParams.get("homeName") || "";
  const awayName = request.nextUrl.searchParams.get("awayName") || "";
  const date = request.nextUrl.searchParams.get("date") || undefined;
  let matchId = request.nextUrl.searchParams.get("matchId") || "";

  if (!matchId && (!homeName || !awayName)) {
    return NextResponse.json({ matchId: null, odds: [] });
  }

  try {
    let matchName = "";
    if (!matchId) {
      const found = await findSuperbetMatchId(homeName, awayName, date);
      if (!found) {
        return NextResponse.json({ matchId: null, odds: [] });
      }
      matchId = found.matchId;
      matchName = found.matchName;
    }

    const res = await fetch(
      `${BMB_BASE}/betbuilder/v2/getBetbuilderMarketsForMatch?match_id=${encodeURIComponent(
        matchId
      )}&lang=pl-PL&target=SB_PL`,
      { headers: SB_HEADERS, cache: "no-store" }
    );

    if (!res.ok) {
      return NextResponse.json({ matchId, matchName, odds: [] });
    }

    const data = await res.json();
    const markets: any[] = Array.isArray(data?.markets) ? data.markets : [];
    const odds: SuperbetPlayerOdd[] = [];

    for (const market of markets) {
      const mapping = resolveMarket(
        String(market.id || ""),
        String(market.name || "")
      );
      if (!mapping || !Array.isArray(market.odds)) continue;

      for (const odd of market.odds) {
        if (odd.status !== "ACTIVE") continue;

        const playerName = String(
          odd.specifiers?.player_name ||
            odd.specifiers?.player ||
            odd.rawSpecifiers?.player_name ||
            odd.rawSpecifiers?.player ||
            odd.name ||
            ""
        );

        const line =
          mapping.fixedLine !== undefined
            ? mapping.fixedLine
            : parseFloat(String(odd.specifiers?.total ?? ""));
        const price = Number(odd.price);

        if (!playerName || Number.isNaN(line) || Number.isNaN(price)) continue;

        odds.push({
          playerName,
          normalizedName: normalizeText(playerName),
          statKey: mapping.statKey,
          line,
          price,
        });
      }
    }

    return NextResponse.json({ matchId, matchName, odds });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Błąd pobierania kursów Superbet";
    return NextResponse.json({ error: message, odds: [] }, { status: 500 });
  }
}
interface MarketMapping {
  statKey: string;
  fixedLine?: number; // dla rynków bez specifiers.total (np. strzeli gola = 0.5)
}

const MARKET_ID_MAP: Record<string, MarketMapping> = {
  "236218": { statKey: "SHOTS_TOTAL" },
  "236220": { statKey: "SHOTS_ON_TARGET" },
  "236216": { statKey: "FOULS_COMMITTED" },
  "238449": { statKey: "FOULS_SUFFERED" },
  "236224": { statKey: "OFFSIDES" },
  "238481": { statKey: "SHOTS_HEAD" },
  "239621": { statKey: "ASSISTS_GOAL" },
  "236226": { statKey: "GOALS", fixedLine: 0.5 },
  "236244": { statKey: "GOALS", fixedLine: 1.5 },
  "236246": { statKey: "GOALS", fixedLine: 2.5 },
  "236230": { statKey: "GOALS_OR_ASSISTS", fixedLine: 0.5 },
  "236232": { statKey: "GOALS_AND_ASSISTS", fixedLine: 0.5 },
  "236240": { statKey: "CARDS_TOTAL", fixedLine: 0.5 },
  "236242": { statKey: "CARDS_RED", fixedLine: 0.5 },
};

function resolveMarket(
  marketId: string,
  marketName: string
): MarketMapping | null {
  if (MARKET_ID_MAP[marketId]) return MARKET_ID_MAP[marketId];

  const name = normalizeText(marketName);
  if (!name.includes("zawodnik")) return null;

  if (name.includes("strzalow spoza pola karnego") && !name.includes("celnych")) {
    return { statKey: "SHOTS_BOX_OUT" };
  }
  if (name.includes("strzalow glowa") && !name.includes("celnych")) {
    return { statKey: "SHOTS_HEAD" };
  }
  if (
    name.includes("celnych strzalow") &&
    !name.includes("noga") &&
    !name.includes("glowa") &&
    !name.includes("spoza")
  ) {
    return { statKey: "SHOTS_ON_TARGET" };
  }
  if (
    name.includes("liczba strzalow") &&
    !name.includes("noga") &&
    !name.includes("glowa") &&
    !name.includes("spoza") &&
    !name.includes("celnych")
  ) {
    return { statKey: "SHOTS_TOTAL" };
  }
  if (name.includes("popelnionych fauli")) return { statKey: "FOULS_COMMITTED" };
  if (name.includes("fauli na zawodniku")) return { statKey: "FOULS_SUFFERED" };
  if (name.includes("spalonych")) return { statKey: "OFFSIDES" };
  if (name.includes("liczba asyst")) return { statKey: "ASSISTS_GOAL" };
  if (name.includes("strzeli gola lub zaliczy asyste")) {
    return { statKey: "GOALS_OR_ASSISTS", fixedLine: 0.5 };
  }
  if (name.includes("strzeli gola") && name.includes("zaliczy asyste")) {
    return { statKey: "GOALS_AND_ASSISTS", fixedLine: 0.5 };
  }
  if (name.includes("otrzyma czerwona kartke")) {
    return { statKey: "CARDS_RED", fixedLine: 0.5 };
  }
  if (name.includes("otrzyma kartke")) {
    return { statKey: "CARDS_TOTAL", fixedLine: 0.5 };
  }

  return null;
}