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

export interface SuperbetMatchOdd {
  marketId: string;
  marketName: string;
  oddName: string;
  price: number;
  total?: number;
  hcp?: number;
}

const MATCH_MARKET_IDS = new Set([
  "547",    // Mecz (1X2)
  "531",    // Podwójna szansa
  "200734", // Liczba goli
  "544",    // Gospodarze - liczba goli
  "535",    // Goście - liczba goli
  "200735", // 1.połowa - liczba goli
  "200738", // 2.połowa - liczba goli
  "539",    // Obie drużyny strzelą
  "565",    // 1.połowa - obie drużyny strzelą
  "549",    // 2.połowa - obie drużyny strzelą
  "200751", // Obie drużyny strzelą w przynajmniej jednej połowie
  "200772", // Obie drużyny strzelą - 1.połowa/2.połowa
  "201501", // BTTS lub powyżej 2.5
  "201502", // BTTS lub powyżej 3.5
  "201503", // BTTS & powyżej 2.5
  "201504", // BTTS & powyżej 3.5
  "200571", // Liczba goli & obie drużyny strzelą
  "532",    // Mecz & obie drużyny strzelą (w tym wygrana bez straty gola)
  "557",    // Mecz & liczba goli
  "542",    // Podwójna szansa & liczba goli
  "533",    // Podwójna szansa & obie drużyny strzelą
  "200736", // Handicap
  "562",    // 1.połowa - 1X2
  "560",    // 2.połowa - 1X2
  "2365",   // 1. połowa/mecz
  "200748", // Wynik dowolnej połowy meczu
  "200809", // Gospodarze wygrają przynajmniej jedną połowę
  "200826", // Goście wygrają przynajmniej jedną połowę
  "2528",   // Gospodarze strzelą gola
  "2530",   // Goście strzelą gola
  "232509", // Gol w obu połowach
  "200741", // Dokładny wynik
  "704",    // Liczba rzutów rożnych
  "690",    // Liczba kartek
  "538",    // 1. gol
]);

function splitSuperbetMatchName(matchName: string): {
  homeTeam: string;
  awayTeam: string;
} {
  if (!matchName) return { homeTeam: "", awayTeam: "" };
  const byDot = matchName.split("·").map((s) => s.trim()).filter(Boolean);
  if (byDot.length >= 2) {
    return { homeTeam: byDot[0], awayTeam: byDot[1] };
  }
  const byDash = matchName.split(" - ").map((s) => s.trim()).filter(Boolean);
  if (byDash.length >= 2) {
    return { homeTeam: byDash[0], awayTeam: byDash[1] };
  }
  return { homeTeam: "", awayTeam: "" };
}

const TEAM_STOP_WORDS = new Set([
  "fc",
  "cf",
  "sc",
  "ac",
  "as",
  "ss",
  "cd",
  "ud",
  "rc",
  "rcd",
  "sd",
  "ks",
  "mks",
  "gks",
  "lks",
  "ts",
  "rk",
  "fk",
  "sk",
  "bk",
  "if",
  "ik",
  "sv",
  "vfb",
  "vfl",
  "tsv",
  "rb",
  "afc",
  "bsc",
  "fsv",
  "ksc",
  "club",
  "de",
  "la",
  "el",
  "los",
  "las",
]);

const GENERIC_PREFIX_WORDS = new Set([
  "real",
  "sporting",
  "athletic",
  "atletico",
  "united",
  "city",
  "inter",
  "olympique",
  "stade",
  "racing",
  "deportivo",
  "dynamo",
  "dinamo",
  "sparta",
  "slavia",
  "rapid",
  "union",
  "borussia",
  "eintracht",
  "fortuna",
  "hertha",
  "lokomotiv",
  "nacional",
  "central",
  "saint",
  "san",
]);

const CITY_SYNONYMS: Record<string, string> = {
  madryt: "madrid",
  monachium: "munich",
  lipsk: "leipzig",
  kolonia: "cologne",
  koln: "cologne",
  norymberga: "nuremberg",
  drezno: "dresden",
  brema: "bremen",
  moguncja: "mainz",
  rzym: "rome",
  roma: "rome",
  mediolan: "milan",
  milano: "milan",
  neapol: "napoli",
  naples: "napoli",
  turyn: "torino",
  turin: "torino",
  florencja: "fiorentina",
  wenecja: "venezia",
  venice: "venezia",
  genua: "genoa",
  sewilla: "sevilla",
  seville: "sevilla",
  lizbona: "lisbon",
  lisboa: "lisbon",
  ateny: "athens",
  praga: "prague",
  praha: "prague",
  wieden: "vienna",
  wien: "vienna",
  kopenhaga: "copenhagen",
  kobenhavn: "copenhagen",
  bruksela: "brussels",
  antwerpia: "antwerp",
  gandawa: "gent",
  ghent: "gent",
  brugia: "brugge",
  bruges: "brugge",
  bazylea: "basel",
  zurych: "zurich",
  genewa: "geneva",
  belgrad: "belgrade",
  bukareszt: "bucharest",
  kijow: "kyiv",
  warszawa: "warsaw",
  krakow: "cracow",
  utd: "united",
  st: "saint",
  ath: "athletic",
};

const RESERVE_MARKERS = new Set([
  "castilla",
  "ii",
  "b",
  "c",
  "u19",
  "u20",
  "u21",
  "u23",
  "kobiety",
  "women",
  "femenino",
  "am",
]);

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

function canonicalWords(str: string): string[] {
  return normalizeText(str)
    .split(" ")
    .filter(Boolean)
    .map((w) => CITY_SYNONYMS[w] ?? w);
}

function scoreTeamSide(sbSide: string, queryTeam: string): number {
  const sbWords = canonicalWords(sbSide).filter((w) => !TEAM_STOP_WORDS.has(w));
  const qWords = canonicalWords(queryTeam).filter((w) => !TEAM_STOP_WORDS.has(w));
  if (sbWords.length === 0 || qWords.length === 0) return 0;

  const sbFull = sbWords.join(" ");
  const qFull = qWords.join(" ");
  if (sbFull === qFull) return 100;

  // Kara za dopasowanie rezerw/drużyn młodzieżowych, jeśli zapytanie ich nie zawiera
  const sbHasReserve = sbWords.some((w) => RESERVE_MARKERS.has(w));
  const qHasReserve = qWords.some((w) => RESERVE_MARKERS.has(w));
  if (sbHasReserve !== qHasReserve) return 0;

  const sbSet = new Set(sbWords);
  const qDistinctive = qWords.filter(
    (w) => w.length >= 3 && !GENERIC_PREFIX_WORDS.has(w)
  );
  const sbDistinctive = sbWords.filter(
    (w) => w.length >= 3 && !GENERIC_PREFIX_WORDS.has(w)
  );

  // Jeśli obie strony mają słowa wyróżniające (np. "sociedad", "madrid", "bilbao"),
  // musi się zgadzać co najmniej jedno słowo wyróżniające!
  if (qDistinctive.length > 0 && sbDistinctive.length > 0) {
    const distinctiveHits = qDistinctive.filter((w) =>
      sbDistinctive.some(
        (sw) =>
          sw === w ||
          (w.length >= 5 && sw.length >= 5 && (sw.startsWith(w) || w.startsWith(sw)))
      )
    );
    if (distinctiveHits.length === 0) return 0;

    const totalHits = qWords.filter((w) => sbSet.has(w)).length;
    const ratio = totalHits / Math.max(qWords.length, sbWords.length);
    return Math.round(50 + distinctiveHits.length * 20 + ratio * 25);
  }

  // Gdy drużyna ma tylko jedno słowo ogólne (np. "Inter" vs "Inter")
  const exactHits = qWords.filter((w) => w.length >= 3 && sbSet.has(w)).length;
  if (exactHits === 0) return 0;
  return Math.round(40 + (exactHits / Math.max(qWords.length, sbWords.length)) * 40);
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

  const targetDateStr = dateParam ? dateParam.slice(0, 10) : "";

  let bestEvent: any = null;
  let bestScore = 0;

  for (const ev of events) {
    const name = String(ev.matchName || ev.event_name || "");
    const { homeTeam, awayTeam } = splitSuperbetMatchName(name);
    if (!homeTeam || !awayTeam) continue;

    // Sprawdź oba kierunki (A vs B oraz B vs A), bo w dashboardzie drużyny mogą być zamienione
    const directA = scoreTeamSide(homeTeam, teamA);
    const directB = scoreTeamSide(awayTeam, teamB);
    const directScore = directA >= 40 && directB >= 40 ? directA + directB + 5 : 0;

    const swapA = scoreTeamSide(homeTeam, teamB);
    const swapB = scoreTeamSide(awayTeam, teamA);
    const swapScore = swapA >= 40 && swapB >= 40 ? swapA + swapB : 0;

    let pairScore = Math.max(directScore, swapScore);
    if (pairScore === 0) continue;

    // Premia za zgodność daty meczu
    const evDate = String(ev.matchDate || ev.utcDate || "").slice(0, 10);
    if (targetDateStr && evDate === targetDateStr) {
      pairScore += 30;
    }

    if (pairScore > bestScore) {
      bestScore = pairScore;
      bestEvent = ev;
    }
  }

  if (!bestEvent) return null;
  return {
    matchId: String(bestEvent.eventId || bestEvent.event_id),
    matchName: String(bestEvent.matchName || bestEvent.event_name || ""),
  };
}

export async function GET(request: NextRequest) {
  const homeName = request.nextUrl.searchParams.get("homeName") || "";
  const awayName = request.nextUrl.searchParams.get("awayName") || "";
  const date = request.nextUrl.searchParams.get("date") || undefined;
  let matchId = request.nextUrl.searchParams.get("matchId") || "";

  if (!matchId && (!homeName || !awayName)) {
    return NextResponse.json({
      matchId: null,
      homeTeam: "",
      awayTeam: "",
      odds: [],
      matchOdds: [],
    });
  }

  try {
    let matchName = "";
    if (!matchId) {
      const found = await findSuperbetMatchId(homeName, awayName, date);
      if (!found) {
        return NextResponse.json({
          matchId: null,
          homeTeam: "",
          awayTeam: "",
          odds: [],
          matchOdds: [],
        });
      }
      matchId = found.matchId;
      matchName = found.matchName;
    }

    const { homeTeam, awayTeam } = splitSuperbetMatchName(matchName);

    const res = await fetch(
      `${BMB_BASE}/betbuilder/v2/getBetbuilderMarketsForMatch?match_id=${encodeURIComponent(
        matchId
      )}&lang=pl-PL&target=SB_PL`,
      { headers: SB_HEADERS, cache: "no-store" }
    );

    if (!res.ok) {
      return NextResponse.json({
        matchId,
        matchName,
        homeTeam,
        awayTeam,
        odds: [],
        matchOdds: [],
      });
    }

    const data = await res.json();
    const markets: any[] = Array.isArray(data?.markets) ? data.markets : [];
    const odds: SuperbetPlayerOdd[] = [];
    const matchOdds: SuperbetMatchOdd[] = [];

    for (const market of markets) {
      const marketId = String(market.id || "");
      const marketName = String(market.name || "");
      if (!Array.isArray(market.odds)) continue;

      // 1. Rynki meczowe (do dopasowania typów Flashscore)
      if (MATCH_MARKET_IDS.has(marketId)) {
        for (const odd of market.odds) {
          if (odd.status !== "ACTIVE") continue;
          const oddName = String(odd.name || "").trim();
          const price = Number(odd.price);
          if (!oddName || Number.isNaN(price)) continue;

          const totalRaw = odd.specifiers?.total;
          const hcpRaw = odd.specifiers?.hcp;
          const total =
            totalRaw !== undefined ? parseFloat(String(totalRaw)) : undefined;
          const hcp =
            hcpRaw !== undefined ? parseFloat(String(hcpRaw)) : undefined;

          matchOdds.push({
            marketId,
            marketName,
            oddName,
            price,
            ...(total !== undefined && !Number.isNaN(total) ? { total } : {}),
            ...(hcp !== undefined && !Number.isNaN(hcp) ? { hcp } : {}),
          });
        }
      }

      // 2. Rynki zawodników
      const mapping = resolveMarket(marketId, marketName);
      if (!mapping) continue;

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

    return NextResponse.json({
      matchId,
      matchName,
      homeTeam,
      awayTeam,
      odds,
      matchOdds,
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Błąd pobierania kursów Superbet";
    return NextResponse.json(
      { error: message, odds: [], matchOdds: [] },
      { status: 500 }
    );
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