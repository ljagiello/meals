import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { uploadPhoto } from "./upload-photo";

const upload = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ storage: { from: () => ({ upload }) } }),
}));

// jsdom has no pictures. The real thing, with GPS data in the photo, runs in e2e/kitchen.spec.ts.
let open = 0;
let mostOpen = 0;
let sizes: [number, number][] = [];
let bytes: (quality: number) => number;
const decoded = vi.fn<(src: string) => void>();

class FakeImage {
  naturalWidth = 8064;
  naturalHeight = 6048;
  #src = "";
  get src() {
    return this.#src;
  }
  set src(value: string) {
    if (this.#src && !value) open--;
    this.#src = value;
  }
  async decode() {
    open++;
    mostOpen = Math.max(mostOpen, open);
    await new Promise((done) => setTimeout(done, 5));
    decoded(this.#src);
  }
}

beforeEach(() => {
  open = mostOpen = 0;
  sizes = [];
  bytes = () => 1000;
  upload.mockReset().mockResolvedValue({ error: null });
  decoded.mockReset();
  vi.stubGlobal("Image", FakeImage);
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:photo");
  vi.spyOn(URL, "revokeObjectURL").mockReturnValue();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() =>
    Object.create({ fillRect() {}, drawImage() {} }),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(function (
    this: HTMLCanvasElement,
    done,
    _type,
    quality = 1,
  ) {
    sizes.push([this.width, this.height]);
    done(new Blob([new Uint8Array(bytes(quality))]));
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const photo = () => new File(["x"], "photo.jpg", { type: "image/jpeg" });

test("ten photos at once are opened one after the other", async () => {
  const ids = await Promise.all(
    Array.from({ length: 10 }, () => uploadPhoto(photo(), "imports")),
  );
  expect(new Set(ids).size).toBe(10);
  expect(mostOpen).toBe(1);
  expect(open).toBe(0);
  expect(upload).toHaveBeenCalledTimes(20);
});

test("two sizes, in the proportions of the photo", async () => {
  await uploadPhoto(photo(), "imports");
  expect(sizes).toEqual([
    [2000, 1500],
    [480, 360],
  ]);
});

test("a photo that cannot be read fails alone, the next one still works", async () => {
  decoded.mockImplementationOnce(() => {
    throw new Error("not a picture");
  });
  const [bad, good] = await Promise.allSettled([
    uploadPhoto(photo(), "imports"),
    uploadPhoto(photo(), "imports"),
  ]);
  expect(bad.status).toBe("rejected");
  expect(good.status).toBe("fulfilled");
});

const fullSize = () =>
  upload.mock.calls.find(([path]) => path.endsWith("full.jpg"))?.[1].size;

test("ten photos fit into one request to any provider of the model", async () => {
  bytes = (quality) => (quality > 0.8 ? 2_000_000 : 1_300_000);
  await uploadPhoto(photo(), "imports");
  // Base64 makes them a third larger. The smallest limit is 20 MB for the whole request.
  expect((fullSize() * 10 * 4) / 3).toBeLessThan(20_000_000);
});

test("a very detailed photo is stored larger rather than refused", async () => {
  // 0.75 is the small picture
  bytes = (quality) =>
    quality === 0.75 ? 20_000 : quality > 0.6 ? 4_000_000 : 2_000_000;
  await uploadPhoto(photo(), "imports");
  expect(fullSize()).toBe(2_000_000);
});

test("a photo over the limit of the bucket is refused", async () => {
  bytes = () => 4_000_000;
  await expect(uploadPhoto(photo(), "imports")).rejects.toThrow("too large");
  expect(upload).not.toHaveBeenCalled();
});

test("a refused upload is an error, and a second try gets a new id", async () => {
  upload.mockResolvedValueOnce({ error: new Error("no signal") });
  await expect(uploadPhoto(photo(), "imports")).rejects.toThrow("no signal");
  await uploadPhoto(photo(), "imports");
  const ids = upload.mock.calls.map(([path]) => path.split("/")[0]);
  expect(ids[2]).toBe(ids[3]);
  expect(ids[2]).not.toBe(ids[0]);
});
