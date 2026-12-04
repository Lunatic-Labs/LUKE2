/**
 * @jest-environment node
 */
import { mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { findVideo, openVideo } from "./video-store";

describe("openVideo", () => {
  let root: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "luke-video-store-"));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it("won't follow a video swapped for a symlink after findVideo checked it", async () => {
    await writeFile(path.join(root, "intro.mp4"), "video");
    await writeFile(path.join(root, "secret.txt"), "secret");
    const video = (await findVideo("intro.mp4", root))!;
    expect(video).not.toBeNull();

    // Swap the checked file for a link to something else.
    await rename(path.join(root, "intro.mp4"), path.join(root, "old.mp4"));
    await symlink(path.join(root, "secret.txt"), path.join(root, "intro.mp4"));

    expect(await openVideo(video)).toBeNull();
  });

  it("returns null for a video deleted after findVideo checked it", async () => {
    await writeFile(path.join(root, "intro.mp4"), "video");
    const video = (await findVideo("intro.mp4", root))!;
    await rm(path.join(root, "intro.mp4"));

    expect(await openVideo(video)).toBeNull();
  });
});
