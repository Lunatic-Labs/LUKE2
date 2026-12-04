/**
 * GET /api/videos: the Video Player's playlist.
 *
 * Replaces upstream's readDir.pde: lists the video files in `VIDEOS_DIR`
 * (public/videos/ when unset), sorted by file name, so adding or removing a
 * video needs no code change. Prefixes like "0_" or "Z_" in file names control
 * the play order. `app/api/videos/[name]` serves the files themselves.
 *
 * Videos are kept out of Git; each machine has its own copy of the files.
 */

import { NextResponse } from "next/server";
import { listVideos } from "@/features/scenes/video/video-store";

// Read the folder on every request, not once at build time.
export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({ files: await listVideos() });
}
