import { describe, expect, it } from "vitest";
import { addTags, hashtagsOf, remarksParts, stickyOn, tagGroups, validateTag } from "./hashtags.ts";

describe("hashtagsOf", () => {
  it("reads tags as ATAK does: # to the next space, punctuation and newlines kept", () => {
    expect(hashtagsOf("Seen near #Bridge, moving #north\n#fast")).toEqual([
      "#Bridge,",
      "#north\n#fast",
    ]);
  });

  it("finds a tag inside a word and in a URL fragment", () => {
    expect(hashtagsOf("a#b https://x/y#frag ##c")).toEqual(["#b", "#frag", "##c"]);
  });

  it("keeps the first spelling of tags that differ only in case", () => {
    expect(hashtagsOf("#Alpha #alpha #ALPHA #beta")).toEqual(["#Alpha", "#beta"]);
  });

  it("ignores a lone #", () => {
    expect(hashtagsOf("# x #")).toEqual([]);
    expect(hashtagsOf(undefined)).toEqual([]);
  });
});

describe("remarksParts", () => {
  it("joins back to the remarks", () => {
    const remarks = "go  #north now a#b #";
    const parts = remarksParts(remarks);
    expect(parts.map((p) => p.text).join("")).toBe(remarks);
    expect(parts.filter((p) => p.tag).map((p) => p.text)).toEqual(["#north", "#b"]);
  });
});

describe("validateTag", () => {
  it("adds the # and drops spaces, as ATAK's validateTag", () => {
    expect(validateTag(" recon 1912 ")).toBe("#recon1912");
    expect(validateTag("#silta")).toBe("#silta");
  });

  it("gives nothing for an empty tag or a lone #", () => {
    expect(validateTag("  ")).toBe("");
    expect(validateTag("#")).toBe("");
  });
});

describe("addTags", () => {
  it("appends new tags after a space, as ATAK writes them", () => {
    expect(addTags("Bridge intact ", ["#silta", "#recon"])).toBe("Bridge intact #silta #recon");
    expect(addTags("", ["#silta"])).toBe("#silta");
  });

  it("leaves a tag the remarks already have, ignoring case", () => {
    expect(addTags("Near #Silta", ["#silta", "#SILTA"])).toBe("Near #Silta");
  });
});

describe("tagGroups", () => {
  it("lists each tag once with its items, alphabetically", () => {
    const a = { remarks: "#Silta #kohde" };
    const b = { remarks: "#silta" };
    const c = {};
    expect(tagGroups([a, b, c])).toEqual([
      { key: "#kohde", label: "#kohde", items: [a] },
      { key: "#silta", label: "#Silta", items: [a, b] },
    ]);
  });
});

it("stickyOn gives the tags that are on", () => {
  expect(
    stickyOn([
      { tag: "#a", on: true },
      { tag: "#b", on: false },
    ]),
  ).toEqual(["#a"]);
});
