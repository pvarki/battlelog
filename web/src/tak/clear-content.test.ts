// @vitest-environment happy-dom
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import {
  clearPendingTakData,
  clearTakData,
  TAK_CACHES,
  TAK_DATABASES,
  TAK_DIRECTORIES,
  TAK_KEY_PREFIX,
} from "./clear-content.ts";

const sources = (dir: string): { path: string; text: string }[] =>
  readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((f) => f.isFile() && /\.tsx?$/.test(f.name) && !f.name.includes(".test."))
    .map((f) => {
      const path = join(f.parentPath, f.name);
      return { path, text: readFileSync(path, "utf8") };
    });

const takSources = sources(import.meta.dirname);
const viteConfig = readFileSync(join(import.meta.dirname, "../../vite.config.ts"), "utf8");

/** The names a store call opens, a literal or a constant of the same file. */
const namesOpenedBy = (call: string, text: string) =>
  [...text.matchAll(new RegExp(`${call}\\(\\s*([\\w"'\`.-]+)`, "g"))].map(([, arg = ""]) =>
    /^\w+$/.test(arg)
      ? text.match(new RegExp(`const ${arg} = ["'\`]([^"'\`]+)`))?.[1]
      : arg.slice(1, -1),
  );

test("every localStorage key in the TAK client sits under the cleared prefix", () => {
  const keys = takSources.flatMap(({ text }) =>
    [...text.matchAll(/["'`](battlelog\.[^"'`$]*)/g)].map(([, key]) => key),
  );
  expect(keys.length).toBeGreaterThan(20);
  expect(keys.filter((key) => !key?.startsWith(TAK_KEY_PREFIX))).toEqual([]);
});

test("every IndexedDB database, OPFS directory and cache the TAK client opens is cleared", () => {
  const opened = (call: string) => takSources.flatMap(({ text }) => namesOpenedBy(call, text));
  const databases = opened("indexedDB\\.open");
  expect(databases.length).toBeGreaterThanOrEqual(3);
  expect(databases.filter((name) => !TAK_DATABASES.includes(name ?? ""))).toEqual([]);
  const directories = opened("getDirectoryHandle");
  expect(directories.length).toBeGreaterThan(0);
  expect(directories.filter((name) => !TAK_DIRECTORIES.includes(name ?? ""))).toEqual([]);
  const caches = [
    ...opened("caches\\.open"),
    ...[...viteConfig.matchAll(/cacheName:\s*["'`]([^"'`]+)/g)].map(([, name]) => name),
  ];
  expect(caches.filter((name) => !TAK_CACHES.includes(name ?? ""))).toEqual([]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
  sessionStorage.clear();
});

const stubStores = (listed: string[], failing = "") => {
  const deleted: string[] = [];
  vi.stubGlobal("indexedDB", {
    databases: async () => listed.map((name) => ({ name, version: 1 })),
    deleteDatabase: (name: string) => {
      const request: Partial<IDBOpenDBRequest> = {};
      queueMicrotask(() => {
        deleted.push(name);
        (name === failing ? request.onerror : request.onsuccess)?.call(
          request as IDBOpenDBRequest,
          new Event(""),
        );
      });
      return request;
    },
  });
  const root = {
    removeEntry: async (name: string) => {
      deleted.push(`opfs:${name}`);
    },
  };
  vi.stubGlobal("navigator", { storage: { getDirectory: async () => root } });
  vi.stubGlobal("caches", {
    delete: async (name: string) => {
      deleted.push(`cache:${name}`);
      return true;
    },
  });
  return deleted;
};

test("clears TAK keys, databases (listed or known), offline maps and tiles; leaves the rest", async () => {
  localStorage.setItem("battlelog.tak.view", "{}");
  localStorage.setItem("battlelog.tak.notices|x", "[]");
  localStorage.setItem("battlelog.favorites", "[]");
  localStorage.setItem("battlelog.matrix.session", "{}");
  const deleted = stubStores(["battlelog-tak-new", "battlelog-events-cache"]);

  expect(await clearTakData()).toEqual([]);

  expect(Object.keys(localStorage).sort()).toEqual([
    "battlelog.favorites",
    "battlelog.matrix.session",
  ]);
  expect(deleted.sort()).toEqual(
    [
      ...TAK_DATABASES,
      "battlelog-tak-new",
      ...TAK_DIRECTORIES.map((d) => `opfs:${d}`),
      ...TAK_CACHES.map((c) => `cache:${c}`),
    ].sort(),
  );
});

test("names what it couldn't delete", async () => {
  stubStores([], "battlelog-tak-plans");
  expect(await clearTakData()).toEqual(["battlelog-tak-plans"]);
});

test("wipes only when a reload asked for it, and once", async () => {
  localStorage.setItem("battlelog.tak.view", "{}");
  stubStores([]);
  expect(await clearPendingTakData()).toBeUndefined();
  expect(localStorage.getItem("battlelog.tak.view")).toBe("{}");

  sessionStorage.setItem("battlelog.tak.clearPending", "1");
  expect(await clearPendingTakData()).toEqual([]);
  expect(localStorage.getItem("battlelog.tak.view")).toBeNull();
  expect(await clearPendingTakData()).toBeUndefined();
});
