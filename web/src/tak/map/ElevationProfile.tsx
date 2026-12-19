import { Button, Stack, Text } from "@mantine/core";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState } from "react";
import type { Position } from "../cot.ts";
import { elevationGrid, loadPixels, pixelHeight, profile, totals } from "./elevation.ts";
import type { Dem } from "./terrain.ts";

// Sample the same raw heights in both modes, independent of terrain exaggeration.
export const CursorHeight = ({ map, at, dem }: { map: MapLibreMap; at: Position; dem: Dem }) => {
  const [zoom, setZoom] = useState(() => Math.floor(map.getZoom()));
  useEffect(() => {
    const update = () => setZoom(Math.floor(map.getZoom()));
    map.on("zoomend", update);
    return () => {
      map.off("zoomend", update);
    };
  }, [map]);
  const { url, x, y } = elevationGrid(dem, zoom)(at);
  const [tile, setTile] = useState<{ url: string; image: ImageData }>();
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(() => {
      loadPixels(url, abort.signal)
        .then((image) => {
          if (!abort.signal.aborted) setTile({ url, image });
        })
        .catch(() => {
          if (!abort.signal.aborted) setTile(undefined);
        });
    }, 120);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [url]);
  const height = tile?.url === url ? pixelHeight(tile.image, x, y, dem.encoding) : undefined;
  return height === undefined ? "" : " · " + Math.round(height) + " m";
};

type ProfileProps = { dem: Dem; points: Position[]; map: MapLibreMap };
export const ElevationProfile = (props: ProfileProps) => {
  const [open, setOpen] = useState(false);
  return (
    <Stack gap={4}>
      <Button size="xs" variant="default" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "Hide elevation profile" : "Elevation profile"}
      </Button>
      {open && <ProfileChart {...props} />}
    </Stack>
  );
};
const ProfileChart = ({ dem, points, map }: ProfileProps) => {
  const [data, setData] = useState<number[] | null>();
  useEffect(() => {
    const abort = new AbortController();
    const run = () => {
      setData(undefined);
      profile(dem, points, map.getZoom(), abort.signal).then(
        (result) => {
          if (!abort.signal.aborted) setData(result);
        },
        () => {
          if (!abort.signal.aborted) {
            setData(null);
            abort.abort();
          }
        },
      );
    };
    const timer = setTimeout(run, 150);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [dem, points, map]);
  if (!data?.length)
    return (
      <Text size="xs" c="dimmed">
        {data === undefined ? "Sampling elevation…" : "Elevation unavailable along this path"}
      </Text>
    );
  const low = Math.min(...data),
    high = Math.max(...data);
  const { up, down } = totals(data);
  const path = data
    .map((h, i) =>
      [(i * 256) / (data.length - 1), 54 - (50 * (h - low)) / (high - low || 1)].join(","),
    )
    .join(" ");
  return (
    <Stack gap={2} px={6}>
      <Text size="xs">
        Elevation · {Math.round(low)}–{Math.round(high)} m
      </Text>
      <svg
        role="img"
        aria-label="Ground elevation by distance from start to finish"
        viewBox="0 0 256 58"
        width="100%"
        height="58"
        preserveAspectRatio="none"
      >
        <polygon points={"0,58 " + path + " 256,58"} fill="currentColor" opacity={0.1} />
        <polyline
          points={path}
          fill="none"
          stroke="var(--mantine-color-accent-4)"
          strokeWidth={2}
        />
      </svg>
      <Text size="xs" c="dimmed">
        Est. ascent {Math.round(up)} m · descent {Math.round(down)} m
      </Text>
    </Stack>
  );
};
