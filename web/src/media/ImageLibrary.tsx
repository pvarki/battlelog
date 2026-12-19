import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { useEffect, useState } from "react";
import { t } from "../i18n/index.ts";
import { type ImageItem, imageUrl } from "./images.ts";
type Entry = Omit<ImageItem, "kind"> & { header: string; versionId: string; tags: string[] };
const empty = { q: "", tag: "" };
export function ImageLibrary({
  onPick,
  disabled,
}: {
  onPick: (item: ImageItem) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState(empty),
    [query] = useDebouncedValue(search, 180);
  const [cursor, setCursor] = useState<string | null>(null),
    [next, setNext] = useState<string | null>(null);
  const [items, setItems] = useState<Entry[]>([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    if (!open || search !== query) return;
    const controller = new AbortController();
    const load = async () => {
      setBusy(true);
      setError("");
      const params = new URLSearchParams(query);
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
  }, [open, query, search, cursor]);
  const filter = (value: typeof empty) => {
    setSearch(value);
    setCursor(null);
    setItems([]);
    setNext(null);
    setError("");
  };
  return (
    <>
      <Button
        disabled={disabled}
        variant="subtle"
        size="compact-xs"
        onClick={() => {
          filter(empty);
          setOpen(true);
        }}
      >
        {t("media.imageLibrary.chooseAnExistingImage")}
      </Button>
      <Modal
        opened={open}
        onClose={() => setOpen(false)}
        title={t("media.imageLibrary.eventPhotos")}
      >
        <Stack>
          <Group grow gap="xs">
            <TextInput
              label={t("media.imageLibrary.searchByEventName")}
              maxLength={200}
              value={search.q}
              onChange={(e) => filter({ ...search, q: e.currentTarget.value })}
            />
            <TextInput
              label={t("media.imageLibrary.searchByTag")}
              maxLength={200}
              value={search.tag}
              onChange={(e) => filter({ ...search, tag: e.currentTarget.value })}
            />
          </Group>
          {items.map((item) => (
            <Button
              key={item.versionId + "/" + item.imageId}
              disabled={disabled || busy}
              h="auto"
              p="xs"
              variant="default"
              onClick={() => {
                onPick({ kind: "battlelog-image", imageId: item.imageId, caption: item.caption });
                setOpen(false);
              }}
            >
              <Group wrap="nowrap" w="100%">
                <img
                  loading="lazy"
                  src={imageUrl(item.imageId, "thumbnail")}
                  width={68}
                  height={54}
                  style={{ objectFit: "contain" }}
                  alt=""
                />
                <Stack
                  gap={0}
                  style={{ whiteSpace: "normal", overflowWrap: "anywhere", textAlign: "left" }}
                >
                  <Text>{item.header}</Text>
                  {item.caption && item.caption !== item.header && (
                    <Text size="xs">{item.caption}</Text>
                  )}
                  {!!item.tags.length && (
                    <Text size="xs" c="dimmed">
                      {item.tags.join(" · ")}
                    </Text>
                  )}
                </Stack>
              </Group>
            </Button>
          ))}
          {(busy || search !== query) && (
            <Text role="status">{t("media.imageLibrary.loadingPhotos")}</Text>
          )}
          {error && <Text role="alert">{error}</Text>}
          {!busy && search === query && !error && !items.length && (
            <Text>{t("media.imageLibrary.noMatchingPhotos")}</Text>
          )}
          {next && (
            <Button disabled={busy} onClick={() => setCursor(next)}>
              {t("media.imageLibrary.morePhotos")}
            </Button>
          )}
        </Stack>
      </Modal>
    </>
  );
}
