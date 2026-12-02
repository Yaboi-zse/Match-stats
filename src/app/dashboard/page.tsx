import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import StatsDashboard from "@/components/StatsDashboard";
import type {
  CompetitionType,
  MatchStat,
  TeamData,
  UpcomingMatch,
} from "@/data/mockStats";

interface PageProps {
  searchParams: Promise<Record<string, string | undefined>>;
}

export async function generateMetadata({
  searchParams,
}: PageProps): Promise<Metadata> {
  const { homeName, awayName, comp } = await searchParams;

  if (homeName && awayName) {
    return {
      title: `${homeName} vs ${awayName}${comp ? ` (${comp})` : ""} — Statystyki`,
    };
  }

  return {
    title: "Dashboard — Statystyki meczowe",
  };
}

async function getBaseUrl() {
  const h = await headers();
  const host = h.get("host") || "localhost:3000";
  const protocol = host.startsWith("localhost") ? "http" : "https";
  return `${protocol}://${host}`;
}

async function fetchTeamData(
  slug: string,
  teamId: string
): Promise<{ matches: MatchStat[]; fixtures: UpcomingMatch[] }> {
  try {
    const baseUrl = await getBaseUrl();
    const res = await fetch(
      `${baseUrl}/api/team-stats?slug=${encodeURIComponent(
        slug
      )}&teamId=${encodeURIComponent(teamId)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return { matches: [], fixtures: [] };
    const data = await res.json();
    return {
      matches: Array.isArray(data.matches) ? data.matches : [],
      fixtures: Array.isArray(data.fixtures) ? data.fixtures : [],
    };
  } catch {
    return { matches: [], fixtures: [] };
  }
}

async function DashboardContent({ searchParams }: PageProps) {
  await connection();
  const params = await searchParams;
  const {
    matchId,
    homeId,
    homeSlug,
    homeName,
    awayId,
    awaySlug,
    awayName,
    comp,
    compType,
    date,
    time,
  } = params;

  if (homeId && homeSlug && awayId && awaySlug) {
    const [homeData, awayData] = await Promise.all([
      fetchTeamData(homeSlug, homeId),
      fetchTeamData(awaySlug, awayId),
    ]);

    const homeTeam: TeamData = {
      id: homeId,
      name: homeName || homeSlug,
      league: comp || "Flashscore",
      color: "#2563eb",
      matches: homeData.matches,
      fixtures: homeData.fixtures,
    };

    const awayTeam: TeamData = {
      id: awayId,
      name: awayName || awaySlug,
      league: comp || "Flashscore",
      color: "#f59e0b",
      matches: awayData.matches,
      fixtures: awayData.fixtures,
    };

    const matchedFixture =
      homeData.fixtures.find(
        (f) => f.opponentId === awayId && (!date || f.date === date)
      ) ??
      homeData.fixtures.find((f) => f.opponentId === awayId) ??
      awayData.fixtures.find(
        (f) => f.opponentId === homeId && (!date || f.date === date)
      ) ??
      awayData.fixtures.find((f) => f.opponentId === homeId);

    const initialFixture: UpcomingMatch = {
      id: matchId || matchedFixture?.id || `${homeId}-${awayId}`,
      date: date || "",
      time: time || "",
      opponent: awayTeam.name,
      opponentId: awayId,
      opponentSlug: awaySlug,
      isHome: true,
      competition: comp || "",
      competitionType: (compType as CompetitionType) || "league",
    };

    return (
      <StatsDashboard
        initialTeams={[homeTeam, awayTeam]}
        initialComparedTeam={awayTeam}
        initialComparedFixture={initialFixture}
      />
    );
  }

  const [arsenal, barca] = await Promise.all([
    fetchTeamData("arsenal", "hA1Zm19f"),
    fetchTeamData("barcelona", "SKbpVP5K"),
  ]);

  const teams: TeamData[] = [
    {
      id: "hA1Zm19f",
      name: "Arsenal",
      league: "Premier League",
      color: "#ef4444",
      matches: arsenal.matches,
      fixtures: arsenal.fixtures,
    },
    {
      id: "SKbpVP5K",
      name: "FC Barcelona",
      league: "La Liga",
      color: "#2563eb",
      matches: barca.matches,
      fixtures: barca.fixtures,
    },
  ];

  return <StatsDashboard initialTeams={teams} />;
}

export default function DashboardPage({ searchParams }: PageProps) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-slate-400 flex items-center justify-center text-sm">
          Ładowanie statystyk meczowych...
        </div>
      }
    >
      <DashboardContent searchParams={searchParams} />
    </Suspense>
  );
}