"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowRight,
  Calendar,
  Loader2,
  Search,
  Star,
} from "lucide-react";
import type { DailyFixture } from "@/app/api/fixtures/route";

const DAY_OFFSETS = [-1, 0, 1, 2, 3, 4, 5];

// Domyślna kolejność ulubionych lig (dopasowanie po nazwie z Flashscore, bez wielkości liter)
const DEFAULT_FAVORITES = [
  "poland: ekstraklasa",
  "england: premier league",
  "spain: laliga",
  "europe: champions league",
  "europe: europa league",
  "europe: conference league",
  "italy: serie a",
  "germany: bundesliga",
  "france: ligue 1",
];

const STORAGE_KEY = "flashscore_favorite_leagues_v1";

function getDayLabel(
  offset: number,
  baseDate: Date | null
): { title: string; dateStr: string } {
  if (!baseDate) {
    if (offset === -1) return { title: "Wczoraj", dateStr: "—" };
    if (offset === 0) return { title: "Dzisiaj", dateStr: "—" };
    if (offset === 1) return { title: "Jutro", dateStr: "—" };
    return { title: `+${offset} dni`, dateStr: "—" };
  }

  const dt = new Date(baseDate);
  dt.setDate(dt.getDate() + offset);

  const dateStr = dt.toLocaleDateString("pl-PL", {
    day: "2-digit",
    month: "2-digit",
  });

  if (offset === -1) return { title: "Wczoraj", dateStr };
  if (offset === 0) return { title: "Dzisiaj", dateStr };
  if (offset === 1) return { title: "Jutro", dateStr };

  const weekday = dt.toLocaleDateString("pl-PL", { weekday: "short" });
  return {
    title: weekday.charAt(0).toUpperCase() + weekday.slice(1),
    dateStr,
  };
}

export default function FixturesHome() {
  const [dayOffset, setDayOffset] = useState<number>(0);
  const [fixtures, setFixtures] = useState<DailyFixture[]>([]);
  const [today, setToday] = useState<Date | null>(null);

  useEffect(() => {
    setToday(new Date());
  }, []);
  const [searchQuery, setSearchQuery] = useState("");
  const [favorites, setFavorites] = useState<string[]>(DEFAULT_FAVORITES);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Wczytaj zapisane ulubione ligi z localStorage
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) setFavorites(parsed);
      }
    } catch {
      // ignoruj błędy localStorage
    }
  }, []);

  const toggleFavorite = (competition: string) => {
    const normalized = competition.toLowerCase().trim();
    setFavorites((prev) => {
      const exists = prev.some((fav) => normalized.includes(fav));
      const next = exists
        ? prev.filter((fav) => !normalized.includes(fav))
        : [normalized, ...prev];
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignoruj błędy localStorage
      }
      return next;
    });
  };

  const getFavoriteIndex = (competition: string): number => {
    const normalized = competition.toLowerCase().trim();
    return favorites.findIndex((fav) => normalized.includes(fav));
  };

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);

    fetch(`/api/fixtures?dayOffset=${dayOffset}`)
      .then((res) => res.json())
      .then((data) => {
        if (cancelled) return;
        if (data.error) throw new Error(data.error);
        setFixtures(Array.isArray(data.fixtures) ? data.fixtures : []);
      })
      .catch((err) => {
        if (!cancelled) setError(err.message);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [dayOffset]);

  const filteredFixtures = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return fixtures;
    return fixtures.filter(
      (f) =>
        f.home.name.toLowerCase().includes(q) ||
        f.away.name.toLowerCase().includes(q) ||
        f.competition.toLowerCase().includes(q)
    );
  }, [fixtures, searchQuery]);

  const groupedByCompetition = useMemo(() => {
    const map = new Map<string, DailyFixture[]>();
    for (const f of filteredFixtures) {
      const list = map.get(f.competition) || [];
      list.push(f);
      map.set(f.competition, list);
    }

    return Array.from(map.entries()).sort(([compA], [compB]) => {
      const idxA = getFavoriteIndex(compA);
      const idxB = getFavoriteIndex(compB);
      const isFavA = idxA !== -1;
      const isFavB = idxB !== -1;

      if (isFavA && isFavB) return idxA - idxB;
      if (isFavA) return -1;
      if (isFavB) return 1;
      return 0; // zachowaj oryginalną kolejność Flashscore dla reszty lig
    });
  }, [filteredFixtures, favorites]);

  const buildDashboardUrl = (f: DailyFixture) => {
    const params = new URLSearchParams({
      matchId: f.id,
      homeId: f.home.id,
      homeSlug: f.home.slug,
      homeName: f.home.name,
      awayId: f.away.id,
      awaySlug: f.away.slug,
      awayName: f.away.name,
      comp: f.competition,
      compType: f.competitionType,
      date: f.date,
      time: f.time,
    });
    return `/dashboard?${params.toString()}`;
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 p-4 md:p-8">
      <div className="max-w-5xl mx-auto space-y-6">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-6">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight flex items-center gap-2">
              <Calendar className="text-blue-500" />
              Mecze dnia
            </h1>
            <p className="text-slate-400 text-sm mt-1">
              Ulubione ligi są przypięte na górze • Kliknij gwiazdkę, aby zmienić kolejność
            </p>
          </div>

          <Link
            href="/dashboard"
            className="inline-flex items-center gap-2 bg-slate-900 hover:bg-slate-800 border border-slate-700 px-4 py-2.5 rounded-xl text-sm font-medium transition self-start sm:self-auto"
          >
            <Activity className="w-4 h-4 text-blue-400" />
            Przejdź do dashboardu
          </Link>
        </header>

        {/* Pasek wyboru daty + szybki filtr */}
        <div className="sticky top-0 z-20 bg-slate-950/90 backdrop-blur py-3 flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-800/60">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 md:pb-0">
            {DAY_OFFSETS.map((offset) => {
                const { title, dateStr } = getDayLabel(offset, today);              const isActive = dayOffset === offset;
              return (
                <button
                  key={offset}
                  onClick={() => setDayOffset(offset)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-medium border transition shrink-0 flex flex-col items-center min-w-[74px] ${
                    isActive
                      ? "bg-blue-600 border-blue-500 text-white"
                      : "bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200 hover:border-slate-700"
                  }`}
                >
                  <span className="font-semibold">{title}</span>
                  <span className={isActive ? "text-blue-100" : "text-slate-500"}>
                    {dateStr}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Szukaj drużyny lub ligi..."
              className="w-full bg-slate-900 border border-slate-800 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
        </div>

        {isLoading && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 flex items-center justify-center gap-3 text-slate-400 text-sm">
            <Loader2 className="w-5 h-5 animate-spin text-blue-400" />
            Ładowanie wszystkich meczów z Flashscore...
          </div>
        )}

        {error && (
          <div className="bg-rose-950/50 border border-rose-800 text-rose-200 px-4 py-3 rounded-xl text-sm">
            {error}
          </div>
        )}

        {!isLoading && !error && groupedByCompetition.length === 0 && (
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-10 text-center text-slate-400 text-sm">
            Brak meczów pasujących do wybranej daty lub wyszukiwania.
          </div>
        )}

        {!isLoading && !error && (
          <div className="space-y-6">
            {groupedByCompetition.map(([competition, compFixtures]) => {
              const isFavorite = getFavoriteIndex(competition) !== -1;

              return (
                <section
                  key={competition}
                  className={`bg-slate-900 border rounded-2xl overflow-hidden ${
                    isFavorite ? "border-amber-500/40" : "border-slate-800"
                  }`}
                >
                  <div className="px-4 py-3 bg-slate-950/60 border-b border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <button
                        type="button"
                        onClick={() => toggleFavorite(competition)}
                        title={
                          isFavorite
                            ? "Odepnij z ulubionych"
                            : "Przypnij na górę listy"
                        }
                        className="p-1 rounded-lg hover:bg-slate-800 transition shrink-0"
                      >
                        <Star
                          className={`w-4 h-4 transition ${
                            isFavorite
                              ? "fill-amber-400 text-amber-400"
                              : "text-slate-600 hover:text-slate-300"
                          }`}
                        />
                      </button>
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200 truncate">
                        {competition}
                      </h2>
                    </div>
                    <span className="text-[11px] text-slate-500 shrink-0">
                      {compFixtures.length}
                    </span>
                  </div>

                  <div className="divide-y divide-slate-800/70">
                    {compFixtures.map((f) => (
                      <Link
                        key={f.id}
                        href={buildDashboardUrl(f)}
                        className="group px-4 py-3 hover:bg-slate-800/50 flex items-center justify-between gap-4 transition"
                      >
                        <div className="flex items-center gap-4 min-w-0 flex-1">
                          <div className="w-14 shrink-0 text-center">
                            {f.status === "live" ? (
                              <span className="text-xs font-bold text-rose-400 animate-pulse">
                                LIVE
                              </span>
                            ) : f.status === "finished" ? (
                              <span className="text-xs font-semibold text-slate-500">
                                KONIEC
                              </span>
                            ) : (
                              <span className="text-xs font-mono font-semibold text-blue-400">
                                {f.time}
                              </span>
                            )}
                          </div>

                          <div className="space-y-1 min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              {f.home.logo && (
                                <img
                                  src={f.home.logo}
                                  alt=""
                                  className="w-4 h-4 object-contain shrink-0"
                                />
                              )}
                              <span className="text-sm font-medium truncate">
                                {f.home.name}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              {f.away.logo && (
                                <img
                                  src={f.away.logo}
                                  alt=""
                                  className="w-4 h-4 object-contain shrink-0"
                                />
                              )}
                              <span className="text-sm font-medium text-slate-300 truncate">
                                {f.away.name}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-4 shrink-0">
                          {f.score && (
                            <span className="text-sm font-bold font-mono text-slate-200 bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-800">
                              {f.score}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 group-hover:translate-x-0.5 transition">
                            Analizuj
                            <ArrowRight className="w-4 h-4" />
                          </span>
                        </div>
                      </Link>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}