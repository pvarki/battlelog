import { createElement, isValidElement } from "react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { en } from "./en.ts";
import {
  CATALOGS,
  LANGUAGES,
  type MessageKey,
  parseLanguage,
  pickLanguage,
  translate,
  tx,
} from "./index.ts";

test("parseLanguage takes the primary subtag of a supported language", () => {
  expect(parseLanguage("fi")).toBe("fi");
  expect(parseLanguage("fi-FI")).toBe("fi");
  expect(parseLanguage(" SV_se ")).toBe("sv");
  expect(parseLanguage("en-US")).toBe("en");
  expect(parseLanguage("de")).toBeUndefined();
  expect(parseLanguage("")).toBeUndefined();
  expect(parseLanguage(null)).toBeUndefined();
});

test("pickLanguage prefers the Deploy App link, then the cookie, then the browser", () => {
  expect(pickLanguage({ param: "sv", cookie: "fi", browser: ["en"] })).toBe("sv");
  expect(pickLanguage({ param: null, cookie: "fi", browser: ["sv"] })).toBe("fi");
  expect(pickLanguage({ param: "xx", cookie: "fi" })).toBe("fi");
  expect(pickLanguage({ browser: ["de-DE", "sv-FI", "fi"] })).toBe("sv");
  expect(pickLanguage({ cookie: "xx", browser: ["de"] })).toBe("en");
  expect(pickLanguage({})).toBe("en");
});

test("translate fills placeholders and keeps unknown ones", () => {
  expect(translate("en", "chat.seenBy", { names: "Ann, Bo" })).toBe("Seen by Ann, Bo");
  expect(translate("fi", "chat.typingTwo", { a: "Ann" })).toBe("Ann ja {b} kirjoittavat…");
});

test("translate picks the plural form by count", () => {
  expect(translate("en", "chat.replyCount", { count: 1 })).toBe("1 reply");
  expect(translate("en", "chat.replyCount", { count: 2 })).toBe("2 replies");
  expect(translate("fi", "chat.unseen", { count: 1 })).toBe("↓ 1 uusi viesti");
  expect(translate("fi", "chat.unseen", { count: 0 })).toBe("↓ 0 uutta viestiä");
});

test("tx puts markup in place of placeholders", () => {
  const parts = tx("chat.replyingTo", { name: createElement("b", null, "Ann"), preview: "hi" });
  expect(parts[0]).toBe("Replying to ");
  expect(isValidElement(parts[1])).toBe(true);
  expect(parts[2]).toBe(": ");
});

type Entry = string | { one: string; other: string };
const placeholders = (entry: Entry): string[] => {
  const texts = typeof entry === "string" ? [entry] : [entry.one, entry.other];
  const names = texts.flatMap((text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? ""));
  return [...new Set(names)].sort();
};

describe.each(LANGUAGES)("the %s catalog", (lang) => {
  const catalog: Record<string, Entry> = CATALOGS[lang];

  test("has the English keys, placeholders and plural shapes", () => {
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en) as MessageKey[]) {
      const source: Entry = en[key];
      const target = catalog[key] as Entry;
      expect(typeof target, key).toBe(typeof source);
      expect(placeholders(target), key).toEqual(placeholders(source));
    }
  });

  test("has no empty messages", () => {
    for (const [key, entry] of Object.entries(catalog)) {
      const texts = typeof entry === "string" ? [entry] : [entry.one, entry.other];
      for (const text of texts) expect(text.trim(), key).not.toBe("");
    }
  });
});

describe("language detection at page load", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  const load = async (href: string, cookie = "") => {
    const written: string[] = [];
    const urls: string[] = [];
    vi.stubGlobal("document", {
      get cookie() {
        return cookie;
      },
      set cookie(value: string) {
        written.push(value);
      },
      documentElement: { lang: "" },
    });
    vi.stubGlobal("location", new URL(href));
    vi.stubGlobal("history", {
      state: null,
      replaceState: (_state: unknown, _title: string, url: URL) => urls.push(String(url)),
    });
    vi.stubGlobal("navigator", { languages: ["en-US"] });
    vi.resetModules();
    const { language } = await import("./index.ts");
    return { language, written, urls, htmlLang: document.documentElement.lang };
  };

  test("the Deploy App's lang wins, is saved, and leaves the URL", async () => {
    const result = await load("https://bl.example.test/d/1?lang=fi-FI&x=1", "battlelog.lang=sv");
    expect(result).toEqual({
      language: "fi",
      written: ["battlelog.lang=fi; Path=/; Max-Age=31536000; SameSite=Lax; Secure"],
      urls: ["https://bl.example.test/d/1?x=1"],
      htmlLang: "fi",
    });
  });

  test("an unsupported lang is dropped from the URL without replacing the saved choice", async () => {
    const result = await load("http://localhost:5173/?lang=de", "a=1; battlelog.lang=sv");
    expect(result).toEqual({
      language: "sv",
      written: [],
      urls: ["http://localhost:5173/"],
      htmlLang: "sv",
    });
  });

  test("without a lang the URL is left alone", async () => {
    const result = await load("http://localhost:5173/events");
    expect(result).toEqual({ language: "en", written: [], urls: [], htmlLang: "en" });
  });
});
