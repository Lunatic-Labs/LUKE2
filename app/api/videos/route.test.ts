/**
 * @jest-environment node
 */
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { GET } from "./route";

async function playlist(): Promise<string[]> {
  const response = await GET();
  expect(response.status).toBe(200);
  return (await response.json()).files;
}

describe("GET /api/videos", () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(os.tmpdir(), "luke-videos-"));
    process.env.VIDEOS_DIR = dir;
  });

  afterEach(async () => {
    delete process.env.VIDEOS_DIR;
    await rm(dir, { recursive: true, force: true });
  });

  it("lists the videos in VIDEOS_DIR in file-name order", async () => {
    for (const name of ["Z_Last.mp4", "0_First.mov", "Middle.webm", "Clip.M4V"]) {
      await writeFile(path.join(dir, name), "x");
    }

    expect(await playlist()).toEqual(["0_First.mov", "Clip.M4V", "Middle.webm", "Z_Last.mp4"]);
  });

  it("leaves out other files and folders", async () => {
    await writeFile(path.join(dir, "intro.mp4"), "x");
    await writeFile(path.join(dir, "notes.txt"), "x");
    await mkdir(path.join(dir, "folder.mp4"));

    expect(await playlist()).toEqual(["intro.mp4"]);
  });

  it("leaves out hidden files and symlinks, which /api/videos/[name] won't serve", async () => {
    await writeFile(path.join(dir, "intro.mp4"), "x");
    // macOS writes these beside each file it copies to a USB stick.
    await writeFile(path.join(dir, "._intro.mp4"), "x");
    await symlink(path.join(dir, "intro.mp4"), path.join(dir, "linked.mp4"));

    expect(await playlist()).toEqual(["intro.mp4"]);
  });

  it("is an empty playlist when the folder is missing", async () => {
    process.env.VIDEOS_DIR = path.join(dir, "missing");

    expect(await playlist()).toEqual([]);
  });
});
