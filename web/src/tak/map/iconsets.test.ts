// @vitest-environment happy-dom
import { strToU8, zipSync } from "fflate";
import { expect, test, vi } from "vitest";
import { iconsetImage, iconsetPath, parseIconset, parseIconsets } from "./iconsets.ts";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const UID = "3c1f9a52-8d0e-4c41-9b0a-1a2d5e7f4b61";
const XML = strToU8(
  `<?xml version="1.0" encoding="UTF-8"?><iconset version="1" name="Retkeily" uid="${UID}" defaultFriendly="Retkeily/laavu.png"><icon name="laavu.png" type2525b="a-n-G-I"/></iconset>`,
);

test("an ATAK icon set: groups are top-level folders, paths resolve as markers name them", () => {
  const iconset = parseIconset(
    zipSync({
      "iconset.xml": XML,
      "Retkeily/nuotiopaikka.png": PNG,
      "Retkeily/laavu.png": PNG,
      "kartta.jpg": JPEG,
    }),
    1,
  );
  expect(iconset).toMatchObject({ uid: UID, name: "Retkeily", skipResize: false, imported: 1 });
  expect(iconset.icons.map((icon) => iconsetPath(iconset, icon)).sort()).toEqual([
    `${UID}/Other/kartta.jpg`,
    `${UID}/Retkeily/laavu.png`,
    `${UID}/Retkeily/nuotiopaikka.png`,
  ]);
  expect(iconset.icons.find((i) => i.file === "laavu.png")).toMatchObject({
    type: "a-n-G-I",
    mime: "image/png",
  });
});

test("only real PNG/JPEG images under safe paths, each file name once", () => {
  const iconset = parseIconset(
    zipSync({
      "iconset.xml": XML,
      "A/ok.png": PNG,
      "B/OK.png": PNG,
      "A/fake.png": strToU8("<script>"),
      "A/notes.txt": strToU8("x"),
      "A/../evil.png": PNG,
      "__MACOSX/A/._ok.png": strToU8("\0\u0005\u0016\u0007"),
    }),
  );
  expect(iconset.icons.map((i) => `${i.group}/${i.file}`)).toEqual(["A/ok.png"]);
});

test("rejects what isn't an icon set", () => {
  expect(() => parseIconset(strToU8("not a zip"))).toThrow("Not a zip file");
  expect(() => parseIconset(zipSync({ "A/ok.png": PNG }))).toThrow("No iconset.xml");
  expect(() =>
    parseIconset(zipSync({ "iconset.xml": strToU8('<iconset name="x"/>'), "A/ok.png": PNG })),
  ).toThrow("no valid uid");
  expect(() => parseIconset(zipSync({ "iconset.xml": XML, "A/notes.txt": PNG }))).toThrow(
    "no PNG or JPEG",
  );
  expect(() => parseIconset(new Uint8Array(21 * 1024 * 1024))).toThrow("larger than 20 MB");
});

test("oversized icons are never inflated", () => {
  const big = new Uint8Array(2 * 1024 * 1024);
  big.set(PNG);
  expect(() => parseIconset(zipSync({ "iconset.xml": XML, "A/big.png": big }))).toThrow(
    "no PNG or JPEG",
  );
});

test("icons of sets not imported come from TAK, and a miss is asked for once", async () => {
  // The URL is asserted through mock.calls below.
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const fetch = vi.fn(async (_url: string) => new Response(null, { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  const path = "not-imported/Group/missing.png";
  await vi.waitFor(() => {
    iconsetImage(path);
    expect(fetch).toHaveBeenCalledOnce();
  });
  await new Promise((resolve) => setTimeout(resolve));
  expect(iconsetImage(path)).toBeUndefined();
  iconsetImage("COT_MAPPING_SPOTMAP/b-m-p-s-m/-65536");
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]?.[0]).toMatch(
    /\/Marti\/api\/icon\/not-imported\/Group\/missing\.png$/,
  );
  vi.unstubAllGlobals();
});

test("TAK icons are fetched a few at a time and once each, however often markers ask", async () => {
  const answers: (() => void)[] = [];
  const fetch = vi.fn(
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- the count is what matters here
    (_url: string) =>
      new Promise<Response>((resolve) => {
        answers.push(() => resolve(new Response(null, { status: 404 })));
      }),
  );
  vi.stubGlobal("fetch", fetch);
  const paths = Array.from({ length: 2001 }, (_, i) => `many/Group/${i}.png`);
  await vi.waitFor(() => {
    iconsetImage(paths[0] as string);
    expect(fetch).toHaveBeenCalled();
  });
  for (let redraw = 0; redraw < 3; redraw++) for (const path of paths) iconsetImage(path);
  expect(fetch).toHaveBeenCalledTimes(6);
  while (answers.length > 0) {
    for (const answer of answers.splice(0)) answer();
    await new Promise((resolve) => setTimeout(resolve));
    expect(answers.length).toBeLessThanOrEqual(6);
  }
  expect(fetch).toHaveBeenCalledTimes(2001);
  vi.unstubAllGlobals();
});

test("more TAK icons in use than the cache holds are each fetched once, not round and round", async () => {
  vi.resetModules();
  const fresh = await import("./iconsets.ts");
  const fetch = vi.fn(async () => new Response(PNG));
  vi.stubGlobal("fetch", fetch);
  vi.stubGlobal("createImageBitmap", async () => ({ close: () => {} }) as ImageBitmap);
  const paths = Array.from({ length: 2001 }, (_, i) => `busy/Group/${i}.png`);
  let redraws = 0;
  let scheduled = false;
  // Every load redraws the map on a later tick, which asks for every icon again, as markers do.
  const stop = fresh.onIconsetsChanged(() => {
    if (scheduled || redraws >= 200) return;
    scheduled = true;
    setTimeout(() => {
      scheduled = false;
      redraws++;
      for (const path of paths) fresh.iconsetImage(path);
    });
  });
  await vi.waitFor(() => {
    fresh.iconsetImage(paths[0] as string);
    expect(fetch).toHaveBeenCalled();
  });
  for (const path of paths) fresh.iconsetImage(path);
  for (let i = 0; i < 400 && fetch.mock.calls.length <= 2001; i++)
    await new Promise((resolve) => setTimeout(resolve));
  expect(redraws).toBeGreaterThan(0);
  expect(fetch.mock.calls.length).toBeLessThanOrEqual(2001);
  stop();
  vi.unstubAllGlobals();
});

const DELTA_UID = "bead22505c9ac60e4d28648529a8e3a60351da7d116667d22e53138a7851d09e"; // pragma: allowlist secret
const manifest = (contents: string) =>
  strToU8(
    `<MissionPackageManifest version="2"><Configuration><Parameter name="name" value="Delta.zip"/></Configuration><Contents>${contents}</Contents></MissionPackageManifest>`,
  );
/** Shaped like Delta-Icon_DP.zip: the iconset zip under a hash folder, listed by a manifest. */
const deltaPackage = () =>
  zipSync({
    "cb572d9e24c2a1d99973234b53a851a0/Delta.zip": zipSync({
      "iconset.xml": strToU8(
        `<iconset version="1" name="Delta" skipResize="false" uid="${DELTA_UID}"><icon name="car_red.png"/></iconset>`,
      ),
      "Yleiset/car_red.png": PNG,
    }),
    "MANIFEST/manifest.xml": manifest(
      '<Content ignore="false" zipEntry="cb572d9e24c2a1d99973234b53a851a0/Delta.zip"/>',
    ),
  });

test("a data package holding an icon set imports the set, and its icons draw by iconsetpath", async () => {
  vi.resetModules();
  const fresh = await import("./iconsets.ts");
  class FakeBitmap {
    close() {}
  }
  vi.stubGlobal("ImageBitmap", FakeBitmap);
  vi.stubGlobal("createImageBitmap", async () => new FakeBitmap());
  const [delta] = await fresh.importIconsets(new File([deltaPackage()], "Delta-Icon_DP.zip"));
  expect(delta).toMatchObject({ uid: DELTA_UID, name: "Delta" });
  const path = `${DELTA_UID}/Yleiset/car_red.png`;
  await vi.waitFor(() => expect(fresh.iconsetImage(path)).toMatchObject({ natural: false }));
  vi.unstubAllGlobals();
});

test("a data package's other contents are skipped, a typed icon set must parse", () => {
  const set = zipSync({ "iconset.xml": XML, "A/ok.png": PNG });
  const pkg = (contentType: string) =>
    zipSync({
      "x/set.zip": set,
      "x/notes.zip": zipSync({ "a.txt": strToU8("x") }),
      "x/broken.zip": strToU8("not a zip"),
      "MANIFEST/manifest.xml": manifest(
        `<Content zipEntry="x/set.zip"><Parameter name="contentType" value="${contentType}"/></Content><Content zipEntry="x/notes.zip"/>`,
      ),
    });
  expect(parseIconsets(pkg("User Icon Set")).map((s) => s.uid)).toEqual([UID]);
  expect(() => parseIconsets(pkg("KML"))).toThrow("Data package has no icon set");
  const typedBroken = zipSync({
    "x/broken.zip": strToU8("not a zip"),
    "MANIFEST/manifest.xml": manifest(
      '<Content zipEntry="x/broken.zip"><Parameter name="contentType" value="User Icon Set"/></Content>',
    ),
  });
  expect(() => parseIconsets(typedBroken)).toThrow("Not a zip file");
  expect(parseIconsets(set).map((s) => s.uid)).toEqual([UID]);
});
