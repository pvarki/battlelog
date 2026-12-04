import { expect, test } from "vitest";
import descriptor, { embeddableUrl, isAppOrigin, sandboxFor } from "./widget.ts";

const parse = (config: unknown) => descriptor.configSchema.safeParse(config);

test("defaultConfig and an empty config validate", () => {
  expect(parse(descriptor.defaultConfig).success).toBe(true);
  expect(parse({})).toMatchObject({ success: true, data: { url: "", sandbox: "standard" } });
});

test("only absolute http(s) URLs are embeddable", () => {
  expect(embeddableUrl("https://example.com/x?y=1")?.href).toBe("https://example.com/x?y=1");
  expect(embeddableUrl("  http://intranet:8080/  ")?.host).toBe("intranet:8080");
  for (const bad of [
    "",
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "data:text/html,<h1>x</h1>",
    "blob:https://example.com/uuid",
    "file:///etc/passwd",
    "/relative/path",
    "example.com",
    "https://",
    "not a url",
  ]) {
    expect(embeddableUrl(bad), bad).toBeNull();
  }
});

test("sandbox levels map to attributes", () => {
  expect(sandboxFor("strict")).toBe("");
  expect(sandboxFor("standard")).toBe(
    "allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox",
  );
});

test("only BattleLog's exact origin counts as its own", () => {
  const app = "https://battlelog.example.com";
  const own = (raw: string) => isAppOrigin(new URL(raw), app);
  expect(own("https://battlelog.example.com/")).toBe(true);
  expect(own("https://battlelog.example.com/api/v1/events?x=1#y")).toBe(true);
  expect(own("https://BATTLELOG.example.com:443/")).toBe(true);
  expect(own("https://battlelog.example.com:8443/")).toBe(false);
  expect(own("http://battlelog.example.com/")).toBe(false);
  expect(own("https://sub.battlelog.example.com/")).toBe(false);
  expect(own("https://example.com/")).toBe(false);
  expect(isAppOrigin(new URL("http://localhost:5173/x"), "http://localhost:5173")).toBe(true);
  expect(isAppOrigin(new URL("http://localhost:3000/x"), "http://localhost:5173")).toBe(false);
});

test("schema rejects unknown sandbox values and unknown keys", () => {
  expect(parse({ url: "https://x", sandbox: "strict" }).success).toBe(true);
  expect(parse({ url: "https://x", sandbox: "trusted" }).success).toBe(false);
  expect(parse({ url: "https://x", sandbox: "" }).success).toBe(false);
  expect(parse({ url: "https://x", allowSameOrigin: true }).success).toBe(false);
});

test("auto-refresh is optional and bounded", () => {
  expect(parse({ url: "https://x", refreshSeconds: 10 }).success).toBe(true);
  expect(parse({ url: "https://x", refreshSeconds: 3600 }).success).toBe(true);
  expect(parse({ url: "https://x", refreshSeconds: 9 }).success).toBe(false);
  expect(parse({ url: "https://x", refreshSeconds: 3601 }).success).toBe(false);
  expect(parse({ url: "https://x", refreshSeconds: 30.5 }).success).toBe(false);
});
