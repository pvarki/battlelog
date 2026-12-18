import { Alert, Button, FileButton, Group, Stack, Text, TextInput } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { type ImageItem, imageUrl } from "./images.ts";

export const ImageStrip = ({
  items,
  maxHeight = 128,
}: {
  items: ImageItem[];
  maxHeight?: number;
}) => (
  <Group gap="xs" align="start">
    {items.map((item, index) => (
      <figure key={`${item.imageId}-${index}`} style={{ margin: 0, maxWidth: "100%" }}>
        <a
          href={imageUrl(item.imageId, "original")}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={item.caption || "Open full-size image"}
        >
          <img
            src={imageUrl(item.imageId, "thumbnail")}
            loading="lazy"
            alt={item.caption || "Attached image"}
            style={{ display: "block", maxWidth: "100%", maxHeight }}
          />
        </a>
        {item.caption && (
          <figcaption style={{ overflowWrap: "anywhere" }}>{item.caption}</figcaption>
        )}
      </figure>
    ))}
  </Group>
);

export const ImageEditor = ({
  items,
  onChange,
  label = "Images",
  mode = "attachments",
  disabled = false,
  onBusy,
}: {
  items: ImageItem[];
  onChange: (items: ImageItem[]) => void;
  label?: string;
  mode?: "attachments" | "events" | "single";
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef({ items, onChange, onBusy });
  latest.current = { items, onChange, onBusy };
  const active = useRef<AbortController | null>(null);
  const resetPicker = useRef<() => void>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      if (active.current) latest.current.onBusy?.(false);
    },
    [],
  );
  const upload = async (files: File[], replace?: number) => {
    if (!files.length || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    onBusy?.(true);
    setError("");
    try {
      const added: ImageItem[] = [];
      const failures: string[] = [];
      for (const file of files) {
        try {
          if (file.size > 12 * 1024 * 1024) throw new Error("Maximum image size is 12 MiB");
          const response = await fetch("/api/v1/images", {
            method: "POST",
            body: file,
            signal: controller.signal,
          });
          if (!response.ok) throw new Error((await response.json()).error ?? "Upload failed");
          added.push({
            kind: "battlelog-image",
            imageId: (await response.json()).imageId,
            caption: mode === "events" ? file.name.slice(0, 1000) : "",
          });
        } catch (err) {
          if (controller.signal.aborted) return;
          failures.push(`${file.name} — ${err instanceof Error ? err.message : "Upload failed"}`);
          if (mode !== "events") break;
        }
      }
      if (failures.length) setError(failures.join(" · "));
      if (!added.length || (failures.length && mode !== "events")) return;
      const next = [...latest.current.items];
      if (replace === undefined) next.push(...added);
      else if (next[replace] && added[0])
        next[replace] = { ...added[0], caption: next[replace].caption };
      latest.current.onChange(next);
    } finally {
      if (!controller.signal.aborted) {
        active.current = null;
        setBusy(false);
        latest.current.onBusy?.(false);
      }
    }
  };
  const reorder = (i: number, j: number) => {
    const next = [...items];
    [next[i], next[j]] = [next[j]!, next[i]!];
    onChange(next);
  };
  return (
    <Stack gap={4}>
      <Text size="xs" fw={600}>
        {label}
      </Text>
      {items.map((item, i) => (
        <Group key={i} gap={4} wrap={mode === "events" ? "nowrap" : "wrap"}>
          <img
            src={imageUrl(item.imageId, "thumbnail")}
            alt=""
            height={mode === "events" ? 64 : 36}
            style={{ maxWidth: "25%", objectFit: "contain" }}
          />
          <TextInput
            size={mode === "events" ? "sm" : "xs"}
            style={{ flex: "1 1 120px", minWidth: 0 }}
            aria-label={`Caption ${i + 1}`}
            placeholder="Caption"
            maxLength={1000}
            value={item.caption}
            disabled={disabled || busy}
            onChange={(e) =>
              onChange(
                items.map((entry, j) =>
                  i === j ? { ...entry, caption: e.currentTarget.value } : entry,
                ),
              )
            }
          />
          {mode === "attachments" && (
            <>
              <Button
                size="compact-xs"
                disabled={disabled || busy || i === 0}
                onClick={() => reorder(i, i - 1)}
                aria-label="Move image earlier"
              >
                ↑
              </Button>
              <Button
                size="compact-xs"
                disabled={disabled || busy || i === items.length - 1}
                onClick={() => reorder(i, i + 1)}
                aria-label="Move image later"
              >
                ↓
              </Button>
            </>
          )}
          {mode !== "events" && (
            <FileButton
              accept="image/jpeg,image/png,image/webp"
              onChange={(file) => file && void upload([file], i)}
            >
              {(props) => (
                <Button {...props} size="compact-xs" disabled={disabled || busy}>
                  Replace
                </Button>
              )}
            </FileButton>
          )}
          {mode !== "single" && (
            <Button
              size="compact-xs"
              disabled={disabled || busy}
              onClick={() => onChange(items.filter((_, j) => j !== i))}
            >
              Remove
            </Button>
          )}
        </Group>
      ))}
      {mode !== "single" && (
        <FileButton
          multiple
          resetRef={resetPicker}
          accept="image/jpeg,image/png,image/webp"
          onChange={(files) => {
            resetPicker.current?.();
            void upload(files);
          }}
        >
          {(props) => (
            <Button
              {...props}
              size={mode === "events" ? "sm" : "compact-xs"}
              variant="light"
              disabled={disabled || busy}
            >
              {busy ? "Uploading…" : "Add images"}
            </Button>
          )}
        </FileButton>
      )}
      {error && (
        <Alert color="danger" role="alert">
          {error}
        </Alert>
      )}
    </Stack>
  );
};
