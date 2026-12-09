import { Alert, Button, FileButton, Group, Stack, Text, TextInput } from "@mantine/core";
import { useEffect, useRef, useState } from "react";
import { type ImageItem, imageUrl } from "./images.ts";

export const ImageStrip = ({ items }: { items: ImageItem[] }) => (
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
            style={{ display: "block", maxWidth: "100%", maxHeight: 128 }}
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
  disabled = false,
  onBusy,
}: {
  items: ImageItem[];
  onChange: (items: ImageItem[]) => void;
  label?: string;
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef({ items, onChange, onBusy });
  latest.current = { items, onChange, onBusy };
  const active = useRef<AbortController | null>(null);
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
      for (const file of files) {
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
          caption: "",
        });
      }
      const next = [...latest.current.items];
      if (replace === undefined) next.push(...added);
      else if (next[replace] && added[0])
        next[replace] = { ...added[0], caption: next[replace].caption };
      latest.current.onChange(next);
    } catch (err) {
      if (!controller.signal.aborted)
        setError(err instanceof Error ? err.message : "Upload failed");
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
        <Group key={i} gap={4}>
          <img src={imageUrl(item.imageId, "thumbnail")} alt="" height={36} />
          <TextInput
            size="xs"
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
          <Button
            size="compact-xs"
            disabled={disabled || busy}
            onClick={() => onChange(items.filter((_, j) => j !== i))}
          >
            Remove
          </Button>
        </Group>
      ))}
      <FileButton
        multiple
        accept="image/jpeg,image/png,image/webp"
        onChange={(files) => void upload(files)}
      >
        {(props) => (
          <Button {...props} size="compact-xs" variant="light" disabled={disabled || busy}>
            {busy ? "Uploading…" : "Add images"}
          </Button>
        )}
      </FileButton>
      {error && <Alert color="red">{error}</Alert>}
    </Stack>
  );
};
