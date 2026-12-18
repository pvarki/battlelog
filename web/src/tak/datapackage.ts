import { strToU8, zipSync } from "fflate";
import type { CotEvent, TakItem } from "./cot.ts";
import type { Sender } from "./identity.ts";
import { FILE_SHARE_TYPE, sha256Hex } from "./inbox/fileshare.ts";
import { labelOf } from "./items.ts";
import { safeZipName } from "./plans/plans.ts";
import { escapeXml, serializeCot } from "./protocol/cot-xml.ts";
import { publicContentUrl, takBaseUrl, TakRequestError } from "./rest.ts";
import { sendCot } from "./session.ts";

/**
 * Photos delivered the way ATAK sends attachments: a data package holding the
 * file tied to the marker's uid, uploaded to TAK Server and announced with a
 * file-share CoT. Receiving ATAKs download it without asking and file the
 * photo under that marker's attachments. The marker's own CoT is left out of
 * the package, so a receiver's newer copy of the marker isn't overwritten.
 */

const ANNOUNCE_STALE_MS = 100_000;
const UNKNOWN = 9_999_999;

const param = (name: string, value: string) =>
  `<Parameter name="${name}" value="${escapeXml(value)}"/>`;

/**
 * The package's manifest; ATAK needs both uid and callsign to file and announce
 * the files. A `cotEntry` makes it ATAK's "send with attachments": the marker too.
 */
export const attachmentManifest = (
  item: TakItem,
  name: string,
  zipEntries: string[],
  cotEntry?: string,
) => {
  const content = (entry: string, extra = "") =>
    `<Content ignore="false" zipEntry="${escapeXml(entry)}">${param("uid", item.uid)}${extra}</Content>`;
  const cot = cotEntry ? content(cotEntry, param("isCoT", "true")) : "";
  return `<MissionPackageManifest version="2"><Configuration>${param("uid", item.uid)}${param("name", name)}${param("onReceiveImport", "true")}${param("onReceiveDelete", "true")}${param("onReceiveAction", "com.atakmap.android.attachment.ATTACHMENT_RECEIVED")}${param("callsign", labelOf(item))}</Configuration><Contents>${cot}${zipEntries.map((e) => content(e)).join("")}</Contents></MissionPackageManifest>`;
};

type PackedFile = { name: string; bytes: Uint8Array };

// ATAK files each attachment under its name alone, so the directory only has to be unique.
const packFiles = (files: PackedFile[]) =>
  files.map(({ name, bytes }) => [`${crypto.randomUUID()}/${safeZipName(name)}`, bytes] as const);

export const attachmentPackage = (
  item: TakItem,
  fileName: string,
  photo: Uint8Array,
): Uint8Array => {
  const entries = packFiles([{ name: fileName, bytes: photo }]);
  const manifest = attachmentManifest(
    item,
    fileName,
    entries.map(([entry]) => entry),
  );
  return zipSync(
    { "MANIFEST/manifest.xml": strToU8(manifest), ...Object.fromEntries(entries) },
    { level: 0 },
  );
};

/** The marker and its attachments in one package, laid out as ATAK sends them. */
export const itemPackage = (item: TakItem, event: CotEvent, files: PackedFile[]): Uint8Array => {
  const cotEntry = `${safeZipName(item.uid)}/${safeZipName(item.uid)}.cot`;
  const entries = packFiles(files);
  const manifest = attachmentManifest(
    item,
    labelOf(item),
    entries.map(([e]) => e),
    cotEntry,
  );
  return zipSync(
    {
      "MANIFEST/manifest.xml": strToU8(manifest),
      [cotEntry]: strToU8(serializeCot(event)),
      ...Object.fromEntries(entries),
    },
    { level: 0 },
  );
};

/** The file-share announcement; no recipients means every TAK user in the sender's groups. */
export const fileShareEvent = (
  share: { fileName: string; hash: string; size: number; name: string },
  sender: Sender,
  recipients: string[],
  now = Date.now(),
): CotEvent => {
  const dest = recipients.map((callsign) => `<dest callsign="${escapeXml(callsign)}"/>`).join("");
  return {
    uid: crypto.randomUUID(),
    type: FILE_SHARE_TYPE,
    how: "h-e",
    time: now,
    start: now,
    stale: now + ANNOUNCE_STALE_MS,
    lat: 0,
    lon: 0,
    hae: UNKNOWN,
    ce: UNKNOWN,
    le: UNKNOWN,
    access: "Undefined",
    detail: `<fileshare filename="${escapeXml(share.fileName)}" senderUrl="${escapeXml(publicContentUrl(share.hash))}" sizeInBytes="${share.size}" sha256="${share.hash}" senderUid="${escapeXml(sender.uid)}" senderCallsign="${escapeXml(sender.callsign)}" name="${escapeXml(share.name)}"/>${dest ? `<marti>${dest}</marti>` : ""}`,
  };
};

/**
 * Uploads a data package to TAK and announces it to `recipients` (callsigns;
 * empty = everyone), the way ATAK sends a package to chosen contacts.
 */
export const sendDataPackage = async (
  zip: Uint8Array<ArrayBuffer>,
  zipName: string,
  name: string,
  sender: Sender,
  recipients: string[],
) => {
  const hash = await sha256Hex(zip);
  const form = new FormData();
  form.append("assetfile", new Blob([zip], { type: "application/x-zip-compressed" }), zipName);
  const query = new URLSearchParams({ hash, filename: zipName, creatorUid: sender.uid });
  const res = await fetch(`${takBaseUrl()}/Marti/sync/missionupload?${query}`, {
    method: "POST",
    credentials: "include",
    body: form,
  });
  if (!res.ok) throw new TakRequestError("/Marti/sync/missionupload", res.status);
  const announcement = fileShareEvent(
    { fileName: zipName, hash, size: zip.length, name },
    sender,
    recipients,
  );
  if (!sendCot(announcement)) throw new Error("Not connected to TAK");
};

/** Packages the photo for the item, uploads it and announces it to `recipients` (callsigns; empty = everyone). */
export const sendPhotoPackage = async (
  item: TakItem,
  photo: File,
  callsign: string,
  recipients: string[],
) => {
  const fileName = photo.name || "photo.jpg";
  const zip = attachmentPackage(item, fileName, new Uint8Array(await photo.arrayBuffer()));
  await sendDataPackage(
    zip.slice(),
    `${fileName.replace(/\.[^.]*$/, "")}.zip`,
    `${labelOf(item)}: ${fileName}`,
    { uid: `BattleLog-${callsign}`, callsign },
    recipients,
  );
};
