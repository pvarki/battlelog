import { useMemo } from "react";
import type { TakItem } from "../cot.ts";
import { type ReceivedFile, useAttachments } from "../inbox/import.ts";
import { contentHashes, contentUrl, uploadFile } from "../rest.ts";

/**
 * Files that go with a marker when it is forwarded, as ATAK's "Include
 * attachments?": photos linked in its remarks (already on TAK, by hash) and
 * files received in its data packages (held in this tab).
 */
export type Attachment = { name: string; url: string; hash?: string };

export const itemAttachments = (remarks: string | undefined, received: ReceivedFile[]) => [
  ...[...new Set(contentHashes(remarks))].map((hash): Attachment => ({
    name: `photo-${hash.slice(0, 8)}`,
    url: contentUrl(hash),
    hash,
  })),
  ...received.map((file): Attachment => ({ name: file.name, url: file.url })),
];

export const useItemAttachments = (item: TakItem): Attachment[] => {
  const received = useAttachments(item.uid);
  return useMemo(() => itemAttachments(item.remarks, received), [item.remarks, received]);
};

const EXTENSION = /\.[^./]+$/;

/** The file's bytes; a linked photo gets its extension from the type TAK serves. */
export const loadAttachment = async ({ name, url }: Attachment): Promise<File> => {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) throw new Error(`Couldn't load attachment ${name} (${res.status})`);
  const blob = await res.blob();
  const subtype = blob.type.split("/")[1]?.split(/[;+]/)[0];
  const fullName = EXTENSION.test(name) || !subtype ? name : `${name}.${subtype}`;
  return new File([blob], fullName, { type: blob.type });
};

export const attachmentCount = (n: number) => `${n} attachment${n === 1 ? "" : "s"}`;

/** Each attachment's hash on TAK; files only this tab holds are uploaded first. */
export const storeAttachments = (attachments: Attachment[], creatorUid: string) =>
  Promise.all(
    attachments.map(async (a) => {
      if (a.hash) return a.hash;
      const file = await loadAttachment(a);
      return uploadFile(file, file.name, creatorUid);
    }),
  );
