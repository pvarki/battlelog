import {
  Button,
  ColorSwatch,
  Group,
  Modal,
  Select,
  Slider,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useState } from "react";
import type { StrokeStyle } from "../cot.ts";
import { useUnits } from "../settings.ts";
import { formatRange } from "../units.ts";
import { BuildingSidesField } from "./BuildingSidesField.tsx";
import { DEFAULT_LAST_STYLE, useLastStyle } from "./last-style.ts";
import { LocationErrorSelect } from "./LocationErrorSelect.tsx";
import { DEFAULT_MARK, type Mark, markerLook, markLabel, useRecentMarks } from "./mark-palette.ts";
import { MarkImage, MarkPalette } from "./MarkPalette.tsx";
import {
  defaultWaypointNames,
  type NewMarker,
  type NewRoute,
  type ShapeStyle,
} from "./new-items.ts";
import type { Drawn } from "./useDrawing.ts";

/** ATAK's drawing palette. */
const COLORS = [
  "#ffffff",
  "#ffff00",
  "#ff7700",
  "#ff0000",
  "#ff00ff",
  "#0000ff",
  "#00ffff",
  "#00ff00",
  "#000000",
];

const KIND_LABEL = {
  marker: "Marker",
  line: "Line",
  polygon: "Area",
  rectangle: "Rectangle",
  circle: "Circle",
  route: "Route",
};

export const Palette = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (color: string) => void;
}) => (
  <Group gap={6} role="radiogroup" aria-label="Colour">
    {COLORS.map((color) => (
      <UnstyledButton
        key={color}
        role="radio"
        aria-checked={value === color}
        aria-label={color}
        onClick={() => onChange(color)}
      >
        <ColorSwatch
          color={color}
          size={22}
          style={{
            outline: value === color ? "2px solid var(--mantine-color-accent-4)" : undefined,
            outlineOffset: 2,
          }}
        />
      </UnstyledButton>
    ))}
  </Group>
);

type Props = {
  drawn: Drawn;
  defaultName: string;
  onCancel: () => void;
  onSaveShape: (style: ShapeStyle) => void;
  onSaveMarker: (marker: Omit<NewMarker, "position">) => void;
  onSaveRoute: (route: Omit<NewRoute, "points">) => void;
  saveLabel: string;
  /** Hears the shape's style as it is chosen, so the map can show the result before saving. */
  onStyle?: (style: ShapeStyle) => void;
  /** The mark chosen in the palette before the marker was placed. */
  initialMark?: Mark;
  /** The map it was drawn on: a rectangle's front is picked there. */
  map?: MapLibreMap;
};

// Over the side panel, clear of the map: a rectangle's front is clicked on the map while this is open.
const BESIDE_MAP = {
  withOverlay: false,
  closeOnClickOutside: false,
  trapFocus: false,
  styles: {
    inner: { pointerEvents: "none", justifyContent: "flex-start" },
    content: { pointerEvents: "auto" },
  },
} as const;

/** Name and style for what was just drawn, then it goes to TAK. */
export const NewItemDialog = ({
  drawn,
  defaultName,
  onCancel,
  onSaveShape,
  onSaveMarker,
  onSaveRoute,
  saveLabel,
  onStyle,
  initialMark,
  map,
}: Props) => {
  const units = useUnits();
  const isMarker = drawn.kind === "marker";
  const isRoute = drawn.kind === "route";
  const isShape = !isMarker && !isRoute;
  const [lastStyle, setLastStyle] = useLastStyle();
  const [initialStyle] = useState(isShape ? lastStyle : DEFAULT_LAST_STYLE);
  const [name, setName] = useState(defaultName);
  const [remarks, setRemarks] = useState("");
  const [color, setColor] = useState(initialStyle.stroke);
  const [strokeStyle, setStrokeStyle] = useState<StrokeStyle>(initialStyle.strokeStyle);
  const [strokeWeight, setStrokeWeight] = useState(initialStyle.strokeWeight);
  const [fillOpacity, setFillOpacity] = useState(initialStyle.fillOpacity);
  const [labelsOn, setLabelsOn] = useState(drawn.kind === "circle");
  const [tacticalOverlay, setTacticalOverlay] = useState(false);
  const [front, setFront] = useState(0);
  const [sidc, setSidc] = useState("");
  const [mark, setMark] = useState(initialMark ?? DEFAULT_MARK);
  const [markDraft, setMarkDraft] = useState<Mark>();
  const [, rememberRecent] = useRecentMarks();
  const [locationError, setLocationError] = useState<NewMarker["locationError"]>();
  const [waypointNames, setWaypointNames] = useState(
    drawn.kind === "route" ? defaultWaypointNames(defaultName, drawn.points.length) : [],
  );
  const closed = drawn.kind !== "marker" && drawn.kind !== "line" && !isRoute;

  const shapeStyle = (): ShapeStyle => ({
    name: name.trim(),
    remarks,
    stroke: color,
    strokeWeight,
    strokeStyle,
    fillOpacity: closed ? fillOpacity : 0,
    labelsOn,
    sidc: sidc.trim() || undefined,
    tacticalOverlay,
    front,
  });
  // Re-announce only when a styled field changes.
  useEffect(() => {
    if (isShape) onStyle?.(shapeStyle());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the shape's kind and helpers are not style fields
  }, [
    onStyle,
    name,
    color,
    strokeWeight,
    strokeStyle,
    fillOpacity,
    labelsOn,
    sidc,
    tacticalOverlay,
    front,
  ]);

  useEffect(() => {
    if (isShape) setLastStyle({ stroke: color, fillOpacity, strokeWeight, strokeStyle });
  }, [isShape, setLastStyle, color, fillOpacity, strokeWeight, strokeStyle]);

  const save = () => {
    if (isMarker) {
      rememberRecent(mark);
      onSaveMarker({ name: name.trim(), remarks, ...markerLook(mark), locationError });
    } else if (isRoute) onSaveRoute({ name: name.trim(), remarks, color, waypointNames });
    else onSaveShape(shapeStyle());
  };

  return (
    <>
      <Modal
        opened
        onClose={onCancel}
        title={`New ${KIND_LABEL[drawn.kind].toLowerCase()}`}
        size="md"
        centered
        // Mantine hears Esc on the window: the Change dialog's Esc mustn't discard the marker too.
        closeOnEscape={!markDraft}
        {...(drawn.kind === "rectangle" ? BESIDE_MAP : {})}
      >
        <Stack
          gap="sm"
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {drawn.kind === "circle" && (
            <Text fz="xs" c="dimmed">
              Radius {formatRange(drawn.radius, units.distance)}
            </Text>
          )}
          <TextInput
            size="xs"
            label="Name"
            value={name}
            onChange={(e) => setName(e.currentTarget.value)}
            data-autofocus
          />
          {isMarker && (
            <Group gap="xs" wrap="nowrap">
              <span className="tak-mark-tile-image">
                <MarkImage mark={mark} />
              </span>
              <Text fz="sm" truncate style={{ flex: 1 }}>
                {markLabel(mark)}
              </Text>
              <Button size="xs" variant="default" onClick={() => setMarkDraft(mark)}>
                Change…
              </Button>
            </Group>
          )}
          {!isMarker && (
            <div>
              <Text fz="xs" fw={500} mb={4}>
                Colour
              </Text>
              <Palette value={color} onChange={setColor} />
            </div>
          )}
          {isRoute && (
            <Stack gap={4}>
              <Text fz="xs" fw={500}>
                Checkpoints
              </Text>
              <Text fz="xs" c="dimmed">
                A point without a name is an unnamed turn point.
              </Text>
              {waypointNames.map((waypoint, i) => (
                <TextInput
                  // biome-ignore lint/suspicious/noArrayIndexKey: one input per drawn point, in order
                  key={i}
                  size="xs"
                  aria-label={`Checkpoint ${i + 1} name`}
                  leftSection={<Text fz="xs">{i + 1}</Text>}
                  value={waypoint}
                  onChange={(e) => {
                    const value = e.currentTarget.value;
                    setWaypointNames((names) => names.map((n, j) => (j === i ? value : n)));
                  }}
                />
              ))}
            </Stack>
          )}
          {!isMarker && !isRoute && (
            <>
              <Group grow>
                <Select
                  size="xs"
                  label="Line"
                  data={[
                    { value: "solid", label: "Solid" },
                    { value: "dashed", label: "Dashed" },
                    { value: "dotted", label: "Dotted" },
                    { value: "outlined", label: "Outlined" },
                  ]}
                  value={strokeStyle}
                  onChange={(v) => v && setStrokeStyle(v as StrokeStyle)}
                  allowDeselect={false}
                  comboboxProps={{ withinPortal: true }}
                />
                <div>
                  <Text fz="xs" fw={500} mb={10}>
                    Width {strokeWeight}
                  </Text>
                  <Slider
                    size="xs"
                    min={1}
                    max={8}
                    step={1}
                    value={strokeWeight}
                    onChange={setStrokeWeight}
                    label={null}
                    aria-label="Line width"
                  />
                </div>
              </Group>
              {closed && (
                <div>
                  <Text fz="xs" fw={500} mb={10}>
                    Fill {Math.round(fillOpacity * 100)} %
                  </Text>
                  <Slider
                    size="xs"
                    min={0}
                    max={1}
                    step={0.05}
                    value={fillOpacity}
                    onChange={setFillOpacity}
                    label={null}
                    aria-label="Fill opacity"
                  />
                </div>
              )}
              <Switch
                size="xs"
                label="Show name and measurements"
                checked={labelsOn}
                onChange={(e) => setLabelsOn(e.currentTarget.checked)}
              />
              {drawn.kind === "rectangle" && (
                <BuildingSidesField
                  corners={drawn.points}
                  on={tacticalOverlay}
                  onOn={setTacticalOverlay}
                  front={front}
                  onFront={setFront}
                  map={map}
                />
              )}
              <TextInput
                size="xs"
                label="Tactical graphic code (optional)"
                description="2525C code as ATAK uses it, e.g. G*G*GLB---****X for a boundary"
                value={sidc}
                onChange={(e) => setSidc(e.currentTarget.value.toUpperCase())}
              />
            </>
          )}
          {isMarker && (
            <LocationErrorSelect
              value={locationError}
              onChange={setLocationError}
              description="How accurate the position is. Matters if the marker could be a target for fires."
            />
          )}
          <Textarea
            size="xs"
            label="Remarks"
            autosize
            minRows={2}
            maxRows={6}
            value={remarks}
            onChange={(e) => setRemarks(e.currentTarget.value)}
          />
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={onCancel}>
              Discard
            </Button>
            <Button size="xs" type="submit" disabled={!name.trim()}>
              {saveLabel}
            </Button>
          </Group>
        </Stack>
      </Modal>
      <Modal
        opened={!!markDraft}
        onClose={() => setMarkDraft(undefined)}
        title="Change mark"
        size="lg"
        centered
      >
        <Stack gap="sm">
          <MarkPalette value={markDraft} onPick={setMarkDraft} />
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setMarkDraft(undefined)}>
              Cancel
            </Button>
            <Button
              size="xs"
              onClick={() => {
                if (markDraft) setMark(markDraft);
                setMarkDraft(undefined);
              }}
            >
              Use
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
};
