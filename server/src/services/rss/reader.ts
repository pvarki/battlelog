import { createHash } from "node:crypto";
import { Readable } from "node:stream";
import { extract, type FeedEntry } from "@extractus/feed-extractor";
import { XMLParser } from "fast-xml-parser";
import ipaddr from "ipaddr.js";
import fetch, { FetchError, type Response as HttpResponse } from "node-fetch";
import { useAgent } from "request-filtering-agent";
import type { RssFeed } from "../../db/schema.ts";

export class FeedReadError extends Error {}

export const publicFeedUrl = (value: string): string | null => {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) return null;
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (ipaddr.isValid(host)) {
    const ip = ipaddr.process(host);
    if (ip.range() !== "unicast" || (ip.kind() === "ipv6" && !/^[23]/i.test(ip.toString())))
      return null;
  } else if (
    !host.includes(".") ||
    /(?:^|\.)(?:localhost|local|internal|intranet|lan|home\.arpa|svc|test|invalid)$/.test(host)
  ) {
    return null;
  }
  url.hash = "";
  return url.href.length <= 2048 ? url.href : null;
};

type FeedSource = Pick<RssFeed, "url" | "validatorUrl" | "etag" | "lastModified">;
type Validators = Pick<RssFeed, "validatorUrl" | "etag" | "lastModified">;
export type RssItem = { key: string; title: string; link: string | null; published: Date | null };
export type PullResult = Validators &
  ({ unchanged: true } | { unchanged: false; title: string | null; items: RssItem[] });

// Keep the publisher's ID. The reader also synthesizes an id when none exists,
// which would make undated, linkless items indistinguishable from one another.
const publisherId = (raw: Record<string, unknown>) => {
  const id = raw.guid ?? raw.id ?? raw["@_rdf:about"];
  const text = typeof id === "object" && id !== null && "#text" in id ? id["#text"] : id;
  return typeof text === "string" ? text.trim() : "";
};

const normalizeItem = (entry: FeedEntry): RssItem | null => {
  const title = (entry.title ?? "").replace(/\s+/gu, " ").trim();
  const article = typeof entry.articleUrl === "string" ? entry.articleUrl : entry.link;
  const url = article && URL.canParse(article) ? new URL(article) : null;
  const link =
    url && ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
      ? url.href
      : null;
  const published = entry.published ? new Date(entry.published) : null;
  const id = entry.publisherId;
  if (!id && !link && !title) return null;
  const identity = id
    ? ["id", id]
    : link
      ? ["link", link]
      : ["title", title, entry.published ?? ""];
  const key = createHash("sha256").update(JSON.stringify(identity)).digest("hex");
  return { key, title, link, published };
};

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;

// Feed-extractor 8 rejects Atom and RDF documents before their first item. Validate that narrow case
// with its own XML parser so an empty subscription can start observing the next publication.
const emptyXmlFeed = (bytes: ArrayBuffer, contentType: string) => {
  const charset = /charset=["']?([\w.-]+)/i.exec(contentType)?.[1];
  const xml = new TextDecoder(charset).decode(bytes);
  const doc = new XMLParser({ ignoreAttributes: false, parseTagValue: false }).parse(xml, true);
  const atom = doc.feed;
  const rdf = doc["rdf:RDF"];
  const channel =
    atom?.["@_xmlns"] === "http://www.w3.org/2005/Atom" && atom.entry === undefined
      ? atom
      : rdf?.["@_xmlns:rdf"] === "http://www.w3.org/1999/02/22-rdf-syntax-ns#" &&
          rdf.item === undefined
        ? rdf.channel
        : null;
  if (!channel || typeof channel !== "object") throw new Error("Unrecognized feed");
  return {
    title: typeof channel.title === "string" ? channel.title : channel.title?.["#text"],
    entries: [],
  };
};

const parseDocument = async (url: string, bytes: ArrayBuffer, contentType: string) => {
  // Publishers sometimes serve XML as text/plain. Preserve their charset and let the reader validate the XML.
  const body = new Response(bytes, {
    headers: { "content-type": contentType.replace(/^[^;]*/, "application/xml") },
  });
  try {
    const parsed = await extract(
      url,
      {
        baseUrl: url,
        xmlParserOptions: { parseTagValue: false },
        getExtraEntryFields: (raw) => {
          // Preserve the publisher's article fragment (e.g. live blog entries). The reader strips it from normalized links.
          const links = Array.isArray(raw.link) ? raw.link : [raw.link];
          const alternate = links.find(
            (link) =>
              typeof link === "string" ||
              (link && (!link["@_rel"] || link["@_rel"] === "alternate")),
          );
          const href = typeof alternate === "string" ? alternate : alternate?.["@_href"];
          return {
            publisherId: publisherId(raw),
            articleUrl: href && URL.canParse(href, url) ? new URL(href, url).href : undefined,
          };
        },
      },
      async () => body,
    ).catch(() => emptyXmlFeed(bytes, contentType));
    const items = new Map<string, RssItem>();
    for (const entry of parsed.entries ?? []) {
      const item = normalizeItem(entry);
      if (item && !items.has(item.key)) items.set(item.key, item);
    }
    return { title: parsed.title?.trim() || null, items: [...items.values()] };
  } catch {
    throw new FeedReadError("The response could not be read as a feed.");
  }
};

export const readFeed = async (feed: FeedSource, stop?: AbortSignal): Promise<PullResult> => {
  const timeout = AbortSignal.timeout(10_000);
  const signal = stop ? AbortSignal.any([stop, timeout]) : timeout;
  let target = feed.url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = publicFeedUrl(target);
    if (!url) throw new FeedReadError("Only public HTTP and HTTPS feed URLs are allowed.");
    const headers: Record<string, string> = {
      "user-agent": "Battlelog RSS",
      accept:
        "application/rss+xml, application/atom+xml, application/rdf+xml, application/xml, */*;q=0.5",
    };
    if (url === feed.validatorUrl) {
      if (feed.etag) headers["if-none-match"] = feed.etag;
      if (feed.lastModified) headers["if-modified-since"] = feed.lastModified;
    }

    let response: HttpResponse | undefined;
    try {
      // The filtering agent checks the actual socket address, including DNS results, at every hop.
      response = await fetch(url, {
        agent: useAgent(url),
        headers,
        signal,
        size: MAX_BYTES,
        redirect: "manual",
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get("location");
        if (!location || !URL.canParse(location, url))
          throw new FeedReadError("Feed returned an invalid redirect.");
        target = new URL(location, url).href;
        continue;
      }
      const etag = response.headers.get("etag");
      const lastModified = response.headers.get("last-modified");
      if (
        response.status === 304 &&
        url === feed.validatorUrl &&
        (feed.etag || feed.lastModified)
      ) {
        return {
          unchanged: true,
          validatorUrl: url,
          etag: etag ?? feed.etag,
          lastModified: lastModified ?? feed.lastModified,
        };
      }
      if (response.status !== 200) {
        throw new FeedReadError(`Feed returned HTTP ${response.status}.`);
      }
      const bytes = await response.arrayBuffer();
      const contentType = response.headers.get("content-type") ?? "application/xml";
      const document = await parseDocument(url, bytes, contentType);
      return { unchanged: false, ...document, validatorUrl: url, etag, lastModified };
    } catch (error) {
      if (error instanceof FeedReadError || stop?.aborted) throw error;
      if (timeout.aborted) throw new FeedReadError("Feed request timed out.");
      if (error instanceof FetchError && error.type === "max-size")
        throw new FeedReadError("Feed exceeds the 2 MiB limit.");
      throw new FeedReadError("Could not reach the feed at a public address.");
    } finally {
      if (response?.body instanceof Readable) response.body.destroy();
    }
  }
  throw new FeedReadError("Feed exceeded the redirect limit.");
};
