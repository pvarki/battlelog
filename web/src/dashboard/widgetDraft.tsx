import { Anchor } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import type { EventResponse } from "../api.ts";

export type DocumentVersion = Pick<EventResponse, "id" | "tags" | "data">;

// JSONB and the editor may enumerate the same keys in different orders.
export const documentSignature = (document: unknown): string => {
  const stringify = (value: unknown): string => {
    if (Array.isArray(value)) return `[${value.map(stringify).join(",")}]`;
    if (value && typeof value === "object") {
      const record = value as Record<string, unknown>;
      return `{${Object.keys(record)
        .sort()
        .map((key) => `${JSON.stringify(key)}:${stringify(record[key])}`)
        .join(",")}}`;
    }
    return JSON.stringify(value);
  };
  return stringify(document);
};

export const sameData = (a: unknown, b: unknown) => documentSignature(a) === documentSignature(b);

export const offerDraft = (header: string, type: string, draft: unknown) => {
  notifications.show({
    color: "warning",
    title: `Couldn't save “${header}” because the document changed`,
    autoClose: false,
    message: (
      <Anchor
        size="sm"
        href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(draft, null, 2))}`}
        download={`${type}-draft.json`}
      >
        Download your unsaved draft
      </Anchor>
    ),
  });
};
