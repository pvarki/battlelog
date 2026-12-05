import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  deletePackageRequest,
  deleteTakPackage,
  isOwnPackage,
  syncDeleteRequest,
  type TakPackage,
} from "./import.ts";

const hash = "a".repeat(64);
const pkg: TakPackage = {
  hash,
  name: "Kaikki.zip",
  size: 1013,
  by: "Eversti",
  submitted: "2026-10-14T08:00:00Z",
  creatorUid: "ANDROID-1",
};

test("only packages TAK says this user submitted count as theirs", () => {
  expect(isOwnPackage(pkg, "Eversti")).toBe(true);
  // The creator uid is the uploader's claim, so it never makes a package ours.
  expect(isOwnPackage({ ...pkg, by: "eetu", creatorUid: "BattleLog-Eversti" }, "Eversti")).toBe(
    false,
  );
  expect(isOwnPackage({ ...pkg, by: "" }, "")).toBe(false);
});

test("a package is deleted by its hash", () => {
  expect(deletePackageRequest(hash)).toEqual({
    method: "DELETE",
    path: `/Marti/api/files/${hash}`,
  });
  expect(syncDeleteRequest(hash)).toEqual({
    method: "POST",
    path: `/Marti/sync/delete?Hash=${hash}`,
  });
});

// TAK's address comes from the deployment; without one, it is read off `window`, which tests lack.
beforeEach(() => {
  vi.stubEnv("VITE_PVARKI_DEPLOYMENT", "deployment.test");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const search = (hashes: string[]) =>
  JSON.stringify({ results: hashes.map((Hash) => ({ Hash, Name: "x.zip" })) });

test("a TAK without the files API deletes through sync, and the list confirms it", async () => {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    calls.push(
      `${init?.method ?? "GET"} ${new URL(url, "https://tak.test").pathname.replace(/^.*(?=\/Marti)/, "")}`,
    );
    if (init?.method === "DELETE") return new Response("", { status: 405 });
    return new Response(init?.method === "POST" ? "" : search(["b".repeat(64)]));
  });
  expect((await deleteTakPackage(hash)).map((p) => p.hash)).toEqual(["b".repeat(64)]);
  expect(calls).toEqual([
    `DELETE /Marti/api/files/${hash}`,
    "POST /Marti/sync/delete",
    "GET /Marti/sync/search",
  ]);
});

test("a package still listed after the delete fails it", async () => {
  vi.stubGlobal("fetch", async () => new Response(search([hash])));
  await expect(deleteTakPackage(hash)).rejects.toThrow(/didn't confirm/);
});
