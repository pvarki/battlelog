import { Box, Button, CopyButton, Group, Stack, Text } from "@mantine/core";
import { IconCheck, IconCopy, IconExternalLink } from "@tabler/icons-react";
import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useState } from "react";
import { api, type EventResponse } from "../api.ts";
import { formatCoord } from "../tak/coords.ts";
import { anchorOf, hasPosition, labelOf } from "../tak/items.ts";
import { useTakItems } from "../tak/session.ts";
import { useMapSettings } from "../tak/settings.ts";
import { TakMapView } from "../tak/TakMapView.tsx";
import { parseViewParam } from "../tak/tools.ts";

const CONTROLS = new Set(["layers", "zoom", "status"] as const);
const NO_ACTIONS: ReadonlySet<never> = new Set<never>();

/**
 * A shared Map link on a phone, where there is no Map page: the spot on the
 * simplified map, and a way to take it to the TAK app on the device.
 */
export const MapHandoff = ({ tak, event, at }: { tak?: string; event?: string; at?: string }) => {
  const view = parseViewParam(at);
  const items = useTakItems();
  const { coordFormat } = useMapSettings();
  const [map, setMap] = useState<MapLibreMap>();
  const [entry, setEntry] = useState<EventResponse>();
  useEffect(() => {
    if (!event) return;
    let alive = true;
    api.events[":eventId"]
      .$get({ param: { eventId: event } })
      .then(async (res) => {
        if (res.status === 200 && alive) setEntry(await res.json());
      })
      .catch((err: unknown) => console.warn("Loading the linked event failed", err));
    return () => {
      alive = false;
    };
  }, [event]);

  // The map draws a TAK item itself, but a log entry only when its layer is on: mark it here.
  const { lng, lat } = (entry && entry.eventId === event ? entry.locationPoint : null) ?? {};
  useEffect(() => {
    if (!map || lng === undefined || lat === undefined) return;
    const marker = new Marker().setLngLat([lng, lat]).addTo(map);
    return () => {
      marker.remove();
    };
  }, [map, lng, lat]);

  // A link carrying both means the event, as on the map itself.
  const item = !event && tak ? items.find((i) => i.uid === tak) : undefined;
  const shownEntry = entry && entry.eventId === event ? entry : undefined;
  const found =
    item && hasPosition(item)
      ? anchorOf(item)
      : shownEntry?.locationPoint
        ? ([shownEntry.locationPoint.lng, shownEntry.locationPoint.lat] as const)
        : undefined;
  const point = found ?? view?.center;
  const coordinate = point && formatCoord([point[0], point[1]], coordFormat);
  const title = (item && labelOf(item)) ?? shownEntry?.header ?? "Shared map link";

  return (
    <Box h="calc(100dvh - 48px)" style={{ display: "flex", flexDirection: "column" }}>
      <Stack gap="xs" p="sm">
        <div>
          <Text fw={600} style={{ overflowWrap: "anywhere" }}>
            {title}
          </Text>
          {coordinate && (
            <Text fz="sm" c="dimmed" className="tak-mono">
              {/* Says so when this is only where the sender was looking. */}
              {found ? "" : "Centre of the shared view · "}
              {coordinate}
            </Text>
          )}
        </div>
        <Group gap="xs">
          {coordinate && (
            <CopyButton value={coordinate}>
              {({ copied, copy }) => (
                <Button
                  size="compact-sm"
                  variant="default"
                  leftSection={copied ? <IconCheck size={14} /> : <IconCopy size={14} />}
                  onClick={copy}
                >
                  {copied ? "Copied" : "Copy coordinates"}
                </Button>
              )}
            </CopyButton>
          )}
          {/* ATAK is Android only, and iTAK has no link that opens it. */}
          {/Android/i.test(navigator.userAgent) && (
            <Button
              size="compact-sm"
              variant="default"
              leftSection={<IconExternalLink size={14} />}
              component="a"
              href="tak://com.atakmap.app"
            >
              Open ATAK
            </Button>
          )}
        </Group>
      </Stack>
      <Box flex={1} mih={0}>
        <TakMapView
          view={view}
          controls={CONTROLS}
          panZoom
          select={false}
          cardActions={NO_ACTIONS}
          selection={{ tak, event }}
          centreOnSelection
          answerPicks={false}
          onMap={setMap}
        />
      </Box>
    </Box>
  );
};
