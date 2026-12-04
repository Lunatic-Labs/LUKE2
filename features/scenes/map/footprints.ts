import type { CampusPlace, MapPoint } from "./buildings";

export const DEFAULT_FOOTPRINT_EDGE_BUFFER_PX = 24;
export const UNTRACED_PLACE_THRESHOLD = 0.035;

interface MapSize {
  width: number;
  height: number;
}

function isInsidePolygon(point: MapPoint, polygon: MapPoint[]): boolean {
  let inside = false;

  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const current = polygon[i];
    const previous = polygon[j];
    const crosses =
      current.y > point.y !== previous.y > point.y &&
      point.x <
        ((previous.x - current.x) * (point.y - current.y)) /
          (previous.y - current.y) +
          current.x;

    if (crosses) inside = !inside;
  }

  return inside;
}

function distanceToSegment(
  point: MapPoint,
  start: MapPoint,
  end: MapPoint,
  size: MapSize,
): number {
  const px = point.x * size.width;
  const py = point.y * size.height;
  const sx = start.x * size.width;
  const sy = start.y * size.height;
  const ex = end.x * size.width;
  const ey = end.y * size.height;
  const dx = ex - sx;
  const dy = ey - sy;
  const lengthSquared = dx * dx + dy * dy;
  const projection =
    lengthSquared === 0
      ? 0
      : Math.max(0, Math.min(1, ((px - sx) * dx + (py - sy) * dy) / lengthSquared));

  return Math.hypot(px - (sx + projection * dx), py - (sy + projection * dy));
}

function distanceToPolygon(
  point: MapPoint,
  polygon: MapPoint[],
  size: MapSize,
): number {
  let distance = Number.POSITIVE_INFINITY;

  for (let i = 0; i < polygon.length; i++) {
    distance = Math.min(
      distance,
      distanceToSegment(point, polygon[i], polygon[(i + 1) % polygon.length], size),
    );
  }

  return distance;
}

function markerDistance(place: CampusPlace, point: MapPoint): number {
  return Math.abs(place.map.x - point.x) + Math.abs(place.map.y - point.y);
}

/**
 * Selects traced footprints first, including a finger-sized edge target, then
 * falls back to a nearby marker only for places without traced geometry.
 */
export function findPlaceAtPoint(
  places: CampusPlace[],
  point: MapPoint,
  size: MapSize,
  edgeBufferPx = DEFAULT_FOOTPRINT_EDGE_BUFFER_PX,
  markerThreshold = UNTRACED_PLACE_THRESHOLD,
): CampusPlace | null {
  if (
    !Number.isFinite(point.x) ||
    !Number.isFinite(point.y) ||
    point.x < 0 ||
    point.x > 1 ||
    point.y < 0 ||
    point.y > 1 ||
    !Number.isFinite(size.width) ||
    !Number.isFinite(size.height) ||
    size.width <= 0 ||
    size.height <= 0
  ) {
    return null;
  }

  const traced = places.flatMap((place) => {
    const polygon = place.map.footprint;
    if (!polygon || polygon.length < 3) return [];

    const inside = isInsidePolygon(point, polygon);
    const distance = inside ? 0 : distanceToPolygon(point, polygon, size);
    return distance <= edgeBufferPx ? [{ place, distance, inside }] : [];
  });

  const interior = traced.filter((candidate) => candidate.inside);
  if (interior.length > 0) {
    return interior.reduce((best, candidate) =>
      markerDistance(candidate.place, point) < markerDistance(best.place, point)
        ? candidate
        : best,
    ).place;
  }

  if (traced.length > 0) {
    return traced.reduce((best, candidate) => {
      if (candidate.distance < best.distance) return candidate;
      if (
        candidate.distance === best.distance &&
        markerDistance(candidate.place, point) < markerDistance(best.place, point)
      ) {
        return candidate;
      }
      return best;
    }).place;
  }

  let nearest: CampusPlace | null = null;
  let nearestDistance = Number.POSITIVE_INFINITY;

  for (const place of places) {
    if (place.map.footprint) continue;
    const distance = markerDistance(place, point);
    if (distance < nearestDistance) {
      nearest = place;
      nearestDistance = distance;
    }
  }

  return nearestDistance <= markerThreshold ? nearest : null;
}
