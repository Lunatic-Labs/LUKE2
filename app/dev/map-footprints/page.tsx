import { notFound } from "next/navigation";
import { FootprintTracer } from "@/features/scenes/map/FootprintTracer";

export const dynamic = "force-dynamic";

export default function MapFootprintsPage() {
  if (process.env.NODE_ENV !== "development") notFound();

  return (
    <main className="min-h-screen bg-white">
      <FootprintTracer />
    </main>
  );
}
