import type {
  SuperbetMatchOdd,
  SuperbetPlayerOdd,
} from "@/app/api/superbet-odds/route";

export interface SuperbetTipLineOption {
  label: string;
  price: number;
  isPrimary: boolean;
}

export interface MatchedSuperbetTip {
  marketId: string;
  marketName: string;
  oddName: string;
  price: number;
  lines: SuperbetTipLineOption[];
}

const GENERIC_TEAM_WORDS = new Set([
  "fc",
  "sc",
  "ac",
  "as",
  "ss",
  "cf",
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
  "sporting",
  "athletic",
  "atletico",
  "real",
  "inter",
  "olympique",
  "stade",
  "racing",
  "deportivo",
  "calcio",
  "wanderers",
  "rovers",
  "albion",
  "hotspur",
  "town",
  "county",
  "athletic",
  "the",
  "de",
  "la",
  "el",
  "los",
  "las",
  "san",
  "saint",
]);

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/ß/g, "ss")
    .replace(/,/g, ".")
    .replace(/[^a-z0-9.:+\-\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function getTeamTokens(teamName: string, otherTeamName: string): string[] {
  const otherWords = new Set(normalize(otherTeamName).split(" ").filter(Boolean));
  const rawWords = normalize(teamName)
    .split(" ")
    .filter((w) => w.length >= 3);

  // Słowa unikalne dla danej drużyny (pomijamy słowa wspólne np. "manchester" przy derbach)
  const unique = rawWords.filter(
    (w) => !GENERIC_TEAM_WORDS.has(w) && !otherWords.has(w)
  );
  const base =
    unique.length > 0
      ? unique
      : rawWords.filter((w) => !otherWords.has(w));

  const tokens = new Set<string>();
  for (const w of base) {
    tokens.add(w);
    // Proste odmiany polskie (np. Barcelona -> Barcelony, Legia -> Legii, Villa -> Villi)
    if (w.length >= 5) {
      if (w.endsWith("ia") || w.endsWith("ja")) {
        tokens.add(w.slice(0, -2));
      } else if (/[aeoy]$/.test(w)) {
        tokens.add(w.slice(0, -1));
      }
    }
  }

  return Array.from(tokens).filter((t) => t.length >= 3);
}

function textMentionsTeam(normText: string, tokens: string[]): boolean {
  const words = normText.split(" ");
  return tokens.some((tok) =>
    words.some((w) => w === tok || (tok.length >= 4 && w.startsWith(tok)))
  );
}

function detectSide(
  normText: string,
  homeTeam: string,
  awayTeam: string
): "home" | "away" | "both" | null {
  const homeTokens = getTeamTokens(homeTeam, awayTeam);
  const awayTokens = getTeamTokens(awayTeam, homeTeam);

  const hasHomeName = textMentionsTeam(normText, homeTokens);
  const hasAwayName = textMentionsTeam(normText, awayTokens);

  const hasHomeRole =
    /\b(gospodarz\w*|hosts?|home team|home side|home win|wygrana gospodarz\w*|zwyciestwo gospodarz\w*)\b/.test(
      normText
    );
  const hasAwayRole =
    /\b(gosci\w*|visitors?|away team|away side|away win|wygrana gosci\w*|zwyciestwo gosci\w*)\b/.test(
      normText
    );

  const isHome = hasHomeName || hasHomeRole;
  const isAway = hasAwayName || hasAwayRole;

  if (isHome && isAway) return "both";
  if (isHome) return "home";
  if (isAway) return "away";
  return null;
}

function parseOverUnder(
  normText: string
): { dir: "over" | "under"; line: number } | null {
  // 1. Bezpośrednie: powyżej/poniżej/over/under X.5 lub X
  const direct = normText.match(
    /\b(powyzej|ponizej|over|under|wiecej niz|mniej niz|ponad|maksymalnie|co najwyzej)\s+(\d+(?:\.\d+)?)\b/
  );
  if (direct) {
    const kw = direct[1];
    const rawNum = parseFloat(direct[2]);
    if (!Number.isNaN(rawNum)) {
      const isOver =
        kw === "powyzej" || kw === "over" || kw === "wiecej niz" || kw === "ponad";
      // Jeśli liczba całkowita przy "ponad 2" / "maksymalnie 2"
      const line =
        Number.isInteger(rawNum) &&
        (kw === "maksymalnie" || kw === "co najwyzej")
          ? rawNum + 0.5
          : Number.isInteger(rawNum) && kw === "ponad"
          ? rawNum + 0.5
          : rawNum;
      return { dir: isOver ? "over" : "under", line };
    }
  }

  // 2. "co najmniej N goli / minimum N goli / at least N goals / N+ goals" -> over (N - 0.5)
  const atLeast = normText.match(
    /\b(?:co najmniej|przynajmniej|minimum|min\.?|at least)\s+(\d+)\s+(?:gol\w*|bramk\w*|rozn\w*|corner\w*|kartk\w*|card\w*)/
  );
  if (atLeast) {
    const n = parseInt(atLeast[1], 10);
    if (!Number.isNaN(n) && n >= 1) {
      return { dir: "over", line: n - 0.5 };
    }
  }

  const plusMatch = normText.match(
    /\b(\d+)\+\s*(?:gol\w*|bramk\w*|rozn\w*|corner\w*|kartk\w*|card\w*)/
  );
  if (plusMatch) {
    const n = parseInt(plusMatch[1], 10);
    if (!Number.isNaN(n) && n >= 1) {
      return { dir: "over", line: n - 0.5 };
    }
  }

  return null;
}

function selectNeighborLines(
  candidates: SuperbetMatchOdd[],
  primary: SuperbetMatchOdd,
  maxItems = 4
): SuperbetTipLineOption[] {
  const sorted = [...candidates].sort(
    (a, b) => (a.total ?? a.hcp ?? 0) - (b.total ?? b.hcp ?? 0)
  );
  const idx = sorted.findIndex(
    (c) => c.oddName === primary.oddName && c.price === primary.price
  );
  if (idx === -1) {
    return [{ label: primary.oddName, price: primary.price, isPrimary: true }];
  }

  // Wybierz sąsiednie linie wokół głównej (1-2 niżej, 1-2 wyżej)
  let start = Math.max(0, idx - 1);
  let end = Math.min(sorted.length, start + maxItems);
  if (end - start < maxItems) {
    start = Math.max(0, end - maxItems);
  }

  return sorted.slice(start, end).map((item) => ({
    label: item.oddName,
    price: item.price,
    isPrimary: item.oddName === primary.oddName && item.price === primary.price,
  }));
}

function buildResult(
  primary: SuperbetMatchOdd,
  related: SuperbetMatchOdd[]
): MatchedSuperbetTip {
  return {
    marketId: primary.marketId,
    marketName: primary.marketName,
    oddName: primary.oddName,
    price: primary.price,
    lines: related.map((o) => ({
      label: o.oddName,
      price: o.price,
      isPrimary: o.oddName === primary.oddName && o.price === primary.price,
    })),
  };
}

function findOverUnderOdd(
  marketOdds: SuperbetMatchOdd[],
  dir: "over" | "under",
  line: number
): { primary: SuperbetMatchOdd; sameDir: SuperbetMatchOdd[] } | null {
  const dirWord = dir === "over" ? "powyzej" : "ponizej";
  const sameDir = marketOdds.filter((o) =>
    normalize(o.oddName).includes(dirWord)
  );
  const primary = sameDir.find(
    (o) => o.total !== undefined && Math.abs(o.total - line) < 0.01
  );
  if (!primary) return null;
  return { primary, sameDir };
}

function oddMatchesTeamSide(
  oddName: string,
  side: "home" | "away" | "draw",
  homeTeam: string,
  awayTeam: string
): boolean {
  const normOdd = normalize(oddName);
  if (side === "draw") {
    return normOdd === "x" || normOdd.includes("remis");
  }
  if (side === "home" && normOdd === "1") return true;
  if (side === "away" && normOdd === "2") return true;

  const target = side === "home" ? homeTeam : awayTeam;
  const other = side === "home" ? awayTeam : homeTeam;
  const tokens = getTeamTokens(target, other);
  return textMentionsTeam(normOdd, tokens);
}

function matchClause(
  clause: string,
  homeTeam: string,
  awayTeam: string,
  matchOdds: SuperbetMatchOdd[],
  playerOdds: SuperbetPlayerOdd[],
  allowLooseTeamWin: boolean
): MatchedSuperbetTip | null {
  const norm = normalize(clause);
  if (!norm) return null;

  const byMarket = (id: string) => matchOdds.filter((o) => o.marketId === id);

  // Ignoruj Remis nie ma zakładu (DNB) — nie mylić z 1X/X2 lub 1X2
  const isDnb =
    norm.includes("remis nie ma zakladu") ||
    norm.includes("draw no bet") ||
    /\bdnb\b/.test(norm);
  if (isDnb) return null;

  const side = detectSide(norm, homeTeam, awayTeam);
  const ou = parseOverUnder(norm);

  const hasBtts =
    norm.includes("obie druzyny strzel") ||
    norm.includes("oba zespoly strzel") ||
    norm.includes("obie strzel") ||
    norm.includes("both teams to score") ||
    norm.includes("both teams score") ||
    /\bbtts\b/.test(norm);

  const bttsNegated =
    norm.includes("nie strzel") ||
    norm.includes("btts nie") ||
    norm.includes("btts no") ||
    norm.includes("not to score") ||
    norm.includes("no btts");

  const hasCleanSheetWin =
    norm.includes("bez straty gola") ||
    norm.includes("bez straty bramki") ||
    norm.includes("do zera") ||
    norm.includes("win to nil") ||
    norm.includes("to nil") ||
    (norm.includes("czyste konto") &&
      /(wygr|zwyciestw|win)/.test(norm));

  const hasFirstHalf =
    norm.includes("1. polow") ||
    norm.includes("1 polow") ||
    norm.includes("pierwszej polow") ||
    norm.includes("pierwsza polow") ||
    norm.includes("do przerwy") ||
    norm.includes("first half") ||
    norm.includes("1st half");

  const hasSecondHalf =
    norm.includes("2. polow") ||
    norm.includes("2 polow") ||
    norm.includes("drugiej polow") ||
    norm.includes("druga polow") ||
    norm.includes("second half") ||
    norm.includes("2nd half");

  const hasBothHalves =
    norm.includes("obu polow") ||
    norm.includes("kazdej polow") ||
    norm.includes("both halves");

  const hasOrDraw =
    norm.includes("lub remis") ||
    norm.includes("albo remis") ||
    norm.includes("or draw") ||
    norm.includes("podwojna szansa") ||
    norm.includes("double chance") ||
    norm.includes("nie przegr") ||
    /\b(1x|x2|12)\b/.test(norm);

  const hasDraw =
    /\b(remis\w*|draw|podzial punktow)\b/.test(norm) && !hasOrDraw;

  const hasWinWord =
    /\b(wygr\w*|zwyciestw\w*|pokon\w*|triumf\w*|win\w*|victory|beat)\b/.test(
      norm
    );

  const hasCorners = /\b(rozn\w*|corner\w*)\b/.test(norm);
  const hasCards = /\b(kartk\w*|kartek|card\w*|booked)\b/.test(norm);

  // 1. Wygrana bez straty gola / win to nil -> rynek 532 (Mecz & obie drużyny strzelą: <team> & nie)
  if (hasCleanSheetWin && (side === "home" || side === "away")) {
    const m = byMarket("532");
    const primary = m.find(
      (o) =>
        oddMatchesTeamSide(o.oddName, side, homeTeam, awayTeam) &&
        normalize(o.oddName).includes("nie")
    );
    if (primary) {
      const teamRelated = m.filter((o) =>
        oddMatchesTeamSide(o.oddName, side, homeTeam, awayTeam)
      );
      return buildResult(primary, teamRelated.length > 0 ? teamRelated : m);
    }
  }

  // 2. Podwójna szansa + liczba goli (rynek 542)
  if (hasOrDraw && ou && !hasCorners && !hasCards) {
    const dcKey = /\b1x\b/.test(norm)
      ? "1x"
      : /\bx2\b/.test(norm)
      ? "x2"
      : /\b12\b/.test(norm)
      ? "12"
      : side === "home"
      ? "1x"
      : side === "away"
      ? "x2"
      : null;
    if (dcKey) {
      const m = byMarket("542");
      const dirWord = ou.dir === "over" ? "powyzej" : "ponizej";
      const sameGroup = m.filter((o) => {
        const no = normalize(o.oddName);
        return no.startsWith(dcKey) && no.includes(dirWord);
      });
      const primary = sameGroup.find(
        (o) => o.total !== undefined && Math.abs(o.total - ou.line) < 0.01
      );
      if (primary) {
        return {
          marketId: primary.marketId,
          marketName: primary.marketName,
          oddName: primary.oddName,
          price: primary.price,
          lines: selectNeighborLines(sameGroup, primary, 4),
        };
      }
    }
  }

  // 3. Podwójna szansa + BTTS (rynek 533)
  if (hasOrDraw && hasBtts) {
    const dcKey = /\b1x\b/.test(norm)
      ? "1x"
      : /\bx2\b/.test(norm)
      ? "x2"
      : side === "home"
      ? "1x"
      : side === "away"
      ? "x2"
      : null;
    if (dcKey) {
      const m = byMarket("533");
      const yn = bttsNegated ? "nie" : "tak";
      const primary = m.find((o) => {
        const no = normalize(o.oddName);
        return no.startsWith(dcKey) && no.includes(yn);
      });
      if (primary) {
        const related = m.filter((o) => normalize(o.oddName).startsWith(dcKey));
        return buildResult(primary, related);
      }
    }
  }

  // 4. Mecz & BTTS (rynek 532)
  if (hasBtts && (hasWinWord || hasDraw) && !hasFirstHalf && !hasSecondHalf) {
    const targetSide: "home" | "away" | "draw" | null = hasDraw
      ? "draw"
      : side === "home" || side === "away"
      ? side
      : null;
    if (targetSide) {
      const m = byMarket("532");
      const yn = bttsNegated ? "nie" : "tak";
      const primary = m.find(
        (o) =>
          oddMatchesTeamSide(o.oddName, targetSide, homeTeam, awayTeam) &&
          normalize(o.oddName).includes(yn)
      );
      if (primary) {
        const related = m.filter((o) =>
          oddMatchesTeamSide(o.oddName, targetSide, homeTeam, awayTeam)
        );
        return buildResult(primary, related);
      }
    }
  }

  // 5. Mecz & liczba goli (rynek 557)
  if (
    ou &&
    !hasCorners &&
    !hasCards &&
    !hasFirstHalf &&
    !hasSecondHalf &&
    (hasWinWord || hasDraw)
  ) {
    const targetSide: "home" | "away" | "draw" | null = hasDraw
      ? "draw"
      : side === "home" || side === "away"
      ? side
      : null;
    if (targetSide) {
      const m = byMarket("557");
      const dirWord = ou.dir === "over" ? "powyzej" : "ponizej";
      const sameGroup = m.filter(
        (o) =>
          oddMatchesTeamSide(o.oddName, targetSide, homeTeam, awayTeam) &&
          normalize(o.oddName).includes(dirWord)
      );
      const primary = sameGroup.find(
        (o) => o.total !== undefined && Math.abs(o.total - ou.line) < 0.01
      );
      if (primary) {
        return {
          marketId: primary.marketId,
          marketName: primary.marketName,
          oddName: primary.oddName,
          price: primary.price,
          lines: selectNeighborLines(sameGroup, primary, 4),
        };
      }
    }
  }

  // 6. BTTS lub/i powyżej X.5 gola
  if (hasBtts && ou && !hasFirstHalf && !hasSecondHalf) {
    const isOr = /\b(lub|albo|or)\b/.test(norm);
    if (isOr && ou.dir === "over" && (ou.line === 2.5 || ou.line === 3.5)) {
      const m = byMarket(ou.line === 2.5 ? "201501" : "201502");
      const primary = m.find((o) => normalize(o.oddName) === "tak");
      if (primary) return buildResult(primary, m);
    }
    const mCombo = byMarket("200571");
    const dirWord = ou.dir === "over" ? "powyzej" : "ponizej";
    const yn = bttsNegated ? "nie" : "tak";
    const sameGroup = mCombo.filter((o) => {
      const no = normalize(o.oddName);
      return no.includes(dirWord) && no.endsWith(yn);
    });
    const primary = sameGroup.find(
      (o) => o.total !== undefined && Math.abs(o.total - ou.line) < 0.01
    );
    if (primary) {
      return {
        marketId: primary.marketId,
        marketName: primary.marketName,
        oddName: primary.oddName,
        price: primary.price,
        lines: selectNeighborLines(sameGroup, primary, 4),
      };
    }
  }

  // 7. Rynki połówek: BTTS w 1./2. połowie, O/U goli w 1./2. połowie, gol w obu połowach, 1X2 w połowie
  if (hasBothHalves && !hasBtts && /(gol|bramk|score)/.test(norm)) {
    const m = byMarket("232509");
    const primary = m.find((o) => normalize(o.oddName) === "tak");
    if (primary) return buildResult(primary, m);
  }

  if (hasSecondHalf && hasBtts) {
    const m = byMarket("549");
    const primary = m.find(
      (o) => normalize(o.oddName) === (bttsNegated ? "nie" : "tak")
    );
    if (primary) return buildResult(primary, m);
  }

  if (hasFirstHalf && hasBtts) {
    const m = byMarket("565");
    const primary = m.find(
      (o) => normalize(o.oddName) === (bttsNegated ? "nie" : "tak")
    );
    if (primary) return buildResult(primary, m);
  }

  if (hasFirstHalf && ou && !hasCorners && !hasCards) {
    const found = findOverUnderOdd(byMarket("200735"), ou.dir, ou.line);
    if (found) {
      return {
        marketId: found.primary.marketId,
        marketName: found.primary.marketName,
        oddName: found.primary.oddName,
        price: found.primary.price,
        lines: selectNeighborLines(found.sameDir, found.primary, 4),
      };
    }
  }

  if (hasSecondHalf && ou && !hasCorners && !hasCards) {
    const found = findOverUnderOdd(byMarket("200738"), ou.dir, ou.line);
    if (found) {
      return {
        marketId: found.primary.marketId,
        marketName: found.primary.marketName,
        oddName: found.primary.oddName,
        price: found.primary.price,
        lines: selectNeighborLines(found.sameDir, found.primary, 4),
      };
    }
  }

  if ((hasFirstHalf || hasSecondHalf) && !ou && !hasBtts) {
    const m = byMarket(hasFirstHalf ? "562" : "560");
    const targetSide: "home" | "away" | "draw" | null = hasDraw
      ? "draw"
      : side === "home" || side === "away"
      ? side
      : null;
    if (targetSide) {
      const primary = m.find((o) =>
        oddMatchesTeamSide(o.oddName, targetSide, homeTeam, awayTeam)
      );
      if (primary) return buildResult(primary, m);
    }
  }

  // 8. Handicap (np. "-1.5", "handicap -1,5", "różnicą co najmniej 2 goli")
  const hcpMatch = norm.match(
    /(?:handicap\w*|hc|hcp)?\s*([+-]\d+\.5)\b/
  );
  const byTwoGoals =
    /(?:roznica\s+(?:co najmniej\s+|min\.?\s*)?2|by 2\+ goals|at least 2 goals)/.test(
      norm
    ) && hasWinWord;
  if ((hcpMatch || byTwoGoals) && (side === "home" || side === "away")) {
    const targetHcp = hcpMatch ? parseFloat(hcpMatch[1]) : -1.5;
    const m = byMarket("200736");
    const teamHcpOdds = m.filter((o) =>
      oddMatchesTeamSide(o.oddName, side, homeTeam, awayTeam)
    );
    const primary = teamHcpOdds.find((o) => {
      const mVal = o.oddName.match(/\(([+-]?\d+(?:\.\d+)?)\)/);
      if (!mVal) return false;
      return Math.abs(parseFloat(mVal[1]) - targetHcp) < 0.01;
    });
    if (primary) {
      return {
        marketId: primary.marketId,
        marketName: primary.marketName,
        oddName: primary.oddName,
        price: primary.price,
        lines: selectNeighborLines(teamHcpOdds, primary, 4),
      };
    }
  }

  // 9. Rzuty rożne O/U (rynek 704) i Kartki O/U (rynek 690)
  if (hasCorners && ou) {
    const found = findOverUnderOdd(byMarket("704"), ou.dir, ou.line);
    if (found) {
      return {
        marketId: found.primary.marketId,
        marketName: found.primary.marketName,
        oddName: found.primary.oddName,
        price: found.primary.price,
        lines: selectNeighborLines(found.sameDir, found.primary, 4),
      };
    }
  }

  if (hasCards && ou) {
    const found = findOverUnderOdd(byMarket("690"), ou.dir, ou.line);
    if (found) {
      return {
        marketId: found.primary.marketId,
        marketName: found.primary.marketName,
        oddName: found.primary.oddName,
        price: found.primary.price,
        lines: selectNeighborLines(found.sameDir, found.primary, 4),
      };
    }
  }

  // 10. Liczba goli drużyny (544 / 535) lub drużyna strzeli gola (2528 / 2530)
  if (
    (side === "home" || side === "away") &&
    ou &&
    !hasWinWord &&
    !hasDraw &&
    !hasOrDraw
  ) {
    const m = byMarket(side === "home" ? "544" : "535");
    const found = findOverUnderOdd(m, ou.dir, ou.line);
    if (found) {
      return {
        marketId: found.primary.marketId,
        marketName: found.primary.marketName,
        oddName: found.primary.oddName,
        price: found.primary.price,
        lines: selectNeighborLines(found.sameDir, found.primary, 4),
      };
    }
  }

  // 11. Ogólna liczba goli w meczu (rynek 200734)
  if (ou && !hasCorners && !hasCards) {
    const found = findOverUnderOdd(byMarket("200734"), ou.dir, ou.line);
    if (found) {
      return {
        marketId: found.primary.marketId,
        marketName: found.primary.marketName,
        oddName: found.primary.oddName,
        price: found.primary.price,
        lines: selectNeighborLines(found.sameDir, found.primary, 4),
      };
    }
  }

  // 12. Obie drużyny strzelą - cały mecz (rynek 539)
  if (hasBtts) {
    const m = byMarket("539");
    const primary = m.find(
      (o) => normalize(o.oddName) === (bttsNegated ? "nie" : "tak")
    );
    if (primary) return buildResult(primary, m);
  }

  // 13. Podwójna szansa (rynek 531)
  if (hasOrDraw) {
    const dcKey = /\b1x\b/.test(norm)
      ? "1x"
      : /\bx2\b/.test(norm)
      ? "x2"
      : /\b12\b/.test(norm)
      ? "12"
      : side === "home"
      ? "1x"
      : side === "away"
      ? "x2"
      : null;
    if (dcKey) {
      const m = byMarket("531");
      const primary = m.find((o) => normalize(o.oddName) === dcKey);
      if (primary) return buildResult(primary, m);
    }
  }

  // 14. Dokładny wynik (rynek 200741)
  const scoreMatch = norm.match(
    /(?:dokladny wynik|correct score|wynik\w*|rezultat\w*)\s+(\d)\s*[:\-]\s*(\d)/
  );
  if (scoreMatch) {
    const scoreStr = `${scoreMatch[1]}:${scoreMatch[2]}`;
    const m = byMarket("200741");
    const primary = m.find((o) => o.oddName === scoreStr);
    if (primary) return buildResult(primary, [primary]);
  }

  // 15. Typ na zawodnika (np. "Haaland strzeli gola", "Pino otrzyma kartkę")
  if (playerOdds.length > 0) {
    const wantedStat =
      /(kartk|card|booked)/.test(norm)
        ? "CARDS_TOTAL"
        : /(asyst|assist)/.test(norm)
        ? "ASSISTS_GOAL"
        : /(celn\w*\s+strzal|shot\w*\s+on\s+target)/.test(norm)
        ? "SHOTS_ON_TARGET"
        : /(strzal|shot)/.test(norm)
        ? "SHOTS_TOTAL"
        : /(strzeli|bramk|gol|score|anytime)/.test(norm)
        ? "GOALS"
        : null;

    if (wantedStat) {
      const statPool = playerOdds.filter((o) => o.statKey === wantedStat);
      const matchedPlayer = statPool.find((o) => {
        const parts = o.normalizedName.split(" ").filter((w) => w.length >= 4);
        const surname = parts[parts.length - 1];
        return surname && norm.includes(surname);
      });
      if (matchedPlayer) {
        const wantedLine = ou?.line ?? 0.5;
        const playerSameStat = statPool
          .filter((o) => o.normalizedName === matchedPlayer.normalizedName)
          .sort((a, b) => a.line - b.line);
        const primaryOdd =
          playerSameStat.find((o) => Math.abs(o.line - wantedLine) < 0.01) ??
          playerSameStat[0];
        if (primaryOdd) {
          const statLabelMap: Record<string, string> = {
            GOALS: "Zawodnik strzeli gola",
            CARDS_TOTAL: "Zawodnik otrzyma kartkę",
            ASSISTS_GOAL: "Zawodnik zaliczy asystę",
            SHOTS_ON_TARGET: "Celne strzały zawodnika",
            SHOTS_TOTAL: "Strzały zawodnika",
          };
          return {
            marketId: `player:${wantedStat}`,
            marketName: `${statLabelMap[wantedStat] || wantedStat} (${primaryOdd.playerName})`,
            oddName: `powyżej ${primaryOdd.line}`,
            price: primaryOdd.price,
            lines: playerSameStat.slice(0, 4).map((o) => ({
              label: `powyżej ${o.line}`,
              price: o.price,
              isPrimary: o.line === primaryOdd.line,
            })),
          };
        }
      }
    }
  }

  // 16. Wynik meczu 1X2 (rynek 547)
  if (hasDraw) {
    const m = byMarket("547");
    const primary = m.find((o) => normalize(o.oddName) === "x");
    if (primary) return buildResult(primary, m);
  }

  if (
    (side === "home" || side === "away") &&
    (hasWinWord || allowLooseTeamWin)
  ) {
    const m = byMarket("547");
    const targetOdd = side === "home" ? "1" : "2";
    const primary = m.find((o) => normalize(o.oddName) === targetOdd);
    if (primary) return buildResult(primary, m);
  }

  return null;
}

function extractBettingClause(bettingTip: string): string | null {
  const patterns = [
    /(?:typ(?:owanie)?\s+na|postawić\s+na|rozważyć\s+(?:typ\s+na\s+)?|zagrać\s+(?:na\s+)?|wskazujemy\s+na|proponujemy)\s+([^.!?]+)/i,
    /(?:backing|bet\s+on|tip\s+is|take|go\s+with|back)\s+([^.!?]+)/i,
  ];
  for (const re of patterns) {
    const m = bettingTip.match(re);
    if (m?.[1]) return m[1].trim();
  }
  return null;
}

export function matchFlashscoreTipToSuperbet(params: {
  highlightedTip?: string | null;
  bettingTip?: string | null;
  homeTeam: string;
  awayTeam: string;
  matchOdds: SuperbetMatchOdd[];
  playerOdds: SuperbetPlayerOdd[];
}): MatchedSuperbetTip | null {
  const {
    highlightedTip,
    bettingTip,
    homeTeam,
    awayTeam,
    matchOdds,
    playerOdds,
  } = params;

  if (matchOdds.length === 0 && playerOdds.length === 0) return null;

  // 1. Najpierw dopasuj pogrubiony typ (highlightedTip)
  if (highlightedTip) {
    const direct = matchClause(
      highlightedTip,
      homeTeam,
      awayTeam,
      matchOdds,
      playerOdds,
      true
    );
    if (direct) return direct;
  }

  // 2. Fallback: wytnij frazę typu z całego akapitu bettingTip
  if (bettingTip) {
    const clause = extractBettingClause(bettingTip);
    if (clause) {
      const fromClause = matchClause(
        clause,
        homeTeam,
        awayTeam,
        matchOdds,
        playerOdds,
        false
      );
      if (fromClause) return fromClause;
    }
  }

  return null;
}
