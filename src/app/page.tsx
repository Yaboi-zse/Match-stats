import FixturesHome from "@/components/FixturesHome";
import type { Metadata } from "next";


export const metadata: Metadata = {
  title: "Mecze dnia — Terminarz i statystyki",
};

export default function HomePage() {
  return <FixturesHome />;
}