import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useEffect, useState } from "react";
import { type ImageItem, imageUrl } from "./images.ts";
type Entry = Omit<ImageItem, "kind"> & { header: string; versionId: string };
export function ImageLibrary({
  onPick,
  disabled,
}: {
  onPick: (item: ImageItem) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(""),
    [query] = useDebouncedValue(search.trim(), 180);
  const [cursor, setCursor] = useState<string | null>(null),
    [next, setNext] = useState<string | null>(null);
  const [items, setItems] = useState<Entry[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const load = async () => {
      setBusy(true);
      setError("");
      const params = new URLSearchParams({ q: query });
      if (cursor) params.set("cursor", cursor);
      try {
        const response = await fetch("/api/v1/images/library?" + params, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Could not load photos");
        const page = await response.json();
        if (controller.signal.aborted) return;
        setItems((prior) => (cursor ? [...prior, ...page.items] : page.items));
        setNext(page.next);
      } catch (err) {
        if (!controller.signal.aborted)
          setError(err instanceof Error ? err.message : "Could not load photos");
      } finally {
        if (!controller.signal.aborted) setBusy(false);
      }
    };
    void load();
    return () => controller.abort();
  }, [open, query, cursor]);
  return (
    <>
      <Button
        disabled={disabled}
        variant="subtle"
        size="compact-xs"
        onClick={() => {
          setSearch("");
          setCursor(null);
          setItems([]);
          setNext(null);
          setOpen(true);
        }}
      >
        Choose an existing image
      </Button>
      <Modal opened={open} onClose={() => setOpen(false)} title="Event photos">
        <Stack>
          <TextInput
            label="Search by event name"
            maxLength={200}
            value={search}
            onChange={(e) => {
              setSearch(e.currentTarget.value);
              setCursor(null);
            }}
          />
          {items.map((item) => (
            <Button
              key={item.versionId + "/" + item.imageId}
              disabled={busy || search.trim() !== query}
              h="auto"
              p="xs"
              variant="default"
              onClick={() => {
                onPick({ kind: "battlelog-image", imageId: item.imageId, caption: item.caption });
                setOpen(false);
              }}
            >
              <Group wrap="nowrap">
                <img loading="lazy" src={imageUrl(item.imageId, "thumbnail")} height={46} alt="" />
                <Stack gap={0}>
                  <Text>{item.header}</Text>
                  <Text size="xs">{item.caption}</Text>
                </Stack>
              </Group>
            </Button>
          ))}
          {busy && <Text role="status">Loading photos…</Text>}
          {error && <Text role="alert">{error}</Text>}
          {!busy && !error && !items.length && <Text>No matching photos</Text>}
          {next && (
            <Button disabled={busy} onClick={() => setCursor(next)}>
              More photos
            </Button>
          )}
        </Stack>
      </Modal>
    </>
  );
}
