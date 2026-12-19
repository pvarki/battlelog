import {
  Button,
  CloseButton,
  Group,
  NumberInput,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  TextInput,
} from "@mantine/core";
import { IconCheck, IconCircles, IconTarget, IconTrash } from "@tabler/icons-react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { Position } from "../cot.ts";
import { Palette } from "./NewItemDialog.tsx";
import {
  cardPlacement,
  isValidLook,
  MAX_RINGS,
  type RingsKind,
  type RingsLook,
} from "./rings-look.ts";

/** Follows the map as it pans, so the card stays beside its point. */
const useMapMoves = (map: MapLibreMap) => {
  const [, setMoves] = useState(0);
  useEffect(() => {
    const moved = () => setMoves((n) => n + 1);
    map.on("move", moved);
    return () => {
      map.off("move", moved);
    };
  }, [map]);
};

type Props = {
  kind: RingsKind;
  map: MapLibreMap;
  /** The centre, which the card sits beside. */
  at: Position;
  /** The item the rings are on; undefined for a point picked on the map. */
  around: string | undefined;
  value: RingsLook;
  onChange: (look: RingsLook) => void;
  onCancel: () => void;
  onSave: () => void;
  saveLabel: string;
  /** Deletes the rings being changed; undefined for new ones. */
  onRemove: (() => void) | undefined;
};

/** Range rings or a bullseye, set in a card beside its centre while the map previews them. */
export const RingsCard = ({
  kind,
  map,
  at,
  around,
  value,
  onChange,
  onCancel,
  onSave,
  saveLabel,
  onRemove,
}: Props) => {
  useMapMoves(map);
  const card = useRef<HTMLFormElement>(null);
  const [size, setSize] = useState<[number, number]>([320, 320]);
  useEffect(() => {
    const el = card.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize([el.offsetWidth, el.offsetHeight]));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [onCancel]);
  const container = map.getContainer().getBoundingClientRect();
  const { x, y } = map.project(at);
  const place = cardPlacement([x, y], size, [container.width, container.height]);

  const isBullseye = kind === "bullseye";
  const set = (change: Partial<RingsLook>) => onChange({ ...value, ...change });
  const numberOf = (input: number | string) => (typeof input === "number" ? input : 0);
  const valid = isValidLook(kind, value);
  const title = isBullseye ? "Bullseye" : "Range rings";
  const Icon = isBullseye ? IconTarget : IconCircles;

  return (
    <form
      ref={card}
      className="tak-rings-card"
      aria-label={title}
      style={{
        left: container.left + place.left,
        top: container.top + place.top,
        // A phone docks it to the map's foot instead.
        ["--tak-map-left" as string]: `${container.left}px`,
        ["--tak-map-width" as string]: `${container.width}px`,
        ["--tak-map-bottom" as string]: `${window.innerHeight - container.bottom}px`,
      }}
      onSubmit={(e) => {
        e.preventDefault();
        if (valid) onSave();
      }}
    >
      <Stack gap="sm">
        <Group gap="xs" wrap="nowrap" justify="space-between" align="flex-start">
          <Group gap="xs" wrap="nowrap" miw={0}>
            <Icon size={16} />
            <div style={{ minWidth: 0 }}>
              <Text fz="sm" fw={600}>
                {title}
              </Text>
              {around && (
                <Text fz="xs" c="dimmed" truncate>
                  around {around}
                </Text>
              )}
            </div>
          </Group>
          <CloseButton size="sm" title="Discard (Esc)" onClick={onCancel} />
        </Group>
        {(isBullseye || !around) && (
          <TextInput
            size="xs"
            label="Name"
            value={value.name}
            onChange={(e) => set({ name: e.currentTarget.value })}
            data-autofocus
          />
        )}
        <Group grow gap="xs" align="flex-start">
          {isBullseye ? (
            <NumberInput
              size="xs"
              label="Radius"
              suffix=" m"
              min={1}
              value={value.radius}
              onChange={(v) => set({ radius: numberOf(v) })}
            />
          ) : (
            <NumberInput
              size="xs"
              label="Radius of the first ring"
              suffix=" m"
              min={1}
              value={value.spacing}
              onChange={(v) => set({ spacing: numberOf(v) })}
            />
          )}
          <NumberInput
            size="xs"
            label="Rings"
            min={isBullseye ? 0 : 1}
            max={MAX_RINGS}
            allowDecimal={false}
            value={value.count}
            onChange={(v) => set({ count: Math.min(MAX_RINGS, numberOf(v)) })}
          />
        </Group>
        <Palette value={value.color} onChange={(color) => set({ color })} />
        {isBullseye ? (
          <>
            <SegmentedControl
              size="xs"
              fullWidth
              aria-label="Bearings"
              data={[
                { value: "from", label: "Bearing from centre" },
                { value: "to", label: "Bearing to centre" },
              ]}
              value={value.edgeToCenter ? "to" : "from"}
              onChange={(v) => set({ edgeToCenter: v === "to" })}
            />
            <Switch
              size="xs"
              label="Bearings in mils"
              labelPosition="left"
              className="tak-rings-switch"
              checked={value.mils}
              onChange={(e) => set({ mils: e.currentTarget.checked })}
            />
          </>
        ) : (
          <Switch
            size="xs"
            label="Distance labels on the rings"
            labelPosition="left"
            className="tak-rings-switch"
            checked={value.labelsOn}
            onChange={(e) => set({ labelsOn: e.currentTarget.checked })}
          />
        )}
        {around && (
          <Switch
            size="xs"
            label="Stays with the item when it moves"
            labelPosition="left"
            className="tak-rings-switch"
            checked={value.follow}
            onChange={(e) => set({ follow: e.currentTarget.checked })}
          />
        )}
        <Group gap="xs">
          <Button size="xs" type="submit" disabled={!valid} leftSection={<IconCheck size={14} />}>
            {saveLabel}
          </Button>
          {onRemove ? (
            <Button
              size="xs"
              variant="default"
              color="danger"
              leftSection={<IconTrash size={14} />}
              onClick={onRemove}
            >
              Remove {isBullseye ? "bullseye" : "rings"}
            </Button>
          ) : (
            <Button size="xs" variant="default" onClick={onCancel}>
              Discard
            </Button>
          )}
        </Group>
      </Stack>
    </form>
  );
};
