import {
  Button,
  Group,
  NumberInput,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import { type MapSource, projectionOf } from "../map/basemaps.ts";
import { setTilted, use3D } from "../map/camera.ts";
import { type Dem, demSchema, flat, terrainProblem, type TerrainSettings } from "../map/terrain.ts";
import { TM35FIN } from "../map/tm35fin.ts";
import type { MapSettings } from "../settings.ts";

export const TerrainControls = ({
  settings,
  map,
  basemap,
}: {
  settings: MapSettings;
  map?: MapLibreMap;
  basemap: MapSource;
}) => {
  const threeD = use3D(map);
  const { dems, setDems, terrain, setTerrain } = settings;
  const [draft, setDraft] = useState<Dem>();
  const [removing, setRemoving] = useState(false);
  const dem = dems.find((d) => d.id === terrain.source);
  const problem = dem && terrainProblem(dem, projectionOf(basemap));
  const change = (patch: Partial<TerrainSettings>) => setTerrain({ ...terrain, ...patch });
  const update = (patch: Partial<Dem>) => draft && setDraft({ ...draft, ...patch });
  const valid =
    draft &&
    demSchema.safeParse(draft).success &&
    !dems.some((d) => d.id !== draft.id && d.label === draft.label);
  return (
    <Stack gap="xs">
      <SectionHeading>Terrain</SectionHeading>
      {draft ? (
        <Stack gap="xs">
          <Text size="xs" c="dimmed">
            Use a trusted tile server. It can see which areas you view, download or sample for
            profiles.
          </Text>
          <TextInput
            size="xs"
            label="Name"
            value={draft.label}
            onChange={(e) => update({ label: e.currentTarget.value })}
          />
          <TextInput
            size="xs"
            label="Elevation tile URL"
            placeholder="https://…/{z}/{x}/{y}.png"
            value={draft.url}
            onChange={(e) =>
              update({
                url: e.currentTarget.value,
                ...(e.currentTarget.value.includes("{-y}") ? { scheme: "tms" } : {}),
              })
            }
          />
          <Select
            size="xs"
            label="Encoding"
            value={draft.encoding}
            data={[
              { value: "unknown", label: "Unspecified" },
              { value: "mapbox", label: "Mapbox Terrain-RGB" },
              { value: "terrarium", label: "Terrarium" },
            ]}
            allowDeselect={false}
            onChange={(encoding) => update({ encoding: encoding as Dem["encoding"] })}
          />
          <Select
            size="xs"
            label="Tile grid"
            value={draft.projection}
            data={[
              { value: "mercator", label: "Web Mercator" },
              { value: TM35FIN, label: "TM35FIN (BattleLog zoom levels)" },
            ]}
            allowDeselect={false}
            onChange={(projection) => update({ projection: projection as Dem["projection"] })}
          />
          <Group grow>
            <Select
              size="xs"
              label="Tile size"
              value={String(draft.tileSize)}
              data={["256", "512"]}
              allowDeselect={false}
              onChange={(v) => update({ tileSize: v === "512" ? 512 : 256 })}
            />
            <Select
              size="xs"
              label="Scheme"
              value={draft.scheme}
              data={["xyz", "tms"]}
              allowDeselect={false}
              onChange={(v) => update({ scheme: v === "tms" ? "tms" : "xyz" })}
            />
          </Group>
          <Group grow>
            {(["minzoom", "maxzoom"] as const).map((key) => (
              <NumberInput
                key={key}
                size="xs"
                label={key === "minzoom" ? "Minimum zoom" : "Maximum zoom"}
                min={0}
                max={24}
                allowDecimal={false}
                value={draft[key]}
                onChange={(v) => update({ [key]: Number(v) })}
              />
            ))}
          </Group>
          {!valid && (
            <Text size="xs" c="dimmed">
              Use a unique name, an XYZ tile URL and a valid zoom range.
            </Text>
          )}
          <Group>
            <Button size="xs" variant="default" onClick={() => setDraft(undefined)}>
              Cancel
            </Button>
            <Button
              size="xs"
              disabled={!valid}
              onClick={() => {
                const saved = demSchema.parse(draft);
                setDems([...dems.filter((d) => d.id !== saved.id), saved]);
                change({ source: saved.id, enabled: false });
                setDraft(undefined);
              }}
            >
              Save source
            </Button>
          </Group>
        </Stack>
      ) : (
        <>
          {dems.length > 0 ? (
            <Select
              size="xs"
              label="Elevation source"
              placeholder="Choose terrain"
              value={dem?.id ?? null}
              data={dems.map((d) => ({ label: d.label, value: d.id }))}
              onChange={(v) => change({ source: v ?? "", enabled: false })}
            />
          ) : (
            <Text size="xs" c="dimmed">
              Import a TAK package or add a source of elevation tiles.
            </Text>
          )}
          <Group gap={6}>
            <Button
              variant="default"
              size="xs"
              onClick={() =>
                setDraft({
                  id: crypto.randomUUID(),
                  label: "",
                  url: "",
                  scheme: "xyz",
                  tileSize: 256,
                  encoding: "unknown",
                  projection: projectionOf(basemap),
                  minzoom: 0,
                  maxzoom: 14,
                })
              }
            >
              Add source
            </Button>
            {dem && (
              <>
                <Button variant="default" size="xs" onClick={() => setDraft(dem)}>
                  Edit
                </Button>
                <Button variant="default" size="xs" onClick={() => setRemoving(true)}>
                  Remove
                </Button>
              </>
            )}
          </Group>
          {dem && (
            <ConfirmDialog
              opened={removing}
              title={"Remove " + dem.label + "?"}
              confirmLabel="Remove"
              onClose={() => setRemoving(false)}
              onConfirm={() => {
                setDems(dems.filter((d) => d.id !== dem.id));
                setTerrain(flat);
                setRemoving(false);
              }}
            >
              Saved views using this terrain will open without elevation.
            </ConfirmDialog>
          )}
          {problem && (
            <Text size="xs" c="warning.4">
              {problem}
            </Text>
          )}
          {dem && (
            <Switch
              size="xs"
              label="Enable elevation"
              disabled={!!problem && !terrain.enabled}
              checked={terrain.enabled}
              onChange={(e) => change({ enabled: e.currentTarget.checked })}
            />
          )}
          {dem && terrain.enabled && !problem && (
            <>
              {threeD && (
                <>
                  <Text size="xs">Vertical exaggeration · {terrain.exaggeration}×</Text>
                  <Slider
                    aria-label="Vertical exaggeration"
                    min={1}
                    max={4}
                    step={0.25}
                    key={terrain.exaggeration}
                    defaultValue={terrain.exaggeration}
                    onChangeEnd={(exaggeration) => change({ exaggeration })}
                  />
                </>
              )}
              <Switch
                size="xs"
                label="Slope shading"
                checked={terrain.slope}
                onChange={(e) => change({ slope: e.currentTarget.checked })}
              />
              {terrain.slope ? (
                <Text size="xs" c="dimmed">
                  Stronger orange indicates steeper ground.
                </Text>
              ) : (
                <>
                  <Text size="xs">Hillshade · {Math.round(terrain.shade * 100)}%</Text>
                  <Slider
                    aria-label="Hillshade"
                    min={0}
                    max={1}
                    step={0.05}
                    key={terrain.shade}
                    defaultValue={terrain.shade}
                    onChangeEnd={(shade) => change({ shade })}
                  />
                </>
              )}
              <Select
                size="xs"
                label="Contour interval"
                data={[0, 5, 10, 20, 50].map((n) => ({
                  value: String(n),
                  label: n ? n + " m" : "Off",
                }))}
                value={String(terrain.interval)}
                allowDeselect={false}
                onChange={(v) => change({ interval: Number(v) as TerrainSettings["interval"] })}
              />
            </>
          )}
          <Group gap={6}>
            <Button
              size="xs"
              variant="default"
              aria-pressed={!threeD}
              onClick={() => map && setTilted(map, false)}
            >
              2D
            </Button>
            <Button
              size="xs"
              variant="default"
              aria-pressed={threeD}
              onClick={() => {
                if (dem && !problem) change({ enabled: true });
                if (map) setTilted(map, true);
              }}
            >
              3D
            </Button>
            <Button
              size="xs"
              variant="default"
              onClick={() => {
                if (map) setTilted(map, false);
                map?.resetNorthPitch();
                setTerrain({ ...flat, source: terrain.source });
              }}
            >
              Reset
            </Button>
          </Group>
          <Text size="xs" c="dimmed">
            Scroll to pan, pinch to zoom. Hold Option or Alt while scrolling or drag with the right
            or middle mouse button to rotate. Switch to 3D to tilt vertically, including with two
            fingers on a touchscreen.
          </Text>
        </>
      )}
    </Stack>
  );
};
