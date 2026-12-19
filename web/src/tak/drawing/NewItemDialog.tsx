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
import { t } from "../../i18n/index.ts";
import type { StrokeStyle } from "../cot.ts";
import { formatDistance } from "../geo.ts";
import { useIconsets } from "../map/iconsets.ts";
import { IconsetPicker } from "./IconsetPicker.tsx";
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
  { value: "spot", label: t("tak.drawing.spot") },
  { value: "h", label: t("tak.drawing.hostile") },
  { value: "f", label: t("tak.drawing.friendly") },
  { value: "n", label: t("tak.drawing.neutral") },
  { value: "u", label: t("tak.drawing.unknown") },
  { value: "symbol", label: t("tak.drawing.symbol") },
];
const ICON_KIND = { value: "icon" as const, label: t("tak.drawing.icon") };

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
  <Group gap={6} role="radiogroup" aria-label={t("tak.drawing.colour")}>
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
  const [name, setName] = useState(defaultName);
  const [remarks, setRemarks] = useState("");
  const [color, setColor] = useState("#ffff00");
  const [strokeStyle, setStrokeStyle] = useState<StrokeStyle>("solid");
  const [strokeWeight, setStrokeWeight] = useState(3);
  const [fillOpacity, setFillOpacity] = useState(0.25);
  const [labelsOn, setLabelsOn] = useState(drawn.kind === "circle");
  const [sidc, setSidc] = useState("");
  const [markerKind, setMarkerKind] = useState<NewMarker["kind"]>(
    initialSymbol ? "symbol" : "spot",
  );
  const [symbol, setSymbol] = useState(initialSymbol ?? DEFAULT_SYMBOL);
  const [icon, setIcon] = useState<NewMarker["icon"]>();
  const hasIconsets = useIconsets().sets.length > 0;
  const [waypointNames, setWaypointNames] = useState(
    drawn.kind === "route" ? defaultWaypointNames(defaultName, drawn.points.length) : [],
  );
  const isMarker = drawn.kind === "marker";
  const isRoute = drawn.kind === "route";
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
  });
  // Re-announce only when a styled field changes.
  useEffect(() => {
    if (!isMarker && !isRoute) onStyle?.(shapeStyle());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the shape's kind and helpers are not style fields
  }, [onStyle, name, color, strokeWeight, strokeStyle, fillOpacity, labelsOn, sidc]);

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
            {t("tak.drawing.radius", { value: formatDistance(drawn.radius) })}
          </Text>
        )}
        <TextInput
          size="xs"
          label={t("common.name")}
          value={name}
          onChange={(e) => setName(e.currentTarget.value)}
          data-autofocus
        />
        {isMarker && (
          <Select
            label={t("tak.drawing.kind")}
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
              {t("tak.drawing.colour")}
            </Text>
            <Palette value={color} onChange={setColor} />
          </div>
        )}
        {isRoute && (
          <Stack gap={4}>
            <Text fz="xs" fw={500}>
              {t("tak.drawing.checkpoints")}
            </Text>
            <Text fz="xs" c="dimmed">
              {t("tak.drawing.aPointWithoutAName")}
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
                label={t("tak.drawing.line")}
                data={[
                  { value: "solid", label: t("tak.drawing.solid") },
                  { value: "dashed", label: t("tak.drawing.dashed") },
                  { value: "dotted", label: t("tak.drawing.dotted") },
                  { value: "outlined", label: t("tak.drawing.outlined") },
                ]}
                value={strokeStyle}
                onChange={(v) => v && setStrokeStyle(v as StrokeStyle)}
                allowDeselect={false}
                comboboxProps={{ withinPortal: true }}
              />
              <div>
                <Text fz="xs" fw={500} mb={10}>
                  {t("tak.drawing.width", { value: strokeWeight })}
                </Text>
                <Slider
                  size="xs"
                  min={1}
                  max={8}
                  step={1}
                  value={strokeWeight}
                  onChange={setStrokeWeight}
                  label={null}
                  aria-label={t("tak.drawing.lineWidth")}
                />
              </div>
            </Group>
            {closed && (
              <div>
                <Text fz="xs" fw={500} mb={10}>
                  {t("tak.drawing.fill", { value: Math.round(fillOpacity * 100) })}
                </Text>
                <Slider
                  size="xs"
                  min={0}
                  max={1}
                  step={0.05}
                  value={fillOpacity}
                  onChange={setFillOpacity}
                  label={null}
                  aria-label={t("tak.drawing.fillOpacity")}
                />
              </div>
            )}
            <Switch
              size="xs"
              label={t("tak.drawing.showNameAndMeasurements")}
              checked={labelsOn}
              onChange={(e) => setLabelsOn(e.currentTarget.checked)}
            />
            <TextInput
              size="xs"
              label={t("tak.drawing.tacticalGraphicCodeOptional")}
              description={t("tak.drawing.2525cCodeAsAtakUses")}
              value={sidc}
              onChange={(e) => setSidc(e.currentTarget.value.toUpperCase())}
            />
          </>
        )}
        <Textarea
          size="xs"
          label={t("tak.drawing.remarks")}
          autosize
          minRows={2}
          maxRows={6}
          value={remarks}
          onChange={(e) => setRemarks(e.currentTarget.value)}
        />
        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={onCancel}>
            {t("tak.drawing.discard")}
          </Button>
          <Button size="xs" type="submit" disabled={!name.trim() || missingIcon}>
            {saveLabel}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};
