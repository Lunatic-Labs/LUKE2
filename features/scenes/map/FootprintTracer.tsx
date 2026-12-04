"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { CAMPUS_PLACES, type MapPoint } from "./buildings";

const BUILDINGS = CAMPUS_PLACES.filter((place) => place.kind === "building").sort(
  (a, b) => a.name.localeCompare(b.name),
);

type FootprintsById = Record<string, MapPoint[]>;

function initialFootprints(): FootprintsById {
  return Object.fromEntries(
    BUILDINGS.flatMap((building) =>
      building.map.footprint
        ? [[building.id, building.map.footprint]]
        : [],
    ),
  );
}

export function FootprintTracer() {
  const [footprints, setFootprints] = useState(initialFootprints);
  const [activeId, setActiveId] = useState(BUILDINGS[0]?.id ?? "");
  const [draft, setDraft] = useState<MapPoint[]>([]);
  const [status, setStatus] = useState("");

  const activeBuilding = BUILDINGS.find((building) => building.id === activeId);
  const exportText = useMemo(
    () =>
      JSON.stringify(
        Object.fromEntries(
          Object.entries(footprints).sort(([a], [b]) => a.localeCompare(b)),
        ),
        null,
        2,
      ),
    [footprints],
  );

  function addVertex(event: React.MouseEvent<SVGSVGElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    if (!bounds.width || !bounds.height) return;

    const x = Number(((event.clientX - bounds.left) / bounds.width).toFixed(5));
    const y = Number(((event.clientY - bounds.top) / bounds.height).toFixed(5));
    setDraft((points) => [...points, { x, y }]);
    setStatus("");
  }

  function saveOutline() {
    if (draft.length < 3 || !activeId) {
      setStatus("Add at least three vertices before saving.");
      return;
    }

    setFootprints((current) => ({ ...current, [activeId]: draft }));
    setStatus(`Saved ${activeBuilding?.name ?? activeId}.`);
  }

  function clearOutline() {
    setDraft([]);
    setFootprints((current) => {
      const next = { ...current };
      delete next[activeId];
      return next;
    });
    setStatus(`Removed the saved outline for ${activeBuilding?.name ?? activeId}.`);
  }

  async function copyExport() {
    if (!navigator.clipboard?.writeText) {
      setStatus("Clipboard access is unavailable. Select and copy the JSON below.");
      return;
    }

    try {
      await navigator.clipboard.writeText(exportText);
      setStatus("Saved footprints copied as JSON.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      setStatus(`Could not copy footprints: ${message}`);
    }
  }

  function changeBuilding(id: string) {
    setActiveId(id);
    setDraft(footprints[id] ?? []);
    setStatus("");
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-4 p-4 text-zinc-900">
      <header>
        <p className="text-sm font-semibold uppercase tracking-widest text-[var(--luke-purple)]">
          Map development tool
        </p>
        <h1 className="text-2xl font-bold">Trace building footprints</h1>
        <p className="mt-1 text-sm text-zinc-600">
          Choose a building, tap its outer corners in order, and save the outline.
          Use as few points as possible while following the roof edge.
        </p>
      </header>

      <label className="flex flex-col gap-1 font-medium">
        Building
        <select
          value={activeId}
          onChange={(event) => changeBuilding(event.target.value)}
          className="min-h-12 rounded-md border border-zinc-300 bg-white px-3"
        >
          {BUILDINGS.map((building) => (
            <option key={building.id} value={building.id}>
              {building.name}
              {footprints[building.id] ? " (traced)" : ""}
            </option>
          ))}
        </select>
      </label>

      <div className="overflow-hidden rounded-lg border border-zinc-300 bg-[#31522f]">
        <div className="relative aspect-[4663/4800] w-full">
          <Image
            src="/map/LUJustMap.jpg"
            alt="Campus map for tracing building footprints"
            fill
            sizes="(max-width: 1024px) 100vw, 1024px"
            priority
          />
          <svg
            aria-label="Tap the map to add outline vertices"
            role="application"
            viewBox="0 0 1 1"
            preserveAspectRatio="none"
            onClick={addVertex}
            className="absolute inset-0 h-full w-full touch-manipulation"
          >
            {Object.entries(footprints).map(([id, points]) => (
              <polygon
                key={id}
                points={points.map(({ x, y }) => `${x},${y}`).join(" ")}
                fill={id === activeId ? "rgba(255, 190, 0, 0.18)" : "rgba(0, 120, 255, 0.08)"}
                stroke={id === activeId ? "#f59e0b" : "#2563eb"}
                strokeWidth="0.002"
                pointerEvents="none"
              />
            ))}
            {draft.length >= 2 && (
              <polyline
                points={draft.map(({ x, y }) => `${x},${y}`).join(" ")}
                fill="none"
                stroke="#ff3b30"
                strokeWidth="0.003"
                pointerEvents="none"
              />
            )}
            {draft.map(({ x, y }, index) => (
              <circle
                key={`${x}-${y}-${index}`}
                cx={x}
                cy={y}
                r="0.004"
                fill="#ff3b30"
                stroke="white"
                strokeWidth="0.001"
                pointerEvents="none"
              />
            ))}
          </svg>
        </div>
      </div>

      <p className="text-sm text-zinc-600" aria-live="polite">
        {draft.length} draft points · {Object.keys(footprints).length} of {BUILDINGS.length} buildings saved
      </p>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setDraft((points) => points.slice(0, -1))}
          disabled={draft.length === 0}
          className="min-h-12 rounded-md border border-zinc-300 px-4 font-medium disabled:opacity-50"
        >
          Undo point
        </button>
        <button
          type="button"
          onClick={saveOutline}
          disabled={draft.length < 3}
          className="min-h-12 rounded-md bg-[var(--luke-purple)] px-4 font-medium text-white disabled:opacity-50"
        >
          Save outline
        </button>
        <button
          type="button"
          onClick={clearOutline}
          className="min-h-12 rounded-md border border-zinc-300 px-4 font-medium"
        >
          Clear outline
        </button>
        <button
          type="button"
          onClick={copyExport}
          disabled={Object.keys(footprints).length === 0}
          className="min-h-12 rounded-md border border-[var(--luke-purple)] px-4 font-medium text-[var(--luke-purple)] disabled:opacity-50"
        >
          Copy saved JSON
        </button>
      </div>

      {status && (
        <p role="status" className="text-sm font-medium text-zinc-700">
          {status}
        </p>
      )}

      <label className="flex flex-col gap-1 font-medium">
        Saved footprints by place id
        <textarea
          readOnly
          value={exportText}
          rows={8}
          onFocus={(event) => event.currentTarget.select()}
          className="w-full rounded-md border border-zinc-300 bg-zinc-50 p-3 font-mono text-xs"
        />
      </label>
      <p className="text-sm text-zinc-600">
        Add each exported polygon to that place&apos;s <code>map.footprint</code> in
        <code> features/scenes/map/data/places.json</code>. Traces stay in this page
        until copied; they are not written to the source file automatically.
      </p>
    </div>
  );
}
