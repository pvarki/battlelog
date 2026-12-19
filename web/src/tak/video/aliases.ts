import { detectSourceType, isBrowserPlayable } from "../../media/source.ts";
import { parseDetail, videoOf } from "../cot.ts";
import type { Sender } from "../identity.ts";
import { childNamed, type CotEvent } from "../protocol/cot-event.ts";
import { escapeXml } from "../protocol/cot-xml.ts";

/** A saved stream, as ATAK's Video tool keeps one: a name for an address. */
export type VideoAlias = {
  uid: string;
  alias: string;
  url: string;
  /** Who sent it, when it arrived over TAK rather than being added here. */
  from?: string;
  time: number;
};

/** ATAK's `b-i-v`: a video alias sent on its own, not tied to a map item. */
export const ALIAS_TYPE = "b-i-v";

/** ATAK's ConnectionEntry.Protocol, with the port each defaults to. */
const PROTOCOL_PORTS: Record<string, number> = {
  udp: -1,
  rtsp: 554,
  rtmp: 1935,
  rtmps: 443,
  http: 80,
  https: 443,
  file: -1,
  tcp: -1,
  rtp: -1,
  srt: -1,
};
// ATAK's fallback when neither the address nor the protocol names a port.
const NO_PORT = 1234;

type ConnectionEntry = {
  protocol: string;
  address: string;
  port: number;
  path: string;
};

/** As ATAK's ConnectionEntryBase(alias, uri) splits an address; anything unknown is "raw". */
export const connectionEntryOf = (url: string): ConnectionEntry => {
  const scheme = url.slice(0, url.indexOf("://")).toLowerCase();
  const defaultPort = PROTOCOL_PORTS[scheme];
  let parsed: URL | undefined;
  try {
    parsed = new URL(url);
  } catch {
    parsed = undefined;
  }
  if (defaultPort === undefined || !parsed?.hostname) {
    return { protocol: "raw", address: url, port: -1, path: "" };
  }
  const user = parsed.username
    ? `${parsed.username}${parsed.password ? `:${parsed.password}` : ""}@`
    : "";
  const port = parsed.port ? Number(parsed.port) : defaultPort;
  return {
    protocol: scheme,
    address: `${decodeURIComponent(user)}${parsed.hostname}`,
    port: port < 0 ? NO_PORT : port,
    path: `${parsed.pathname}${parsed.search}`,
  };
};

const connectionEntryXml = (alias: VideoAlias) => {
  const e = connectionEntryOf(alias.url);
  return `<ConnectionEntry networkTimeout="5000" uid="${escapeXml(alias.uid)}" path="${escapeXml(e.path)}" protocol="${e.protocol}" bufferTime="-1" address="${escapeXml(e.address)}" port="${e.port}" roverPort="-1" rtspReliable="0" ignoreEmbeddedKLV="false" alias="${escapeXml(alias.alias)}"/>`;
};

const HOUR_MS = 60 * 60 * 1000;

/**
 * The alias as ATAK's VideoXMLHandler.toCotEvent sends it: `b-i-v`, no
 * position, the ConnectionEntry under `__video`; addressed to `callsigns`.
 */
export const aliasEvent = (
  alias: VideoAlias,
  sender: Sender,
  callsigns: string[],
  now = Date.now(),
): CotEvent => ({
  uid: alias.uid,
  type: ALIAS_TYPE,
  how: "m-g",
  time: now,
  start: now,
  stale: now + HOUR_MS,
  lat: 0,
  lon: 0,
  hae: 0,
  ce: 9_999_999,
  le: 9_999_999,
  detail: [
    `<contact callsign="${escapeXml(alias.alias)}"/>`,
    `<link uid="${escapeXml(sender.uid)}" production_time="${new Date(now).toISOString()}" relationship="p-p" parent_callsign="${escapeXml(sender.callsign)}"/>`,
    `<__video>${connectionEntryXml(alias)}</__video>`,
    `<marti>${callsigns.map((c) => `<dest callsign="${escapeXml(c)}"/>`).join("")}</marti>`,
  ].join(""),
});

/** A received `b-i-v`, as ATAK's VideoAliasImporter adds it to the Video tool's list. */
export const parseAliasEvent = (event: CotEvent): VideoAlias | undefined => {
  if (event.type !== ALIAS_TYPE) return undefined;
  const detail = parseDetail(event.detail);
  const video = detail && videoOf(childNamed(detail, "__video"));
  if (!detail || !video) return undefined;
  const contact = childNamed(detail, "contact")?.getAttribute("callsign");
  return {
    uid: event.uid,
    alias: video.alias || contact || video.url,
    url: video.url,
    from: childNamed(detail, "link")?.getAttribute("parent_callsign") || undefined,
    time: event.time,
  };
};

/** Newest wins per uid, as ATAK replaces an alias it already holds. */
export const mergeAlias = (aliases: VideoAlias[], alias: VideoAlias): VideoAlias[] => {
  const known = aliases.find((a) => a.uid === alias.uid);
  if (known && known.time >= alias.time) return aliases;
  return [...aliases.filter((a) => a.uid !== alias.uid), alias];
};

/**
 * A received alias joins the list unless it would take over one added here or
 * sent by someone else: anyone on TAK can send a b-i-v with any uid. A clock
 * ahead of ours can't pin it as newest.
 */
export const receiveAlias = (
  aliases: VideoAlias[],
  alias: VideoAlias,
  now = Date.now(),
): VideoAlias[] => {
  const known = aliases.find((a) => a.uid === alias.uid);
  if (known && (!known.from || known.from !== alias.from)) return aliases;
  return mergeAlias(aliases, { ...alias, time: Math.min(alias.time, now) });
};

const FORMATS = { whep: "WebRTC", hls: "HLS", mjpeg: "MJPEG", video: "HTTP video" } as const;

/** What a stream is, and whether this browser can play it; RTSP and the like need a gateway. */
export const streamFormat = (url: string): { label: string; playable: boolean } => {
  if (isBrowserPlayable(url)) return { label: FORMATS[detectSourceType(url)], playable: true };
  const scheme = url.slice(0, url.indexOf("://"));
  return { label: scheme ? scheme.toUpperCase() : "Unknown address", playable: false };
};
