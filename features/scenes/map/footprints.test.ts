import type { CampusPlace } from "./buildings";
import { findPlaceAtPoint } from "./footprints";

const place = (overrides: Partial<CampusPlace> = {}): CampusPlace => ({
  id: "test-building",
  name: "Test Building",
  kind: "building",
  category: "academics",
  aliases: [],
  map: { x: 0.5, y: 0.5 },
  geo: { lat: 36.105, lng: -86.798 },
  ...overrides,
});

const outlined = place({
  map: {
    x: 0.2,
    y: 0.2,
    footprint: [
      { x: 0.4, y: 0.4 },
      { x: 0.6, y: 0.4 },
      { x: 0.6, y: 0.6 },
      { x: 0.4, y: 0.6 },
    ],
  },
});

describe("findPlaceAtPoint", () => {
  it("selects a traced place when the tap is inside its footprint", () => {
    expect(findPlaceAtPoint([outlined], { x: 0.5, y: 0.5 }, { width: 1000, height: 1000 }))
      .toBe(outlined);
  });

  it("adds a finger-sized edge buffer measured in the rendered map pixels", () => {
    expect(findPlaceAtPoint([outlined], { x: 0.39, y: 0.5 }, { width: 1000, height: 1000 }))
      .toBe(outlined);
    expect(findPlaceAtPoint([outlined], { x: 0.39, y: 0.5 }, { width: 3000, height: 1000 }))
      .toBeNull();
  });

  it("uses the tighter marker fallback only for untraced places", () => {
    const untraced = place();

    expect(findPlaceAtPoint([untraced], { x: 0.52, y: 0.51 }, { width: 1000, height: 1000 }))
      .toBe(untraced);
    expect(findPlaceAtPoint([untraced], { x: 0.54, y: 0.5 }, { width: 1000, height: 1000 }))
      .toBeNull();
    expect(findPlaceAtPoint([outlined], { x: 0.2, y: 0.2 }, { width: 1000, height: 1000 }))
      .toBeNull();
  });

  it("rejects points outside the map and unusable map sizes", () => {
    expect(findPlaceAtPoint([outlined], { x: -0.01, y: 0.5 }, { width: 1000, height: 1000 }))
      .toBeNull();
    expect(findPlaceAtPoint([outlined], { x: 0.5, y: 0.5 }, { width: 0, height: 1000 }))
      .toBeNull();
  });
});
