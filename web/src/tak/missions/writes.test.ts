import { afterEach, expect, test, vi } from "vitest";
import type { Mission } from "./missions.ts";
import {
  addContentsRequest,
  AREA_STAYS,
  canDelete,
  canWriteAs,
  copyMissionRequest,
  createMissionRequest,
  deleteMissionRequest,
  inviteRequest,
  logEntryRequest,
  type NewMission,
  parseSubscription,
  removeContentRequest,
  removeItem,
  removePasswordRequest,
  sameKeywords,
  setKeywordsRequest,
  setPasswordRequest,
  setRoleRequest,
  subscribeDeniedMessage,
  subscriptionPath,
  uninviteRequest,
} from "./writes.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

// Shapes verified against the dev TAK (5.8).
const me = "BattleOps-Eversti";

test("create and delete name the client uid as creator", () => {
  expect(createMissionRequest("Oulu tuho", { description: "Kohteet" }, me)).toEqual({
    method: "PUT",
    path: "/Marti/api/missions/Oulu%20tuho?creatorUid=BattleOps-Eversti&description=Kohteet&tool=public",
  });
  expect(deleteMissionRequest("a/b", me)).toEqual({
    method: "DELETE",
    path: "/Marti/api/missions/a%2Fb?creatorUid=BattleOps-Eversti",
  });
});

test("a new mission may have a default role, a password and be invite-only", () => {
  const settings: NewMission = {
    defaultRole: "MISSION_READONLY_SUBSCRIBER",
    password: "s&1", // pragma: allowlist secret
    inviteOnly: true,
  };
  expect(createMissionRequest("BO", settings, me).path).toBe(
    "/Marti/api/missions/BO?creatorUid=BattleOps-Eversti&description=&tool=public&password=s%261&defaultRole=MISSION_READONLY_SUBSCRIBER&inviteOnly=true",
  );
  expect(createMissionRequest("BO", { password: "", inviteOnly: false }, me).path).toBe(
    "/Marti/api/missions/BO?creatorUid=BattleOps-Eversti&description=&tool=public",
  );
});

test("a new mission names each group that can see it and when it expires", () => {
  const path = createMissionRequest(
    "BO",
    { groups: ["Kotka-1", "HQ"], expiration: 1_800_000_000 },
    me,
  ).path;
  expect(path).toBe(
    "/Marti/api/missions/BO?creatorUid=BattleOps-Eversti&description=&tool=public&expiration=1800000000&group=Kotka-1&group=HQ",
  );
});

test("subscriptions are per client uid, with the password when there is one", () => {
  expect(subscriptionPath("RECON", me)).toBe(
    "/Marti/api/missions/RECON/subscription?uid=BattleOps-Eversti",
  );
  expect(subscriptionPath("RECON", me, "p w")).toBe(
    "/Marti/api/missions/RECON/subscription?uid=BattleOps-Eversti&password=p+w",
  );
});

test("owners set roles, invitations and the password", () => {
  expect(setRoleRequest("RECON", "ANDROID-1", "MISSION_READONLY_SUBSCRIBER")).toEqual({
    method: "PUT",
    path: "/Marti/api/missions/RECON/role?clientUid=ANDROID-1&role=MISSION_READONLY_SUBSCRIBER",
  });
  expect(inviteRequest("RECON", "callsign", "Eetu/2", "MISSION_SUBSCRIBER", me)).toEqual({
    method: "PUT",
    path: "/Marti/api/missions/RECON/invite/callsign/Eetu%2F2?creatorUid=BattleOps-Eversti&role=MISSION_SUBSCRIBER",
  });
  expect(uninviteRequest("RECON", "group", "__ANON__", me)).toEqual({
    method: "DELETE",
    path: "/Marti/api/missions/RECON/invite/group/__ANON__?creatorUid=BattleOps-Eversti",
  });
  expect(setPasswordRequest("RECON", "salainen", me)).toEqual({
    method: "PUT",
    path: "/Marti/api/missions/RECON/password?password=salainen&creatorUid=BattleOps-Eversti",
  });
  expect(removePasswordRequest("RECON", me)).toEqual({
    method: "DELETE",
    path: "/Marti/api/missions/RECON/password?creatorUid=BattleOps-Eversti",
  });
});

test("items and files are added in the body and removed by query", () => {
  expect(addContentsRequest("RECON", { uids: ["u1"] }, me)).toEqual({
    method: "PUT",
    path: "/Marti/api/missions/RECON/contents?creatorUid=BattleOps-Eversti",
    body: { uids: ["u1"] },
  });
  expect(addContentsRequest("RECON", { uids: ["u1", "u2"] }, me).body).toEqual({
    uids: ["u1", "u2"],
  });
  expect(removeContentRequest("RECON", { hash: "ab12" }, me).path).toBe(
    "/Marti/api/missions/RECON/contents?hash=ab12&creatorUid=BattleOps-Eversti",
  );
  expect(removeContentRequest("RECON", { uid: "u 1" }, me).path).toBe(
    "/Marti/api/missions/RECON/contents?uid=u+1&creatorUid=BattleOps-Eversti",
  );
});

test("log entries name their mission in the body", () => {
  expect(logEntryRequest("RECON", "Kontakti", me, Date.parse("2026-10-13T19:05:00Z"))).toEqual({
    method: "POST",
    path: "/Marti/api/missions/logs/entries",
    body: {
      dtg: "2026-10-13T19:05:00.000Z",
      content: "Kontakti",
      creatorUid: me,
      missionNames: ["RECON"],
    },
  });
});

test("keywords are replaced as a JSON list and compared as a set", () => {
  expect(setKeywordsRequest("RECON", ["#RECON", "Oulu"], me)).toEqual({
    method: "PUT",
    path: "/Marti/api/missions/RECON/keywords?creatorUid=BattleOps-Eversti",
    body: ["#RECON", "Oulu"],
  });
  expect(sameKeywords(["a", "b"], ["b", "a"])).toBe(true);
  expect(sameKeywords(["a"], ["a", "b"])).toBe(false);
  expect(sameKeywords([], [])).toBe(true);
});

test("a copy names its new name, and the default role and password when set", () => {
  expect(copyMissionRequest("RECON", "RECON 2", me, {})).toEqual({
    method: "PUT",
    path: "/Marti/api/missions/RECON/copy?creatorUid=BattleOps-Eversti&copyName=RECON+2",
  });
  const settings = {
    defaultRole: "MISSION_SUBSCRIBER",
    password: "p&w", // pragma: allowlist secret
  } as const;
  expect(copyMissionRequest("a/b", "c", me, settings).path).toBe(
    "/Marti/api/missions/a%2Fb/copy?creatorUid=BattleOps-Eversti&copyName=c&defaultRole=MISSION_SUBSCRIBER&password=p%26w",
  );
});

test("the token and role come from a subscription or the created mission", () => {
  expect(
    parseSubscription({
      data: { token: "t1", clientUid: me, role: { type: "MISSION_OWNER", permissions: [] } },
    }),
  ).toEqual({ token: "t1", role: "MISSION_OWNER" });
  expect(parseSubscription({ data: [{ name: "BO", token: "t2" }] })).toEqual({ token: "t2" });
  expect(parseSubscription({ data: { token: "t3", role: { type: "ADMIN" } } })).toEqual({
    token: "t3",
  });
  expect(parseSubscription({ data: [{ name: "BO" }] })).toBeUndefined();
  expect(parseSubscription({ status: "NOT_FOUND" })).toBeUndefined();
  expect(parseSubscription(null)).toBeUndefined();
});

test("the creator and owners may delete", () => {
  const mission = { creatorUid: me } as Mission;
  expect(canDelete(mission, me, undefined)).toBe(true);
  expect(canDelete(mission, "ANDROID-1", "MISSION_SUBSCRIBER")).toBe(false);
  expect(canDelete(mission, "ANDROID-1", "MISSION_OWNER")).toBe(true);
  expect(canDelete({} as Mission, undefined, "MISSION_OWNER")).toBe(false);
});

test("read-only subscribers can't write", () => {
  expect(canWriteAs("MISSION_READONLY_SUBSCRIBER")).toBe(false);
  expect(canWriteAs("MISSION_SUBSCRIBER")).toBe(true);
  expect(canWriteAs(undefined)).toBe(true);
});

test("a refused subscribe says what's missing", () => {
  const locked = { passwordProtected: true } as Mission;
  expect(subscribeDeniedMessage(locked, true)).toBe("TAK refused the password.");
  expect(subscribeDeniedMessage(locked, false)).toBe("The feed needs a password.");
  expect(subscribeDeniedMessage(undefined, false)).toMatch(/invite-only/);
});

test("an area is never taken out of a feed, whoever asks: nothing is sent", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const corridor = { unit: "k", t0: 0, t1: 10, by: "HQ", mod: 1, type: "air" } as const;
  await expect(removeItem("UAV", { uid: "uavops.cor.x", corridor }, me)).rejects.toThrow(
    AREA_STAYS,
  );
  expect(fetchMock).not.toHaveBeenCalled();
});
