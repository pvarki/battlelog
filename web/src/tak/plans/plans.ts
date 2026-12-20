import { notifications } from "@mantine/notifications";
import { strFromU8, strToU8, zipSync } from "fflate";
import { useSyncExternalStore } from "react";
import { pvarkiDeployment } from "../../deployment.ts";
import { publish } from "../commands.ts";
import { reissueHeld } from "../corridor-stamp.ts";
import { type CotEvent, toChange } from "../cot.ts";
import { type Sender, verifiedCallsign } from "../identity.ts";
import { stateAt } from "../protocol/corridor-card.ts";
import { escapeXml, parseCotXml, serializeCot } from "../protocol/cot-xml.ts";
import { takBaseUrl } from "../rest.ts";
import { takStore } from "../session.ts";
import { unzipCapped } from "../zip.ts";
import { geojsonToEvents, gpxToEvents, kmlToEvents } from "./overlay-files.ts";

/**
 * Plans: drafts prepared before anything reaches TAK. A plan holds new items
 * and changed copies of existing ones, lives only in this browser
 * (IndexedDB), and is published in one go, or moved between machines and
 * ATAK as a data package.
 */

export type PlanEntry = {
  event: CotEvent;
  /** For a changed existing item: its TAK version when the change was made. */
  basedOn?: number;
  /** Photos kept with the draft in this browser; only an explicit send to people delivers them. */
  photos?: File[];
  /** For a corridor that replaces another: that one's uid, whose feeds it joins when broadcast. */
  replaces?: string;
};

export type Plan = { id: string; name: string; updated: number; entries: PlanEntry[] };

export type PlansState = {
  plans: Plan[];
  activeId: string | undefined;
  status: "loading" | "loaded" | "failed";
};

const DB_NAME = "battleops-tak-owned-plans";
let owner: string | undefined;
let locked = false;
const scopeOf = (cn: string) =>
  JSON.stringify([location.origin, pvarkiDeployment(), takBaseUrl(), cn]);
const scope = () => {
  if (!owner || locked) throw new Error("Verify your account before opening plans");
  return owner;
};
const STORE = "plans";
/** Where map edits go when no named plan is active, like ATAK's placed markers: kept here, sent only on request. */
export const LOCAL_PLAN_ID = "local";
export const LOCAL_PLAN_NAME = "My drafts";
const activeKey = () => "battleops.tak.activePlan." + scope();

const readActive = () => {
  try {
    return localStorage.getItem(activeKey()) ?? undefined;
  } catch {
    return undefined;
  }
};

let state: PlansState = { plans: [], activeId: undefined, status: "loading" };
const listeners = new Set<() => void>();

const set = (patch: Partial<PlansState>) => {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
};

const request = <T>(req: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });

let dbPromise: Promise<IDBDatabase | undefined> | undefined;

const openDb = (): Promise<IDBDatabase | undefined> => {
  dbPromise ??= new Promise((resolve) => {
    try {
      const open = indexedDB.open(DB_NAME, 1);
      open.onupgradeneeded = () =>
        open.result
          .createObjectStore(STORE, { keyPath: ["owner", "id"] })
          .createIndex("owner", "owner");
      open.onsuccess = () => resolve(open.result);
      open.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined); // no IndexedDB (private mode): plans live until the page closes
    }
  });
  return dbPromise;
};

const write = async (plan: Stored) => {
  const account = scope();
  const db = await openDb();
  if (!db) throw new Error("this browser keeps no stored data here");
  const tx = db.transaction(STORE, "readwrite");
  const store = tx.objectStore(STORE);
  if ("deleted" in plan) store.delete([account, plan.id]);
  else store.put({ owner: account, id: plan.id, plan });
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
};

type Stored = Plan | { id: string; deleted: true };

/**
 * Plans live in each tab's memory and are written whole, so a second tab editing
 * an older copy would overwrite the first's drafts; each written plan is passed
 * to the other tabs of this browser, which take it if it's newer.
 * ponytail: two tabs saving the same plan within one write's time still race; last write wins.
 */
let tabs: BroadcastChannel | undefined;

// A document never rebinds its store: outstanding imports and writes belong to its first account.
export const bindPlanAccount = (cn: string | null) => {
  const next = cn ? scopeOf(cn) : undefined;
  if (owner && owner !== next) {
    locked = true;
    tabs?.close();
    set({ plans: [], activeId: undefined, status: "failed" });
  }
  if (!next || locked) return false;
  if (owner) return true;
  owner = next;
  set({ activeId: readActive() });
  if (typeof BroadcastChannel !== "undefined") {
    tabs = new BroadcastChannel(DB_NAME + owner);
    tabs.addEventListener("message", receive);
  }
  return true;
};
const receive = ({ data }: MessageEvent<Stored>) => {
  if (locked) return;
  const own = state.plans.find((p) => p.id === data.id);
  if ("deleted" in data) {
    if (!own) return;
    set({ plans: state.plans.filter((p) => p.id !== data.id) });
    if (state.activeId === data.id) setActivePlan(undefined);
  } else if (!own || own.updated < data.updated) {
    const plans = [data, ...state.plans.filter((p) => p.id !== data.id)];
    set({ plans: plans.sort((a, b) => b.updated - a.updated) });
  }
};

const persist = (plan: Stored) =>
  write(plan)
    .then(() => {
      if (!locked) tabs?.postMessage(plan);
    })
    .catch((err: unknown) =>
      notifications.show({
        id: "plan-not-saved",
        color: "danger",
        title: "Plan not saved in this browser",
        message: `It will be lost on reload; export it to keep it. (${err instanceof Error ? err.message : String(err)})`,
      }),
    );

let loading: Promise<void> | undefined;

const load = () => {
  loading ??= (async () => {
    const db = await openDb();
    // Not "no plans": the active plan may be stored and merely unreadable now.
    if (!db) throw new Error("browser storage unavailable");
    const account = scope();
    const records = await request(
      db.transaction(STORE).objectStore(STORE).index("owner").getAll(account) as IDBRequest<
        { plan: Plan }[]
      >,
    );
    if (locked) return;
    const stored = records.map((record) => record.plan);
    // Plans made before the read finished are newer than anything stored.
    const made = new Set(state.plans.map((p) => p.id));
    const plans = [...state.plans, ...stored.filter((p) => !made.has(p.id))];
    set({ plans: plans.sort((a, b) => b.updated - a.updated), status: "loaded" });
    if (state.activeId && !plans.some((p) => p.id === state.activeId)) setActivePlan(undefined);
  })().catch((err: unknown) => {
    console.warn("TAK plans could not be read", err);
    set({ status: "failed" });
  });
  return loading;
};

const save = (plan: Plan) => {
  scope();
  const stored = state.plans.find((p) => p.id === plan.id)?.updated ?? 0;
  // Strictly increasing: other tabs take a plan only when it's newer than theirs.
  const next = { ...plan, updated: Math.max(Date.now(), stored + 1) };
  set({ plans: [next, ...state.plans.filter((p) => p.id !== plan.id)] });
  void persist(next);
  return next;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const planAccountLocked = () => locked;
export const usePlanAccountLocked = () => useSyncExternalStore(subscribe, planAccountLocked);

export const usePlans = (): PlansState => {
  void load();
  const snapshot = () => state;
  return useSyncExternalStore(subscribe, snapshot, snapshot);
};

/** New items and changes go into the active plan. Live mode disables map edits. */
export const setActivePlan = (id: string | undefined) => {
  scope();
  try {
    if (id) localStorage.setItem(activeKey(), id);
    else localStorage.removeItem(activeKey());
  } catch {
    // storage denied: the choice lasts until reload
  }
  set({ activeId: id });
};

/** The plan map edits go into without a named one; made on first use once stored plans are read, so it never shadows a stored copy. */
export const ensureLocalPlan = (): Plan => {
  scope();
  if (state.status !== "loaded") throw new Error("Local drafts are still loading");
  return (
    state.plans.find((p) => p.id === LOCAL_PLAN_ID) ??
    save({ id: LOCAL_PLAN_ID, name: LOCAL_PLAN_NAME, updated: 0, entries: [] })
  );
};

export const createPlan = (name: string): Plan =>
  save({ id: crypto.randomUUID(), name, updated: 0, entries: [] });

export const renamePlan = (plan: Plan, name: string) => save({ ...plan, name });

export const deletePlan = (plan: Plan) => {
  scope();
  set({ plans: state.plans.filter((p) => p.id !== plan.id) });
  if (state.activeId === plan.id) setActivePlan(undefined);
  void persist({ id: plan.id, deleted: true });
};

// Several changes in one go each start from the plan the previous one saved.
const latest = (plan: Plan) => state.plans.find((p) => p.id === plan.id) ?? plan;

/**
 * Adds or replaces (same uid) drafts and removes others, in one save: a group
 * edit of a thousand items saved, notified and stored the whole plan per item.
 * A changed existing item keeps its first known base.
 */
export const editPlan = (
  stale: Plan,
  { add = [], remove = [] }: { add?: PlanEntry[]; remove?: string[] },
) => {
  const plan = latest(stale);
  const byUid = new Map(plan.entries.map((e) => [e.event.uid, e]));
  for (const uid of remove) byUid.delete(uid);
  for (const entry of add) {
    const previous = byUid.get(entry.event.uid);
    // Re-added at the end, as the newest draft.
    byUid.delete(entry.event.uid);
    byUid.set(entry.event.uid, {
      ...entry,
      basedOn: previous?.basedOn ?? entry.basedOn,
      photos: entry.photos ?? previous?.photos,
    });
  }
  save({ ...plan, entries: [...byUid.values()] });
};

export const addToPlan = (stale: Plan, entry: PlanEntry) => editPlan(stale, { add: [entry] });

/** The plan's draft for `uid` as stored now, not as the last render saw it. */
export const draftOf = (stale: Plan, uid: string): PlanEntry | undefined =>
  latest(stale).entries.find((e) => e.event.uid === uid);

export const removeFromPlan = (stale: Plan, uid: string) => editPlan(stale, { remove: [uid] });

/** The plan with every draft re-issued now, keeping each one's lifetime, so receivers take it as current. */
export const reissuePlan = (plan: Plan, now = Date.now()): Plan => ({
  ...plan,
  entries: plan.entries.map((entry) => ({
    ...entry,
    event: reissueHeld(
      {
        ...entry.event,
        time: now,
        start: now,
        stale: now + (entry.event.stale - entry.event.time),
      },
      now,
    ),
  })),
});

/** Sends every draft to TAK, re-issued now; resolves to the drafts TAK confirmed. */
const sendDrafts = async (plan: Plan, whole: Plan = plan): Promise<PlanEntry[]> => {
  const nowS = Math.floor(Date.now() / 1000);
  const ends = plan.entries.filter((entry) => endsCorridor(entry, nowS));
  const endsSent = await publishAll(
    plan,
    ends.filter((entry) => !endsLater(entry, nowS)),
  );
  if (locked) return endsSent;
  // Old phones keep a version 1 corridor they hold and refuse its version 2 replacement, so a new
  // corridor goes out only once TAK has confirmed every end the plan holds, chosen or not.
  const allEnded =
    endsSent.length === ends.length &&
    whole.entries.every((entry) => plan.entries.includes(entry) || !endsCorridor(entry, nowS));
  const rest = plan.entries.filter(
    (entry) =>
      !ends.includes(entry) &&
      (allEnded || !isNewCorridor(entry, nowS)) &&
      !replacesOpen(entry, whole, nowS),
  );
  return [...endsSent, ...(await publishAll(plan, rest))];
};

/** Sends the entries, re-issued now; resolves to those TAK confirmed. */
const publishAll = async (plan: Plan, entries: PlanEntry[]): Promise<PlanEntry[]> => {
  const reissued = reissuePlan({ ...plan, entries }).entries;
  const results = await Promise.all(reissued.map((entry) => publish(entry.event)));
  return entries.filter((_, i) => results[i]);
};

const corridorOf = (entry: PlanEntry) => {
  const change = toChange(entry.event);
  return change?.kind === "upsert" ? change.item.corridor : undefined;
};

// By content alone: a plan imported from a file has lost what each draft was based on. Ended by the
// stamp it was written with too, which a clock set back since then still counts.
const endsCorridor = (entry: PlanEntry, nowS: number) => {
  const corridor = corridorOf(entry);
  const stampS = Math.floor(entry.event.time / 1000);
  return !!corridor && stateAt(corridor, Math.max(nowS, stampS)) === "ended";
};

/** An end written while this computer's clock ran ahead: phones would keep the corridor open till then. */
const endsLater = (entry: PlanEntry, nowS: number) => {
  const corridor = corridorOf(entry);
  return !!corridor && endsCorridor(entry, nowS) && stateAt(corridor, nowS) !== "ended";
};

const nameOf = (entry: PlanEntry) => {
  const change = toChange(entry.event);
  return (change?.kind === "upsert" && change.item.callsign) || entry.event.uid;
};

const isNewCorridor = (entry: PlanEntry, nowS: number) =>
  !!corridorOf(entry) && entry.basedOn === undefined && !endsCorridor(entry, nowS);

/** A replacement whose old corridor neither has its end in the plan nor has ended on TAK. */
const replacesOpen = (entry: PlanEntry, whole: Plan, nowS: number) => {
  const old = entry.replaces;
  if (!old || whole.entries.some((e) => e.event.uid === old && endsCorridor(e, nowS))) return false;
  const held = takStore.get(old)?.corridor;
  return !held || stateAt(held, nowS) !== "ended";
};

/** The plan with its corridor ends first, as phones must take them before any replacement. */
export const endsFirst = (plan: Plan): Plan => {
  const nowS = Math.floor(Date.now() / 1000);
  const ends = plan.entries.filter((entry) => endsCorridor(entry, nowS));
  return { ...plan, entries: [...ends, ...plan.entries.filter((e) => !ends.includes(e))] };
};

/**
 * Why the drafts of `uids` (all without) can't go out as chosen, or undefined when they can: a new
 * corridor without the end of one the plan holds would leave old phones with both open, and an end
 * stamped ahead of this computer's clock would keep its corridor open on them.
 */
export const replacementProblem = (whole: Plan, uids?: ReadonlySet<string>): string | undefined => {
  const nowS = Math.floor(Date.now() / 1000);
  const chosen = (entry: PlanEntry) => !uids || uids.has(entry.event.uid);
  const late = whole.entries.find((entry) => chosen(entry) && endsLater(entry, nowS));
  if (late)
    return `The end of ${nameOf(late)} was written while this computer's clock ran ahead, so phones would keep it open. Remove its draft and end it again.`;
  const orphan = whole.entries.find((entry) => chosen(entry) && replacesOpen(entry, whole, nowS));
  if (orphan)
    return `${nameOf(orphan)} replaces a corridor that hasn't ended on TAK and whose end isn't in the plan. End that corridor first, or remove this draft.`;
  const endLeft = whole.entries.some((entry) => !chosen(entry) && endsCorridor(entry, nowS));
  const newChosen = whole.entries.some((entry) => chosen(entry) && isNewCorridor(entry, nowS));
  return endLeft && newChosen
    ? "Choose the corridor's end too: a new corridor goes out only with the end of the one it replaces."
    : undefined;
};

/** Why the item's draft can't be sent on its own from any plan, or undefined when it can. */
export const draftSendProblem = (uid: string): string | undefined =>
  state.plans
    .filter((plan) => plan.entries.some((entry) => entry.event.uid === uid))
    .map((plan) => replacementProblem(plan, new Set([uid])))
    .find(Boolean);

// The whole draft: two tabs can make different edits of an item in the same millisecond.
const draftKey = ({ photos, ...entry }: PlanEntry) =>
  JSON.stringify([entry, photos?.map((f) => [f.name, f.size, f.lastModified])]);

const dropFromPlan = (plan: Plan, done: ReadonlySet<PlanEntry>) => {
  // Drafts added or changed while publishing aren't the ones that were done: keep them.
  // By content, not identity: another tab's save replaces every entry with a copy.
  const doneKeys = new Set([...done].map(draftKey));
  const current = state.plans.find((p) => p.id === plan.id);
  if (current)
    save({ ...current, entries: current.entries.filter((e) => !doneKeys.has(draftKey(e))) });
};

/** Whether the server still names the account these drafts belong to; checked before anything leaves the browser. */
export const accountVerified = async () => {
  if (!owner || locked) return false;
  try {
    return bindPlanAccount(await verifiedCallsign());
  } catch {
    return false;
  }
};

export const planAccountVerified = async (plan: Plan) =>
  (await accountVerified()) && state.plans.some((p) => p.id === plan.id);

/** The plan narrowed to the drafts of `uids`; every draft without them. */
export const planSubset = (plan: Plan, uids?: ReadonlySet<string>): Plan =>
  uids ? { ...plan, entries: plan.entries.filter((e) => uids.has(e.event.uid)) } : plan;

/**
 * Broadcasts the drafts of `uids` (all without) to TAK, re-issued now, CoT
 * only: photos stay here. Drafts TAK confirms leave the plan; the rest stay so
 * nothing is lost. Returns how many went out, those events, and for each that replaced a corridor,
 * the uid of the one it replaced.
 */
export const publishPlan = async (
  whole: Plan,
  uids?: ReadonlySet<string>,
): Promise<{
  sent: number;
  kept: number;
  published: CotEvent[];
  replaces: Record<string, string>;
}> => {
  const plan = planSubset(whole, uids);
  if (!(await planAccountVerified(plan)))
    return { sent: 0, kept: plan.entries.length, published: [], replaces: {} };
  const published = await sendDrafts(plan, whole);
  if (!locked) dropFromPlan(plan, new Set(published));
  // A changed account must not have feeds written in the old one's name.
  const told = locked ? [] : published;
  return {
    sent: published.length,
    kept: plan.entries.length - published.length,
    published: told.map((entry) => entry.event),
    replaces: Object.fromEntries(
      told.flatMap((entry) => (entry.replaces ? [[entry.event.uid, entry.replaces]] : [])),
    ),
  };
};

/**
 * A zip path segment from a uid. Uids come from TAK or imported files, and a
 * receiver extracting `../` or `/` would write outside the package.
 */
export const safeZipName = (s: string) =>
  s.replace(/[^A-Za-z0-9._-]/g, "_").replace(/\.{2,}|^\./g, "_") || "_";

/** The plan as an ATAK data package: one CoT file per item, importable in ATAK or another browser. */
export const exportPlan = (plan: Plan): Blob => {
  const files: Record<string, Uint8Array> = {};
  const contents = plan.entries
    .map(({ event }, i) => {
      const dir = `${i}-${safeZipName(event.uid)}`;
      const entry = `${dir}/${dir}.cot`;
      files[entry] = strToU8(serializeCot(event));
      return `<Content ignore="false" zipEntry="${escapeXml(entry)}"><Parameter name="uid" value="${escapeXml(event.uid)}"/></Content>`;
    })
    .join("");
  files["MANIFEST/manifest.xml"] = strToU8(
    `<MissionPackageManifest version="2"><Configuration><Parameter name="uid" value="${escapeXml(plan.id)}"/><Parameter name="name" value="${escapeXml(plan.name)}"/></Configuration><Contents>${contents}</Contents></MissionPackageManifest>`,
  );
  return new Blob([zipSync(files).slice()], { type: "application/zip" });
};

export const MAX_PACKAGE_BYTES = 50 * 1_048_576;
const MAX_COT_BYTES = 1_048_576;

/**
 * The accepted entries of a zip from elsewhere, refusing one that expands
 * past the limits. Entries not accepted are never decompressed.
 */
export const unzipLimited = (
  zip: Uint8Array,
  accept: (path: string) => boolean,
  maxEntryBytes = MAX_COT_BYTES,
): Record<string, Uint8Array> =>
  unzipCapped(zip, (file) => accept(file.name), {
    maxEntryBytes,
    maxTotalBytes: MAX_PACKAGE_BYTES,
  });

export const isCot = (path: string) => path.toLowerCase().endsWith(".cot");

/**
 * Only map items become drafts: a file from elsewhere must not be able to
 * make the user publish deletes or other control messages under their own name.
 */
export const planFromEvents = (name: string, events: CotEvent[]): Plan => {
  const entries = events
    .filter((event) => toChange(event)?.kind === "upsert")
    .map((event) => ({ event }));
  return save({ ...createPlan(name), entries });
};

/** The CoT in a data package (ours or ATAK's). */
const packageEvents = (files: Record<string, Uint8Array>): CotEvent[] =>
  Object.entries(files)
    .filter(([path]) => isCot(path))
    .flatMap(([, bytes]) => parseCotXml(strFromU8(bytes)));

const kmzToKml = (zip: Uint8Array) => {
  const files = unzipLimited(zip, (path) => path.toLowerCase().endsWith(".kml"), MAX_PACKAGE_BYTES);
  // Google Earth reads doc.kml, or else the first KML in the archive.
  const kml = files["doc.kml"] ?? Object.values(files)[0];
  if (!kml) throw new Error("No KML in the KMZ");
  return strFromU8(kml);
};

const isShp = (path: string) => /\.shp$/i.test(path);

/** macOS zips carry AppleDouble copies (`__MACOSX/`, `._x.shp`) that aren't the real files. */
const isShapefilePart = (path: string) =>
  /\.(shp|dbf|prj|cpg)$/i.test(path) && !/(^|\/)(__MACOSX\/|\._)/.test(path);

/** Every layer among the files: each .shp with its same-named .dbf, .prj and .cpg. */
const shapefileEvents = async (
  files: Record<string, Uint8Array>,
  sender: Sender,
): Promise<CotEvent[]> => {
  // Its .prj reprojection needs proj4, which is too big to load with the map.
  const { readShapefile } = await import("./shapefile.ts");
  const byPath = new Map(Object.entries(files).map(([path, bytes]) => [path.toLowerCase(), bytes]));
  const features = Object.keys(files)
    .filter(isShp)
    .flatMap((shpPath) => {
      const sibling = (ext: string) => byPath.get(`${shpPath.slice(0, -3)}${ext}`.toLowerCase());
      const text = (ext: string) => {
        const bytes = sibling(ext);
        return bytes && strFromU8(bytes);
      };
      const shp = files[shpPath] as Uint8Array;
      return readShapefile({ shp, dbf: sibling("dbf"), prj: text("prj"), cpg: text("cpg") })
        .features;
    });
  return geojsonToEvents({ type: "FeatureCollection", features }, sender);
};

export const IMPORT_ACCEPT = ".zip,.kml,.kmz,.gpx,.geojson,.json,.shp,.shx,.dbf,.prj,.cpg";

const stem = (file: File) => file.name.replace(/\.[^.]*$/, "");

/**
 * A plan from a data package, KML/KMZ, GPX, GeoJSON or shapefile (zipped, or
 * its .shp picked together with the .dbf and .prj); drawings name `sender` as
 * their creator.
 */
export const importPlan = async (files: File[], sender: Sender): Promise<Plan> => {
  if (files.reduce((sum, f) => sum + f.size, 0) > MAX_PACKAGE_BYTES)
    throw new Error("File is too large to import");
  const shp = files.find((f) => isShp(f.name));
  if (shp) {
    const loose = Object.fromEntries(
      await Promise.all(files.map(async (f) => [f.name, new Uint8Array(await f.arrayBuffer())])),
    );
    return planFromEvents(stem(shp), await shapefileEvents(loose, sender));
  }
  const [file] = files;
  if (!file || files.length > 1)
    throw new Error("Import one file at a time, or a shapefile's .shp with its .dbf and .prj");
  const extension = file.name.match(/\.([^.]*)$/)?.[1]?.toLowerCase();
  const name = stem(file);
  if (extension === "kml") return planFromEvents(name, kmlToEvents(await file.text(), sender));
  if (extension === "gpx") return planFromEvents(name, gpxToEvents(await file.text(), sender));
  if (extension === "geojson" || extension === "json")
    return planFromEvents(name, geojsonToEvents(await file.text(), sender));
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (extension === "kmz") return planFromEvents(name, kmlToEvents(kmzToKml(bytes), sender));
  const shapefile = unzipLimited(bytes, isShapefilePart, MAX_PACKAGE_BYTES);
  if (Object.keys(shapefile).some(isShp))
    return planFromEvents(name, await shapefileEvents(shapefile, sender));
  return planFromEvents(name, packageEvents(unzipLimited(bytes, isCot)));
};
