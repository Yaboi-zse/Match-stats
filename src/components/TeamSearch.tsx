"use client";

import { useState } from "react";
import { Search, Loader2 } from "lucide-react";
import type { TeamSearchResult } from "@/app/api/teams/search/route";

interface Props {
  onSelectTeam: (team: TeamSearchResult) => Promise<void>;
  isLoadingStats: boolean;
}

export default function TeamSearch({ onSelectTeam, isLoadingStats }: Props) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TeamSearchResult[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) {
      setError("Wpisz min. 2 znaki (np. Real, Bayern, Milan).");
      return;
    }

    setError(null);
    setIsSearching(true);
    try {
      const res = await fetch(
        `/api/teams/search?q=${encodeURIComponent(query.trim())}`
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Błąd wyszukiwania");
      setResults(data.teams || []);
      if (!data.teams?.length) setError("Nie znaleziono drużyny.");
    } catch (err: any) {
      setError(err.message);
      setResults([]);
    } finally {
      setIsSearching(false);
    }
  };

  const handlePick = async (team: TeamSearchResult) => {
    setResults([]);
    setQuery("");
    await onSelectTeam(team);
  };

  return (
    <div className="relative w-full md:w-80">
      <form onSubmit={handleSearch} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"/>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Szukaj klubu lub ligi..."
            disabled={isLoadingStats}
            className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-9 pr-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <button
          type="submit"
          disabled={isSearching || isLoadingStats}
          className="bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 px-3 py-2 rounded-lg text-sm font-medium transition flex items-center gap-1.5"
        >
          {isSearching ? <Loader2 className="w-4 h-4 animate-spin"/> : "Szukaj"}
        </button>
      </form>

      {error && <p className="text-xs text-rose-400 mt-1.5">{error}</p>}

      {results.length > 0 && (
        <ul className="absolute z-20 mt-2 w-full bg-slate-900 border border-slate-700 rounded-xl shadow-xl overflow-hidden divide-y divide-slate-800">
          {results.map((team) => (
            <li key={team.id}>
              <button
                type="button"
                onClick={() => handlePick(team)}
                className="w-full flex items-center gap-3 px-3 py-2.5 text-left hover:bg-slate-800 transition text-sm"
              >
                {team.logo && (
                  <img
                    src={team.logo}
                    alt={team.name}
                    className="w-6 h-6 object-contain"
                  />
                )}
                <div className="min-w-0">
                  <p className="font-medium truncate">{team.name}</p>
                  <p className="text-xs text-slate-400">{team.country}</p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}