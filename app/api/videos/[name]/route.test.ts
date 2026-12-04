/**
 * @jest-environment node
 */
import fsPromises, { type FileHandle, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { GET } from "./route";

// Wraps the real open() so tests can see whether a file was opened, and get
// the handle to check it gets closed: a rejected name must never get as far
// as opening anything.
jest.mock("node:fs/promises", () => {
  const actual = jest.requireActual<typeof import("node:fs/promises")>("node:fs/promises");
  const open = jest.fn(actual.open);
  return { ...actual, open, default: { ...actual, open } };
});
const openFile = fsPromises.open as jest.MockedFunction<typeof fsPromises.open>;

// Ten bytes, so ranges are easy to check by eye.
const VIDEO = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);

/** Calls the route the way Next does: `name` is the already-decoded path segment. */
function get(name: string, headers: Record<string, string> = {}) {
  return GET(new Request("http://localhost/api/videos/x", { headers }), {
    params: Promise.resolve({ name }),
  });
}

async function bytes(response: Response) {
  return new Uint8Array(await response.arrayBuffer());
}

/** The file the route opened, resolved once its descriptor has been closed. */
async function openedFileClosed() {
  expect(openFile).toHaveBeenCalledTimes(1);
  const file: FileHandle = await openFile.mock.results[0].value;
  if (file.fd !== -1) await new Promise((resolve) => (file as unknown as NodeJS.EventEmitter).once("close", resolve));
  return file;
}

describe("GET /api/videos/[name]", () => {
  let root: string; // holds the videos folder and a "secret" file beside it
  let dir: string;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "luke-videos-"));
    dir = path.join(root, "videos");
    await mkdir(dir);
    process.env.VIDEOS_DIR = dir;
    await writeFile(path.join(dir, "intro.mp4"), VIDEO);
    openFile.mockClear();
  });

  afterEach(async () => {
    delete process.env.VIDEOS_DIR;
    await rm(root, { recursive: true, force: true });
  });

  describe("whole files and headers", () => {
    it("serves a whole video with its type, length, and range support", async () => {
      const response = await get("intro.mp4");

      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("video/mp4");
      expect(response.headers.get("content-length")).toBe("10");
      expect(response.headers.get("accept-ranges")).toBe("bytes");
      expect(response.headers.get("content-range")).toBeNull();
      expect(await bytes(response)).toEqual(VIDEO);
    });

    it.each([
      ["a.mp4", "video/mp4"],
      ["a.mov", "video/quicktime"],
      ["a.webm", "video/webm"],
      ["a.m4v", "video/x-m4v"],
      ["A.MOV", "video/quicktime"],
    ])("serves %s as %s", async (name, type) => {
      await writeFile(path.join(dir, name), VIDEO);

      expect((await get(name)).headers.get("content-type")).toBe(type);
    });
  });

  describe("byte ranges", () => {
    it.each([
      ["bytes=0-", 0, 9],
      ["bytes=0-0", 0, 0],
      ["bytes=2-5", 2, 5],
      ["bytes=7-", 7, 9],
      ["bytes=-3", 7, 9],
      // A suffix longer than the file is the whole file, still as a 206.
      ["bytes=-500", 0, 9],
      ["bytes=8-100", 8, 9],
    ])("serves %s as 206 partial content", async (range, start, end) => {
      const response = await get("intro.mp4", { range });

      expect(response.status).toBe(206);
      expect(response.headers.get("content-type")).toBe("video/mp4");
      expect(response.headers.get("accept-ranges")).toBe("bytes");
      expect(response.headers.get("content-range")).toBe(`bytes ${start}-${end}/10`);
      expect(response.headers.get("content-length")).toBe(String(end - start + 1));
      expect(await bytes(response)).toEqual(VIDEO.slice(start, end + 1));
    });

    it.each(["bytes=10-", "bytes=999-1000", "bytes=-0"])("answers %s with 416 and no body", async (range) => {
      const response = await get("intro.mp4", { range });

      expect(response.status).toBe(416);
      expect(response.headers.get("content-range")).toBe("bytes */10");
      expect((await bytes(response)).byteLength).toBe(0);
      expect(openFile).not.toHaveBeenCalled();
    });

    it.each([
      ["several ranges", "bytes=0-1,4-5"],
      ["another unit", "items=0-1"],
      ["an end before the start", "bytes=5-2"],
      ["no numbers", "bytes=-"],
      ["garbage", "bytes=abc"],
      ["a negative start", "bytes=--1"],
    ])("sends the whole video, 200, for %s", async (_, range) => {
      const response = await get("intro.mp4", { range });

      expect(response.status).toBe(200);
      expect(response.headers.get("content-length")).toBe("10");
      expect(await bytes(response)).toEqual(VIDEO);
    });
  });

  describe("path safety", () => {
    beforeEach(async () => {
      // A file beside the videos folder, named like a video, that must never be served.
      await writeFile(path.join(root, "secret.mp4"), "secret");
      await writeFile(path.join(dir, ".env"), "SECRET=1");
      await writeFile(path.join(dir, ".hidden.mp4"), VIDEO);
      await writeFile(path.join(dir, "notes.txt"), "x");
      await mkdir(path.join(dir, "folder.mp4"));
      await symlink(path.join(root, "secret.mp4"), path.join(dir, "linked.mp4"));
      await symlink("/etc/passwd", path.join(dir, "passwd.mp4"));
    });

    it.each([
      ["a parent-folder path", "../package.json"],
      ["a deeper parent-folder path", "../../etc/passwd"],
      ["a parent-folder path to a video-named file", "../secret.mp4"],
      // Next decodes the segment before the route sees it...
      ["decoded %2e%2e%2f", decodeURIComponent("%2e%2e%2fsecret.mp4")],
      ["decoded %2F", decodeURIComponent("videos%2F..%2Fsecret.mp4")],
      // ...and a name still encoded is taken literally, matching no file.
      ["raw %2e%2e%2f", "%2e%2e%2fsecret.mp4"],
      ["raw %2F", "..%2Fsecret.mp4"],
      ["double-encoded", "%252e%252e%252fsecret.mp4"],
      ["an absolute path", "/etc/passwd"],
      ["an absolute path to a video-named file", "<root>/secret.mp4"],
      ["a backslash path", "..\\secret.mp4"],
      ["a NUL byte", "intro.mp4\0.txt"],
      ["a symlink pointing outside the folder", "linked.mp4"],
      ["a symlink to a system file", "passwd.mp4"],
      ["a hidden file", ".env"],
      ["a hidden video", ".hidden.mp4"],
      ["a non-video extension", "notes.txt"],
      ["a folder named like a video", "folder.mp4"],
      ["an empty name", ""],
      ["a dot", "."],
      ["two dots", ".."],
    ])("404s for %s without opening any file", async (_, name) => {
      const response = await get(name.replace("<root>", root));

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "Not found" });
      expect(openFile).not.toHaveBeenCalled();
    });

    it("404s for a missing video", async () => {
      expect((await get("missing.mp4")).status).toBe(404);
    });

    it("still serves an ordinary video with spaces in its name", async () => {
      await writeFile(path.join(dir, "Lab Tour (2019).mp4"), VIDEO);

      expect((await get("Lab Tour (2019).mp4")).status).toBe(200);
    });
  });

  describe("streaming", () => {
    // Bigger than a read stream's 64 KiB chunk, so it can't finish in one read.
    const BIG = new Uint8Array(1024 * 1024).fill(7);

    beforeEach(async () => {
      await writeFile(path.join(dir, "big.mp4"), BIG);
    });

    it.each([
      ["a whole-file response", {}],
      ["a range response", { range: "bytes=1000-" }],
    ])("closes the file when the client stops reading %s partway", async (_, headers) => {
      const response = await get("big.mp4", headers);
      const reader = response.body!.getReader();
      expect((await reader.read()).done).toBe(false);

      // What Next does when Chrome drops the connection, e.g. on skipping videos.
      await reader.cancel();

      expect((await openedFileClosed()).fd).toBe(-1);
    });

    it("closes the file once a response is read to the end", async () => {
      expect((await bytes(await get("big.mp4"))).byteLength).toBe(BIG.byteLength);

      expect((await openedFileClosed()).fd).toBe(-1);
    });
  });
});
