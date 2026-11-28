"use client";

import { useState, useEffect } from "react";
import { ChevronDown, ChevronUp, Loader2, Trophy } from "lucide-react";
import type { LeagueTeamTile } from "@/app/api/league-teams/route";

const FEATURED_LEAGUES = [
  { slug: "england/premier-league", name: "Premier League", flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿" },
  { slug: "spain/laliga", name: "La Liga", flag: "🇪🇸" },
  { slug: "italy/serie-a", name: "Serie A", flag: "🇮🇹" },
  { slug: "germany/bundesliga", name: "Bundesliga", flag: "🇩🇪" },
  { slug: "france/ligue-1", name: "Ligue 1", flag: "🇫🇷" },
  { slug: "poland/ekstraklasa", name: "Ekstraklasa", flag: "🇵🇱" },
  { slug: "europe/champions-league", name: "Liga Mistrzów", flag: "🏆" },
  { slug: "europe/europa-league", name: "Liga Europy", flag: "🌍" },
  { slug: "netherlands/eredivisie", name: "Eredivisie", flag: "🇳🇱" },
  { slug: "portugal/liga-portugal", name: "Primeira Liga", flag: "🇵🇹" },
];

interface Props {
  selectedTeamId: string;
  isLoadingStats: boolean;
  onSelectTeam: (team: {
    id: string;
    slug: string;
    name: string;
    country: string;
    logo: string;
    color?: string;
  }) => Promise<void>;
}

export default function LeagueTeamPicker({
  selectedTeamId,
  isLoadingStats,
  onSelectTeam,
}: Props) {
  const [isOpen, setIsOpen] = useState(true);
  const [activeLeague, setActiveLeague] = useState<string>("england/premier-league");  const [teams, setTeams] = useState<LeagueTeamTile[]>([]);
  const [isLoadingLeague, setIsLoadingLeague] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    async function loadLeague() {
      setIsLoadingLeague(true);
      setError(null);
      try {
        const res = await fetch(`/api/league-teams?slug=${activeLeague}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Błąd ładowania ligi");
        if (!cancelled) setTeams(data.teams || []);
      } catch (err: any) {
        if (!cancelled) {
          setError(err.message);
          setTeams([]);
        }
      } finally {
        if (!cancelled) setIsLoadingLeague(false);
      }
    }

    loadLeague();
    return () => {
      cancelled = true;
    };
  }, [activeLeague]);

    const handlePick = async (team: LeagueTeamTile) => {
     await onSelectTeam({
      id: team.id,
      slug: team.slug,
      name: team.name,
      country: team.league,
      logo: team.logo,
      color: team.color,
    });
     setIsOpen(false);
  };

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden">
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="w-full px-5 py-4 flex items-center justify-between hover:bg-slate-800/40 transition"
      >
        <span className="font-semibold text-sm flex items-center gap-2">
          <Trophy className="w-4 h-4 text-amber-400" />
          Wybierz ligę i drużynę
        </span>
        <span className="text-xs text-slate-400 flex items-center gap-1">
          {isOpen ? "Zwiń" : "Rozwiń"}
          {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {isOpen && (
        <div className="px-5 pb-5 space-y-5 border-t border-slate-800 pt-4">
          {/* Kafelki lig */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2.5">
            {FEATURED_LEAGUES.map((league) => {
              const isActive = activeLeague === league.slug;
              return (
                <button
                  key={league.slug}
                  type="button"
                  onClick={() => setActiveLeague(league.slug)}
                  className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left text-xs font-medium transition ${
                    isActive
                      ? "bg-blue-600/20 border-blue-500 text-white ring-1 ring-blue-500"
                      : "bg-slate-950/60 border-slate-800 text-slate-300 hover:border-slate-600 hover:bg-slate-800/60"
                  }`}
                >
                  <span className="text-base leading-none">{league.flag}</span>
                  <span className="truncate">{league.name}</span>
                </button>
              );
            })}
          </div>

          {/* Kafelki drużyn w wybranej lidze */}
          {isLoadingLeague ? (
            <div className="py-8 flex items-center justify-center gap-2 text-sm text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-blue-400" />
              Ładowanie klubów...
            </div>
          ) : error ? (
            <p className="text-xs text-rose-400 py-4 text-center">{error}</p>
          ) : teams.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 text-center">
              Brak dostępnych klubów w ESPN dla tej ligi.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-3">
              {teams.map((team) => {
                const isSelected = selectedTeamId === team.id;
                return (
                  <button
                    key={team.id}
                    type="button"
                    disabled={isLoadingStats}
                    onClick={() => handlePick(team)}
                    className={`group flex flex-col items-center justify-center gap-2 p-3 rounded-xl border transition disabled:opacity-50 ${
                      isSelected
                        ? "bg-blue-950/60 border-blue-500 ring-1 ring-blue-500"
                        : "bg-slate-950/60 border-slate-800 hover:border-slate-600 hover:bg-slate-800/60"
                    }`}
                  >
                    {team.logo ? (
                      <img
                        src={team.logo}
                        alt={team.name}
                        className="w-10 h-10 object-contain group-hover:scale-110 transition-transform"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-slate-800 flex items-center justify-center text-xs font-bold">
                        {team.shortName.slice(0, 3)}
                      </div>
                    )}
                    <span className="text-xs font-medium text-center leading-tight line-clamp-2">
                      {team.shortName}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}