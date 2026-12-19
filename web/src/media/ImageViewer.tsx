import { ActionIcon, Box, Button, Group, Modal, Stack, Text } from "@mantine/core";
import {
  IconChevronLeft,
  IconChevronRight,
  IconExternalLink,
  IconZoomIn,
  IconZoomOut,
} from "@tabler/icons-react";
import {
  type MouseEvent,
  type ReactNode,
  type Touch,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { t } from "../i18n/index.ts";
import { type ImageItem, imageUrl } from "./images.ts";

type Photo = ImageItem & { key?: string; action?: ReactNode };

function Slide({
  items,
  index,
  select,
  children,
  onClose,
}: {
  items: ImageItem[];
  index: number;
  select: (i: number) => void;
  children?: ReactNode;
  onClose?: () => void;
}) {
  const item = items[index]!;
  const [zoom, setZoom] = useState(1);
  const start = useRef<Touch | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = viewport.current;
    if (!box || zoom === 1) return;
    box.scrollLeft = (box.scrollWidth - box.clientWidth) / 2;
    box.scrollTop = (box.scrollHeight - box.clientHeight) / 2;
  }, [zoom, item.imageId]);
  const move = (by: number) => {
    setZoom(1);
    select((index + by + items.length) % items.length);
  };
  const slide = (
    <Stack gap="xs" h="100%" mih={0}>
      <Box
        ref={viewport}
        flex={1}
        mih={0}
        style={{ overflow: "auto", touchAction: zoom === 1 ? "pan-y pinch-zoom" : "auto" }}
        onTouchStart={(e) => {
          start.current = e.touches.length === 1 && zoom === 1 ? e.touches[0]! : null;
        }}
        onTouchEnd={(e) => {
          const from = start.current;
          start.current = null;
          const to = e.changedTouches[0];
          if (!from || !to || items.length < 2) return;
          const dx = to.clientX - from.clientX;
          if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(to.clientY - from.clientY))
            move(dx < 0 ? 1 : -1);
        }}
      >
        {children ?? (
          <img
            key={item.imageId}
            src={imageUrl(item.imageId, "original")}
            alt={item.caption || t("media.imageViewer.fullSizeImage")}
            style={{
              display: "block",
              width: zoom * 100 + "%",
              height: zoom * 100 + "%",
              maxWidth: "none",
              objectFit: "contain",
            }}
          />
        )}
      </Box>
      {item.caption && (
        <Text
          ta="center"
          size="sm"
          mah="15vh"
          style={{ overflow: "auto", overflowWrap: "anywhere" }}
        >
          {item.caption}
        </Text>
      )}
      <Group gap="xs" justify="center">
        {items.length > 1 && (
          <Group gap={4} wrap="nowrap">
            <ActionIcon
              size="lg"
              variant="default"
              aria-label={t("media.imageViewer.previousImage")}
              onClick={() => move(-1)}
            >
              <IconChevronLeft size={18} />
            </ActionIcon>
            <Text size="sm" aria-live="polite">
              {index + 1} / {items.length}
            </Text>
            <ActionIcon
              size="lg"
              variant="default"
              aria-label={t("media.imageViewer.nextImage")}
              onClick={() => move(1)}
            >
              <IconChevronRight size={18} />
            </ActionIcon>
          </Group>
        )}
        {!children && (
          <Group gap={4} wrap="nowrap">
            <ActionIcon
              size="lg"
              variant="default"
              aria-label={t("media.imageViewer.zoomOut")}
              disabled={zoom === 1}
              onClick={() => setZoom(zoom - 0.5)}
            >
              <IconZoomOut size={18} />
            </ActionIcon>
            <Button
              px="xs"
              variant="subtle"
              aria-label={t("media.imageViewer.fitImage")}
              onClick={() => setZoom(1)}
            >
              {zoom * 100}%
            </Button>
            <ActionIcon
              size="lg"
              variant="default"
              aria-label={t("media.imageViewer.zoomIn")}
              disabled={zoom === 4}
              onClick={() => setZoom(zoom + 0.5)}
            >
              <IconZoomIn size={18} />
            </ActionIcon>
            <ActionIcon
              component="a"
              href={imageUrl(item.imageId, "original")}
              target="_blank"
              rel="noopener noreferrer"
              size="lg"
              variant="default"
              aria-label={t("media.imageViewer.openOriginalInNewTab")}
            >
              <IconExternalLink size={16} />
            </ActionIcon>
          </Group>
        )}
      </Group>
    </Stack>
  );
  if (!onClose) return slide;
  return (
    <Modal
      opened
      fullScreen
      title={t("media.imageViewer.imageViewer")}
      onClose={onClose}
      styles={{
        content: { display: "flex", flexDirection: "column" },
        body: { flex: 1, minHeight: 0 },
      }}
      onKeyDown={(e) => {
        if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
        e.preventDefault();
        e.stopPropagation();
        move(e.key === "ArrowLeft" ? -1 : 1);
      }}
    >
      {slide}
    </Modal>
  );
}

export function useImageViewer(items: Photo[]) {
  const [opened, setOpened] = useState(false);
  const [selected, setSelected] = useState<string>();
  // An event may reuse another event's file, and live updates can reorder them.
  const key = (item: Photo, i: number) => item.key ?? `${item.imageId}-${i}`;
  const index = selected
    ? Math.max(
        0,
        items.findIndex((item, i) => key(item, i) === selected),
      )
    : 0;
  const select = (i: number) => setSelected(key(items[i]!, i));
  const link = (i: number) => ({
    href: imageUrl(items[i]!.imageId, "original"),
    target: "_blank",
    rel: "noopener noreferrer",
    "aria-label": items[i]!.caption || "Open full-size image",
    onClick: (event: MouseEvent) => {
      event.stopPropagation();
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      select(i);
      setOpened(true);
    },
  });
  const viewer = opened && items.length > 0 && (
    <Slide items={items} index={index} select={select} onClose={() => setOpened(false)} />
  );
  return { link, viewer, index, select, key };
}

export function ImageStrip({
  items,
  maxHeight = 128,
  layout,
}: {
  items: Photo[];
  maxHeight?: number;
  layout?: "grid" | "carousel";
}) {
  const { link, viewer, index, select, key } = useImageViewer(items);
  if (!items.length) return null;
  const thumbnail = (item: ImageItem, i: number) => (
    <a
      {...link(i)}
      style={{
        display: "block",
        height: layout === "carousel" ? "100%" : undefined,
        cursor: "zoom-in",
      }}
    >
      <img
        key={item.imageId}
        src={imageUrl(item.imageId, "thumbnail")}
        loading="lazy"
        alt={item.caption || t("media.imageViewer.attachedImage")}
        style={
          layout
            ? {
                display: "block",
                width: "100%",
                height: layout === "carousel" ? "100%" : maxHeight,
                objectFit: "contain",
              }
            : { display: "block", maxWidth: "100%", maxHeight }
        }
      />
    </a>
  );
  return (
    <>
      {layout === "carousel" ? (
        <Stack gap="xs" flex={1} mih={200}>
          <Slide items={items} index={index} select={select}>
            {thumbnail(items[index]!, index)}
          </Slide>
          {items[index]!.action}
        </Stack>
      ) : (
        <Group
          gap="xs"
          align="start"
          style={
            layout === "grid"
              ? {
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(min(150px, 100%), 1fr))",
                }
              : undefined
          }
        >
          {items.map((item, i) => (
            <figure key={key(item, i)} style={{ margin: 0, maxWidth: "100%" }}>
              {thumbnail(item, i)}
              {item.caption && (
                <figcaption style={{ overflowWrap: "anywhere" }}>{item.caption}</figcaption>
              )}
              {item.action}
            </figure>
          ))}
        </Group>
      )}
      {viewer}
    </>
  );
}
