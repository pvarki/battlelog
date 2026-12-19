import {
  Alert,
  Button,
  CloseButton,
  FileButton,
  Group,
  Stack,
  TagsInput,
  Text,
  TextInput,
} from "@mantine/core";
import { IconCamera } from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import { t } from "../i18n/index.ts";
import { useIsMobile } from "../viewport.ts";
import { ImageLibrary } from "./ImageLibrary.tsx";
import { type ImageDraft, type ImageItem, imageUrl } from "./images.ts";
import { useImageViewer } from "./ImageViewer.tsx";

export const ImageEditor = ({
  items,
  onChange,
  label = "Images",
  mode = "attachments",
  disabled = false,
  onBusy,
}: {
  items: ImageDraft[];
  onChange: (items: ImageDraft[]) => void;
  label?: string;
  mode?: "attachments" | "events" | "single" | "reference";
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
}) => {
  const isMobile = useIsMobile();
  const { link, viewer } = useImageViewer(items);
  const ordered = mode === "attachments" || mode === "reference";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef({ items, onChange, onBusy });
  latest.current = { items, onChange, onBusy };
  const active = useRef<AbortController | null>(null);
  const resetPicker = useRef<() => void>(null);
  const resetCamera = useRef<() => void>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      if (active.current) latest.current.onBusy?.(false);
    },
    [],
  );
  const add = (added: ImageItem[], replace?: number) => {
    const next = [...latest.current.items];
    if (replace === undefined) next.push(...added);
    else if (next[replace] && added[0])
      next[replace] = { ...added[0], caption: next[replace].caption };
    latest.current.onChange(next);
  };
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
      add(added, replace);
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
  const change = (index: number, patch: Partial<ImageDraft>) =>
    onChange(items.map((entry, i) => (i === index ? { ...entry, ...patch } : entry)));
  const remove = (index: number) => onChange(items.filter((_, i) => i !== index));
  const perPicture = mode === "events" && (items.length > 1 || items[0]?.tags !== undefined);
  return (
    <Stack gap={perPicture ? "xs" : 4}>
      <Text size="xs" fw={600}>
        {label}
      </Text>
      {items.map((item, i) => (
        <Group
          key={mode === "events" ? item.imageId : i}
          gap={mode === "events" ? "xs" : 4}
          wrap={mode === "events" ? "nowrap" : "wrap"}
        >
          <a {...link(i)} style={{ maxWidth: "25%", cursor: "zoom-in" }}>
            <img
              src={imageUrl(item.imageId, "thumbnail")}
              alt=""
              height={mode === "events" ? 64 : 36}
              width={mode === "events" ? 64 : undefined}
              style={{ display: "block", maxWidth: "100%", objectFit: "contain" }}
            />
          </a>
          <Stack gap={4} style={{ flex: "1 1 120px", minWidth: 0 }}>
            <TextInput
              size={mode === "events" ? "sm" : "xs"}
              aria-label={`Caption ${i + 1}`}
              placeholder={t("media.images.caption")}
              maxLength={1000}
              value={item.caption}
              disabled={disabled || busy}
              onChange={(e) => change(i, { caption: e.currentTarget.value })}
            />
            {perPicture && (
              <TagsInput
                size="xs"
                aria-label={t("media.tagsForPicture", { n: i + 1 })}
                placeholder={
                  item.tags?.length ? t("media.images.addTag") : t("media.images.pictureTags")
                }
                value={item.tags ?? []}
                onChange={(tags) => change(i, { tags })}
                disabled={disabled || busy}
              />
            )}
          </Stack>
          {ordered && (
            <>
              <Button
                size="compact-xs"
                disabled={disabled || busy || i === 0}
                onClick={() => reorder(i, i - 1)}
                aria-label={t("media.images.moveImageEarlier")}
              >
                ↑
              </Button>
              <Button
                size="compact-xs"
                disabled={disabled || busy || i === items.length - 1}
                onClick={() => reorder(i, i + 1)}
                aria-label={t("media.images.moveImageLater")}
              >
                ↓
              </Button>
            </>
          )}
          {(mode === "attachments" || mode === "single") && (
            <FileButton
              accept="image/jpeg,image/png,image/webp"
              onChange={(file) => file && void upload([file], i)}
            >
              {(props) => (
                <Button {...props} size="compact-xs" disabled={disabled || busy}>
                  {t("media.images.replace")}
                </Button>
              )}
            </FileButton>
          )}
          {mode === "events" && (
            <CloseButton
              aria-label={t("media.removePicture", { n: i + 1 })}
              disabled={disabled || busy}
              onClick={() => remove(i)}
            />
          )}
          {ordered && (
            <Button size="compact-xs" disabled={disabled || busy} onClick={() => remove(i)}>
              {t("common.remove")}
            </Button>
          )}
        </Group>
      ))}
      {isMobile && mode !== "reference" && (
        <FileButton
          accept="image/*"
          capture="environment"
          resetRef={resetCamera}
          onChange={(file) => {
            resetCamera.current?.();
            if (file) void upload([file], mode === "single" ? 0 : undefined);
          }}
        >
          {(props) => (
            <Button
              {...props}
              leftSection={<IconCamera size={18} />}
              variant="light"
              disabled={disabled || busy}
            >
              {t("media.images.takePhoto")}
            </Button>
          )}
        </FileButton>
      )}
      {mode !== "single" && mode !== "reference" && (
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
              {busy ? t("media.images.uploading") : t("media.images.addImages")}
            </Button>
          )}
        </FileButton>
      )}
      <ImageLibrary
        disabled={disabled || busy}
        onPick={(item) => {
          if (mode === "events" && items.some((image) => image.imageId === item.imageId)) {
            setError(t("media.images.thisPictureIsAlreadyIn"));
            return;
          }
          setError("");
          add([item], mode === "single" ? 0 : undefined);
        }}
      />
      {viewer}
      {error && (
        <Alert color="danger" role="alert">
          {error}
        </Alert>
      )}
    </Stack>
  );
};
