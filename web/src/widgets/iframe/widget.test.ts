import { expect, test } from "vitest";
import descriptor, { embeddableUrl, sandboxFor } from "./widget.ts";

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

test("sandbox levels map to attributes and never allow same-origin", () => {
  expect(sandboxFor("strict")).toBe("");
  expect(sandboxFor("standard")).toBe(
    "allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox",
  );
  expect(sandboxFor("standard")).not.toContain("allow-same-origin");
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
