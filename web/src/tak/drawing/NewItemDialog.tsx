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
import { useEffect, useState } from "react";
import type { StrokeStyle } from "../cot.ts";
import { formatDistance } from "../geo.ts";
import { useIconsets } from "../map/iconsets.ts";
import { BuildingSidesField } from "./BuildingSidesField.tsx";
import { IconsetPicker } from "./IconsetPicker.tsx";
import { DEFAULT_LAST_STYLE, useLastStyle } from "./last-style.ts";
import { LocationErrorSelect } from "./LocationErrorSelect.tsx";
import {
  defaultWaypointNames,
  type NewMarker,
  type NewRoute,
  type ShapeStyle,
} from "./new-items.ts";
import { cotTypeOf, sidcOf, type SymbolChoice } from "./symbol-catalogue.ts";
import { DEFAULT_SYMBOL, SymbolPicker } from "./SymbolPicker.tsx";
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

const MARKER_KINDS: { value: NewMarker["kind"]; label: string }[] = [
  { value: "spot", label: "Spot" },
  { value: "h", label: "Hostile" },
  { value: "f", label: "Friendly" },
  { value: "n", label: "Neutral" },
  { value: "u", label: "Unknown" },
  { value: "symbol", label: "Symbol" },
];
const ICON_KIND = { value: "icon" as const, label: "Icon" };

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
  /** A symbol chosen before the marker was placed. */
  initialSymbol?: SymbolChoice;
};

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
  initialSymbol,
}: Props) => {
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
  const [markerKind, setMarkerKind] = useState<NewMarker["kind"]>(
    initialSymbol ? "symbol" : "spot",
  );
  const [symbol, setSymbol] = useState(initialSymbol ?? DEFAULT_SYMBOL);
  const [icon, setIcon] = useState<NewMarker["icon"]>();
  const [locationError, setLocationError] = useState<NewMarker["locationError"]>();
  const hasIconsets = useIconsets().sets.length > 0;
  const [waypointNames, setWaypointNames] = useState(
    drawn.kind === "route" ? defaultWaypointNames(defaultName, drawn.points.length) : [],
  );
  const closed = drawn.kind !== "marker" && drawn.kind !== "line" && !isRoute;
  const missingIcon = isMarker && markerKind === "icon" && !icon;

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
    if (isMarker)
      onSaveMarker({
        name: name.trim(),
        remarks,
        kind: markerKind,
        color,
        icon,
        symbol:
          markerKind === "symbol" ? { sidc: sidcOf(symbol), type: cotTypeOf(symbol) } : undefined,
        locationError,
      });
    else if (isRoute) onSaveRoute({ name: name.trim(), remarks, color, waypointNames });
    else onSaveShape(shapeStyle());
  };

  return (
    <Modal
      opened
      onClose={onCancel}
      title={`New ${KIND_LABEL[drawn.kind].toLowerCase()}`}
      size={isMarker && markerKind === "symbol" ? "lg" : "md"}
      centered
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
            Radius {formatDistance(drawn.radius)}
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
          <Select
            label="Kind"
            data={hasIconsets ? [...MARKER_KINDS, ICON_KIND] : MARKER_KINDS}
            value={markerKind}
            onChange={(v) => v && setMarkerKind(v as NewMarker["kind"])}
            allowDeselect={false}
            comboboxProps={{ withinPortal: true }}
          />
        )}
        {isMarker && markerKind === "symbol" && (
          <SymbolPicker value={symbol} onChange={setSymbol} name={name.trim()} />
        )}
        {isMarker && markerKind === "icon" && (
          <IconsetPicker value={icon?.path} onChange={setIcon} />
        )}
        {(!isMarker || markerKind === "spot") && (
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
          <Button size="xs" type="submit" disabled={!name.trim() || missingIcon}>
            {saveLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
