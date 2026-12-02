import { NextRequest, NextResponse } from "next/server";
import {
  PLAYER_STAT_CATEGORIES,
  type PlayerAverageProfile,
  type PlayerMatchMeta,
  type PlayerPositionGroup,
} from "@/data/playerStats";

const GQL_BASE = "https://3.ds.lsapp.eu/pq_graphql";
const GQL_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Referer: "https://www.flashscore.pl/",
  Origin: "https://www.flashscore.pl",
  Accept: "application/json",
};

const ALL_STAT_DEFS = Object.values(PLAYER_STAT_CATEGORIES).flatMap(
  (c) => c.stats
);
const WANTED_STAT_KEYS = new Set([
  ...ALL_STAT_DEFS.map((d) => d.key),
  "MATCH_MINUTES_PLAYED",
  "GOALS",
  "ASSISTS_GOAL",
  "CARDS_YELLOW",
  "CARDS_RED",
]);
interface LineupPlayerRaw {
  id: string;
  name: string;
  number?: string;
  isGoalkeeper: boolean;
  position?: PlayerPositionGroup;
  isStarter: boolean;
}

interface MatchLineupData {
  matchId: string;
  providerId: number;
  players: LineupPlayerRaw[];
  starterIds: Set<string>;
  playedIds: Set<string>;
  positions: Map<string, PlayerPositionGroup>;
}

function extractFormationPositions(
  lineup: any
): Map<string, PlayerPositionGroup> {
  const map = new Map<string, PlayerPositionGroup>();
  const rows: any[] = lineup?.formation?.lines?.[0]?.rows || [];
  if (rows.length === 0) return map;

  const sorted = [...rows].sort((a, b) => (a.sortKey ?? 0) - (b.sortKey ?? 0));
  const lastIdx = sorted.length - 1;

  sorted.forEach((row, idx) => {
    let pos: PlayerPositionGroup;
    if (idx === 0) pos = "GK";
    else if (idx === 1) pos = "DEF";
    else if (idx === lastIdx) pos = "FWD";
    else pos = "MID";

    for (const pid of row.playerIds || []) {
      map.set(String(pid), pos);
    }
  });

  return map;
}

async function fetchMatchLineup(
  matchId: string,
  side: "home" | "away"
): Promise<MatchLineupData | null> {
  try {
    const res = await fetch(
      `${GQL_BASE}?_hash=dlie2&eventId=${encodeURIComponent(matchId)}&projectId=3`,
      { headers: GQL_HEADERS, cache: "no-store" }
    );
    if (!res.ok) return null;

    const json = await res.json();
    const event = json?.data?.findEventById;
    if (!event) return null;

    const providerId: number = event?.updateFeedProviderId?.id ?? 7;
    const targetSide = side.toUpperCase();

    const participant = (event.eventParticipants || []).find(
      (p: any) => p?.type?.side === targetSide
    );
    const lineup = participant?.lineup;
    if (!lineup || !Array.isArray(lineup.players)) return null;

    const startersGroup = (lineup.groups || []).find(
      (g: any) => g.groupType === "STARTERS"
    );
    const starterIds = new Set<string>(startersGroup?.playerIds || []);

    const subInIds = new Set<string>(
      (lineup.usedSubstitutions || []).map((s: any) => s.playerId)
    );

    const playedIds = new Set<string>([...starterIds, ...subInIds]);
    const positions = extractFormationPositions(lineup);

    const players: LineupPlayerRaw[] = lineup.players.map((p: any) => {
      const id = String(p.participantId || p.id);
      const roles: any[] = Array.isArray(p.playerRoles) ? p.playerRoles : [];
      const isGoalkeeper =
        positions.get(id) === "GK" ||
        roles.some(
          (r) =>
            r?.suffix === "(B)" ||
            r?.suffix === "(G)" ||
            String(r?.title || "").toLowerCase().includes("bramkarz")
        );

      const position: PlayerPositionGroup | undefined = isGoalkeeper
        ? "GK"
        : positions.get(id);

      if (position) positions.set(id, position);

      return {
        id,
        name: p.listName || p.fieldName || id,
        number: p.number ? String(p.number) : undefined,
        isGoalkeeper,
        position,
        isStarter: starterIds.has(id),
      };
    });

    players.sort((a, b) => Number(b.isStarter) - Number(a.isStarter));

    return { matchId, providerId, players, starterIds, playedIds, positions };
  } catch {
    return null;
  }
}

async function fetchPlayerMatchStats(
  matchId: string,
  playerId: string,
  providerId: number
): Promise<Record<string, number> | null> {
  try {
    const res = await fetch(
      `${GQL_BASE}?_hash=epmsdp&eventId=${encodeURIComponent(
        matchId
      )}&playerId=${encodeURIComponent(playerId)}&providerId=${providerId}`,
      { headers: GQL_HEADERS, cache: "no-store" }
    );
    if (!res.ok) return null;

    const json = await res.json();
    const entries: any[] =
      json?.data?.findEventPMSById?.stats?.entries || [];
    if (entries.length === 0) return null;

    const stats: Record<string, number> = {};
    for (const entry of entries) {
      const typeId = entry?.typeId;
      if (!typeId || !WANTED_STAT_KEYS.has(typeId)) continue;

      const raw = entry?.rawValue ?? entry?.value;
      const num = parseFloat(String(raw));
      if (!Number.isNaN(num)) {
        stats[typeId] = num;
      }
    }
    const goals = stats.GOALS ?? 0;
    const assists = stats.ASSISTS_GOAL ?? 0;
    const yellow = stats.CARDS_YELLOW ?? 0;
    const red = stats.CARDS_RED ?? 0;

    stats.GOALS_OR_ASSISTS = goals + assists;
    stats.GOALS_AND_ASSISTS = goals >= 1 && assists >= 1 ? 1 : 0;
    stats.CARDS_TOTAL = yellow + red;

    return stats;
  } catch {
    return null;
  }
}

async function runWithConcurrency<T>(
  tasks: (() => Promise<T>)[],
  limit = 15
): Promise<T[]> {
  const results: T[] = new Array(tasks.length);
  let nextIdx = 0;

  async function worker() {
    while (nextIdx < tasks.length) {
      const idx = nextIdx++;
      results[idx] = await tasks[idx]();
    }
  }

  await Promise.all(
    Array.from({ length: Math.min(limit, tasks.length) }, () => worker())
  );
  return results;
}

export async function GET(request: NextRequest) {
  const matchIdsParam = request.nextUrl.searchParams.get("matchIds") || "";
  const sidesParam = request.nextUrl.searchParams.get("sides") || "";
  const rosterMatchId =
    request.nextUrl.searchParams.get("rosterMatchId")?.trim() || "";
  const rosterSideParam =
    request.nextUrl.searchParams.get("rosterSide")?.trim() || "home";
  const rosterSide: "home" | "away" =
    rosterSideParam === "away" ? "away" : "home";

  const matchIds = matchIdsParam.split(",").filter(Boolean).slice(-15);
  const sides = sidesParam.split(",").slice(-matchIds.length);
  const matchStatsByPlayer = new Map<
    string,
    Record<string, Record<string, number>>
  >();
  const matchMetaByPlayer = new Map<
    string,
    Record<string, PlayerMatchMeta>
  >();

  if (matchIds.length === 0) {
    return NextResponse.json({ players: [] });
  }

  try {
    const lineups = (
      await Promise.all(
        matchIds.map((id, i) =>
          fetchMatchLineup(id, sides[i] === "away" ? "away" : "home")
        )
      )
    ).filter((x): x is MatchLineupData => x !== null);

    if (lineups.length === 0) {
      return NextResponse.json({ players: [] });
    }

    // Skład bazowy z najnowszego meczu drużyny (nawet jeśli filtr Dom/Wyjazd go wyklucza)
    let latestLineup = lineups[lineups.length - 1];
    if (rosterMatchId) {
      const existingRoster = lineups.find((m) => m.matchId === rosterMatchId);
      if (existingRoster) {
        latestLineup = existingRoster;
      } else {
        const fetchedRoster = await fetchMatchLineup(rosterMatchId, rosterSide);
        if (fetchedRoster) latestLineup = fetchedRoster;
      }
    }

    // Zbierz pozycje ze wszystkich pobranych meczów (nowszy mecz nadpisuje starszy)
    const knownPositions = new Map<string, PlayerPositionGroup>();
    for (const m of lineups) {
      for (const [pid, pos] of m.positions.entries()) {
        knownPositions.set(pid, pos);
      }
    }
    for (const [pid, pos] of latestLineup.positions.entries()) {
      knownPositions.set(pid, pos);
    }

    const jobs: {
      playerId: string;
      matchId: string;
      providerId: number;
      isStarter: boolean;
    }[] = [];

    for (const player of latestLineup.players) {
      for (const m of lineups) {
        if (m.playedIds.has(player.id)) {
          jobs.push({
            playerId: player.id,
            matchId: m.matchId,
            providerId: m.providerId,
            isStarter: m.starterIds.has(player.id),
          });
        }
      }
    }

    const statsResults = await runWithConcurrency(
      jobs.map(
        (job) => () =>
          fetchPlayerMatchStats(job.matchId, job.playerId, job.providerId)
      ),
      15
    );

    const sumsByPlayer = new Map<string, Record<string, number>>();
    const countsByPlayer = new Map<string, Record<string, number>>();
    const matchesByPlayer = new Map<string, number>();

    jobs.forEach((job, idx) => {
      const stats = statsResults[idx];
      if (!stats) return;

      const playerMatchMap = matchStatsByPlayer.get(job.playerId) || {};
      playerMatchMap[job.matchId] = stats;
      matchStatsByPlayer.set(job.playerId, playerMatchMap);

      const minutes =
        typeof stats.MATCH_MINUTES_PLAYED === "number"
          ? stats.MATCH_MINUTES_PLAYED
          : null;
      const hasRedCard = (stats.CARDS_RED ?? 0) > 0;
      const wasSubbedOff =
        job.isStarter &&
        minutes !== null &&
        minutes > 0 &&
        minutes <= 84 &&
        !hasRedCard;

      const playerMetaMap = matchMetaByPlayer.get(job.playerId) || {};
      playerMetaMap[job.matchId] = {
        isStarter: job.isStarter,
        minutes,
        wasSubbedOff,
      };
      matchMetaByPlayer.set(job.playerId, playerMetaMap);

      matchesByPlayer.set(
        job.playerId,
        (matchesByPlayer.get(job.playerId) || 0) + 1
      );

      const sums = sumsByPlayer.get(job.playerId) || {};
      const counts = countsByPlayer.get(job.playerId) || {};

      for (const [key, val] of Object.entries(stats)) {
        sums[key] = (sums[key] || 0) + val;
        counts[key] = (counts[key] || 0) + 1;
      }

      sumsByPlayer.set(job.playerId, sums);
      countsByPlayer.set(job.playerId, counts);
    });

    const players: PlayerAverageProfile[] = latestLineup.players.map((p) => {
      const sums = sumsByPlayer.get(p.id) || {};
      const counts = countsByPlayer.get(p.id) || {};
      const averages: Record<string, number | null> = {};

      for (const def of ALL_STAT_DEFS) {
        if (counts[def.key]) {
          const avg = sums[def.key] / counts[def.key];
          averages[def.key] = Number(avg.toFixed(def.decimals ?? 2));
        } else {
          averages[def.key] = null;
        }
      }

      const position = p.isGoalkeeper
        ? "GK"
        : p.position ?? knownPositions.get(p.id);

      return {
        id: p.id,
        name: p.name,
        number: p.number,
        isGoalkeeper: p.isGoalkeeper,
        position,
        isStarter: p.isStarter,
        matchesPlayed: matchesByPlayer.get(p.id) || 0,
        averages,
        matchStats: matchStatsByPlayer.get(p.id) || {},
        matchMeta: matchMetaByPlayer.get(p.id) || {},
      };
    });

    return NextResponse.json({ players });
  } catch (err: unknown) {
    const message =
      err instanceof Error
        ? err.message
        : "Nie udało się pobrać składów i statystyk zawodników";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}