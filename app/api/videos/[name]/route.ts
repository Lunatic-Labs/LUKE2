import { NextResponse } from "next/server";
import { findVideo, openVideo, parseRange } from "@/features/scenes/video/video-store";

/**
 * Serves one video file to the Video Player. Videos live in `VIDEOS_DIR`,
 * outside `public/` on the kiosk, so Next won't serve them as static files.
 *
 * Supports single byte ranges: the browser asks for parts of a video to seek
 * and to show thumbnail frames, and won't seek at all without 206 responses.
 * Like `GET /api/photos/[name]` this has no auth and relies on the server only
 * being reachable from localhost.
 */
export async function GET(request: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const video = await findVideo(name);
  if (video === null) {
    return notFound();
  }

  const headers = {
    "Content-Type": video.contentType,
    "Accept-Ranges": "bytes",
    "Last-Modified": video.modified.toUTCString(),
    // A video can be replaced under the same name, so check before reusing a copy.
    "Cache-Control": "no-cache",
  };

  if (request.method === "HEAD") {
    return new Response(null, {
      headers: { ...headers, "Content-Length": String(video.size) },
    });
  }

  const ifRange = request.headers.get("if-range");
  const canUseRange = ifRange === null || ifRange === headers["Last-Modified"];
  const range = parseRange(canUseRange ? request.headers.get("range") : null, video.size);
  if (range === "unsatisfiable") {
    return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${video.size}` } });
  }

  const body = await openVideo(video, range ?? undefined);
  if (body === null) {
    return notFound();
  }
  if (range === null) {
    return new Response(body, {
      headers: { ...headers, "Content-Length": String(video.size) },
    });
  }

  return new Response(body, {
    status: 206,
    headers: {
      ...headers,
      "Content-Range": `bytes ${range.start}-${range.end}/${video.size}`,
      "Content-Length": String(range.end - range.start + 1),
    },
  });
}

function notFound() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
