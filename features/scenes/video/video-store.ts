import { constants } from "node:fs";
import { type FileHandle, lstat, open, readdir } from "node:fs/promises";
import path from "node:path";

/**
 * Server-side access to the Video Player's video files.
 *
 * Upstream's readDir.pde listed a folder of videos next to the sketch. Here the
 * folder is `VIDEOS_DIR`, outside the build like `CAMERA_DIR`, so a redeploy
 * doesn't have to copy every video into each new release. `app/api/videos`
 * lists it and `app/api/videos/[name]` streams one file from it. Server-only:
 * never import it from a client component.
 */

/** Used when `VIDEOS_DIR` is unset: a dev checkout or the Docker image. */
export const DEFAULT_VIDEOS_DIR = "public/videos";

/** The video types the Video Player plays, with the Content-Type each is served as. */
const VIDEO_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".m4v": "video/x-m4v",
  ".mov": "video/quicktime",
};

/** Where the videos are read from. Override with the `VIDEOS_DIR` environment variable. */
export function videosDir(): string {
  // The folder is chosen at runtime, so there is nothing for the build to
  // trace; without the hint Turbopack copies the whole repo into the
  // standalone output (see `cameraDir` in camera/photo-store.ts).
  return path.resolve(/* turbopackIgnore: true */ process.env.VIDEOS_DIR?.trim() || DEFAULT_VIDEOS_DIR);
}

/** The Content-Type for a video file name, or null if it isn't a supported video. */
export function videoContentType(name: string): string | null {
  return VIDEO_TYPES[path.extname(name).toLowerCase()] ?? null;
}

/**
 * The video file names in `dir`, sorted, so prefixes like "0_" or "Z_" set the
 * play order. A missing folder (a fresh clone, say) is an empty list. Lists
 * only what `findVideo` will serve: no hidden files (such as the `._name.mp4`
 * files macOS leaves on USB sticks) and no symlinks.
 */
export async function listVideos(dir: string = videosDir()): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile() && !entry.name.startsWith(".") && videoContentType(entry.name) !== null)
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

export type VideoFile = {
  path: string;
  size: number;
  contentType: string;
  modified: Date;
};

/**
 * Looks up one video by file name. Returns null for anything that isn't a
 * plain video file directly inside `dir`: a name with a path in it (such as
 * "../package.json"), a hidden file, another type of file, a folder, or a
 * symlink, which could point anywhere on the machine.
 */
export async function findVideo(name: string, dir: string = videosDir()): Promise<VideoFile | null> {
  if (name !== path.basename(name) || name.startsWith(".")) return null;
  const contentType = videoContentType(name);
  if (contentType === null) return null;

  const filePath = path.join(dir, name);
  try {
    // lstat, not stat: a symlink is never a video, wherever it points.
    const info = await lstat(filePath);
    if (!info.isFile()) return null;
    return { path: filePath, size: info.size, contentType, modified: info.mtime };
  } catch {
    return null;
  }
}

/** How much of a video is read from disk at a time while streaming it. */
const CHUNK_BYTES = 64 * 1024;

/** An inclusive byte range, as in a Content-Range header. */
export type ByteRange = { start: number; end: number };

/**
 * Reads a `Range: bytes=...` header for a file of `size` bytes.
 *
 * Returns null when the whole file should be sent: no header, or one this
 * doesn't handle (another unit, several ranges, a malformed value), which
 * HTTP lets a server ignore. Returns "unsatisfiable" when the range starts
 * past the end of the file, which is a 416.
 */
export function parseRange(header: string | null, size: number): ByteRange | "unsatisfiable" | null {
  const match = header?.trim().match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return null;
  const [, startText, endText] = match;
  if (startText === "" && endText === "") return null;

  if (startText === "") {
    // "bytes=-500": the last 500 bytes.
    const suffix = Number(endText);
    if (suffix === 0 || size === 0) return "unsatisfiable";
    return { start: Math.max(0, size - suffix), end: size - 1 };
  }

  const start = Number(startText);
  // "bytes=5-2" is malformed, so it's ignored like any other bad header.
  if (endText !== "" && Number(endText) < start) return null;
  if (start >= size) return "unsatisfiable";
  return { start, end: endText === "" ? size - 1 : Math.min(Number(endText), size - 1) };
}

/**
 * Opens a video for streaming, or just `range` of it, without loading the file
 * into memory. The file is closed once the stream is read to the end, fails,
 * or is cancelled because the client stopped reading (Chrome skipping to
 * another video, say). Returns null if the file can't be opened: it was
 * deleted, or swapped for a symlink, since `findVideo` checked it.
 *
 * The stream reads a chunk only when asked for one (pull), rather than wrapping
 * a Node read stream with `Readable.toWeb`: that adapter can push a chunk
 * already in flight into a stream the client has just cancelled, which throws
 * an uncaught "Controller is already closed" on every skipped video.
 */
export async function openVideo(video: VideoFile, range?: ByteRange): Promise<ReadableStream<Uint8Array> | null> {
  let file: FileHandle;
  try {
    // O_NOFOLLOW: if the path is now a symlink, the open fails instead of
    // following the link.
    file = await open(video.path, constants.O_RDONLY | constants.O_NOFOLLOW);
  } catch {
    return null;
  }

  let position = range?.start ?? 0;
  const end = range ? range.end + 1 : video.size; // exclusive
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    await file.close();
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const length = Math.max(0, Math.min(CHUNK_BYTES, end - position));
        const chunk = new Uint8Array(length);
        const { bytesRead } = length > 0 ? await file.read(chunk, 0, length, position) : { bytesRead: 0 };
        if (closed) return; // cancelled while reading
        if (bytesRead === 0) {
          // The end of the range, or the file got shorter since it was checked.
          await close();
          controller.close();
          return;
        }
        position += bytesRead;
        controller.enqueue(chunk.subarray(0, bytesRead));
      } catch (error) {
        await close().catch(() => {});
        controller.error(error);
      }
    },
    cancel: close,
  });
}
