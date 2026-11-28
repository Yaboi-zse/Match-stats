import { NextRequest, NextResponse } from "next/server";

export interface TeamSearchResult {
  id: string;
  slug: string;
  name: string;
  country: string;
  logo: string;
}

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim();
  if (!query || query.length < 2) {
    return NextResponse.json(
      { error: "Wpisz co najmniej 2 znaki" },
      { status: 400 }
    );
  }

  try {
    const url = `https://s.livesport.services/api/v2/search?q=${encodeURIComponent(
      query
    )}&type-ids=2&sport-ids=1&project-id=2&project-type-id=1&lang-id=1`;

    const res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      },
    });

    if (!res.ok) {
      return NextResponse.json(
        { error: `Wyszukiwarka Flashscore zwróciła status ${res.status}` },
        { status: res.status }
      );
    }

    const data = await res.json();
    const teams: TeamSearchResult[] = (Array.isArray(data) ? data : [])
      .filter((item: any) => item.id && item.url)
      .slice(0, 10)
      .map((item: any) => ({
        id: String(item.id),
        slug: String(item.url),
        name: item.name,
        country: item.defaultCountryName || "",
        logo: item.images?.[0]?.path
          ? `https://static.flashscore.com/res/image/data/${item.images[0].path}`
          : "",
      }));

    return NextResponse.json({ teams });
  } catch {
    return NextResponse.json(
      { error: "Nie udało się połączyć z wyszukiwarką Flashscore" },
      { status: 500 }
    );
  }
}