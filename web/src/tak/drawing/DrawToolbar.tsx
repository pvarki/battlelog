import { ActionIcon, Button, Group, Kbd, Paper, Text, Tooltip } from "@mantine/core";
import {
  IconArrowBackUp,
  IconLasso,
  IconPencil,
  IconPointer,
  IconRotate2,
  IconRotateClockwise2,
  IconRuler2,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { StyleBar } from "./StyleBar.tsx";
import { hintFor, type TacticalGraphic } from "./tactical-graphics.ts";
import { type Tool, TOOLS } from "./useDrawing.ts";

const HINT: Record<Tool, string> = {
  marker: "Click where the marker goes",
  line: "Click to add a point · click the last point again, Enter or Finish to end · the first point closes it",
  polygon: "Click to add a corner · click the first corner, Enter or Finish to close",
  corridor: "Click to add a corner · click the first corner to close, then fill in the form",
  rectangle: "Click two corners for the front, then click to set the depth",
  circle: "Click the centre, then click at the edge",
  route: "Click each checkpoint in order · Enter or Finish to end · the first point makes a loop",
  rings: "Click the centre of the range rings",
  bullseye: "Click the centre of the bullseye",
};

const EDIT_HINT =
  "Drag the item or its points. On a line, route or area, drag a midpoint to add a point and right-click a point to remove it.";

/** Shapes whose style the style bar sets; the rest are styled in their own dialogs. */
const STYLED: Tool[] = ["line", "polygon", "rectangle", "circle"];
const RotateButtons = ({ onRotate }: { onRotate: (degrees: number) => void }) => (
  <>
    {([-1, 1] as const).map((way) => {
      const label = `Rotate ${way < 0 ? "anticlockwise" : "clockwise"} 5° (Shift: 1°)`;
      return (
        <Tooltip key={way} label={label} withArrow>
          <ActionIcon
            variant="subtle"
            color="gray"
            aria-label={label}
            onClick={(e) => onRotate(way * (e.shiftKey ? 1 : 5))}
          >
            {way < 0 ? <IconRotate2 size={16} /> : <IconRotateClockwise2 size={16} />}
          </ActionIcon>
        </Tooltip>
      );
    })}
  </>
);

type Props = {
  tool: Tool | undefined;
  graphic: TacticalGraphic | undefined;
  measuring: boolean;
  /** Lasso selection on: drags draw an outline around items instead of panning. */
  lassoing: boolean;
  /** The laser pointer, for briefings: seen on this screen only. */
  laser: boolean;
  /** Ends whatever is under way, as Esc does. */
  onStop: () => void;
  /** The measurement readout, shown while measuring. */
  children?: ReactNode;
  /** While an existing item's shape is being edited: its name and how to end the edit. */
  editing?: {
    name: string;
    saveLabel: string;
    onSave: () => void;
    onCancel: () => void;
    /** Turns the edited item clockwise by `degrees`; undefined when it can't be turned. */
    onRotate?: (degrees: number) => void;
    /** What stands in the way of saving, with its choices. */
    notice?: ReactNode;
  };
  /** Several items picked together: shown in place of the armed hint. */
  selection?: ReactNode;
};

/**
 * Undoes the latest change made in this session by writing again, so
 * whoever sees the item sees the undo too.
 */
export const UndoButton = ({
  subject,
  destination,
  disabledReason,
  onUndo,
}: {
  /** What the latest change was to; undefined when there is nothing to undo. */
  subject: string | undefined;
  /** The local plan the undo is kept in. */
  destination: string;
  disabledReason: string | undefined;
  onUndo: () => void;
}) => (
  <Tooltip
    label={
      disabledReason ??
      (subject
        ? `Undo the latest change, to ${subject} (Ctrl+Z): restores the earlier version in ${destination}, or removes what was new (a new corridor is ended instead). Nothing is sent.`
        : "Nothing changed in this session yet")
    }
    multiline
    w={280}
    withArrow
  >
    <Button
      size="compact-xs"
      variant="subtle"
      color="gray"
      leftSection={<IconArrowBackUp size={14} />}
      disabled={!!disabledReason || !subject}
      onClick={onUndo}
    >
      <span className="tak-tool-label">Undo</span>
    </Button>
  </Tooltip>
);

const Armed = ({
  icon,
  title,
  hint,
  onStop,
}: {
  icon: ReactNode;
  title: string;
  hint: string;
  onStop: () => void;
}) => (
  <Group gap={6} wrap="nowrap" px={6} className="tak-armed">
    {icon}
    <Text fz="xs" fw={600} style={{ flexShrink: 0 }}>
      {title}
    </Text>
    <Text fz="xs" c="dimmed" className="tak-armed-hint">
      {hint}
    </Text>
    <Button
      size="compact-xs"
      variant="subtle"
      color="gray"
      rightSection={<Kbd size="xs">Esc</Kbd>}
      onClick={onStop}
      style={{ flexShrink: 0 }}
    >
      Stop
    </Button>
  </Group>
);

/**
 * What the map is armed for, how to go on and how to stop, with the style bar
 * while a shape is drawn; the edit and selection bars take its place.
 */
export const DrawToolbar = ({
  tool,
  graphic,
  measuring,
  lassoing,
  laser,
  onStop,
  children,
  editing,
  selection,
}: Props) => (
  <Paper className="tak-draw-toolbar" shadow="sm" p={4} withBorder>
    {editing ? (
      <>
        <Group gap={4} wrap="nowrap" justify="space-between">
          <Text fz="xs" fw={600} px={6} truncate>
            Editing {editing.name}
          </Text>
          <Group gap={4} wrap="nowrap">
            {editing.onRotate && <RotateButtons onRotate={editing.onRotate} />}
            <Button size="compact-xs" variant="subtle" color="gray" onClick={editing.onCancel}>
              Cancel (Esc)
            </Button>
            <Button size="compact-xs" onClick={editing.onSave}>
              {editing.saveLabel}
            </Button>
          </Group>
        </Group>
        <Text fz="xs" c="dimmed" px={6} pt={2}>
          {EDIT_HINT}
        </Text>
        {editing.notice}
      </>
    ) : (
      (selection ??
      (measuring ? (
        <>
          <Armed
            icon={<IconRuler2 size={14} />}
            title="Measuring"
            hint="Click points for distance and bearing"
            onStop={onStop}
          />
          {children}
        </>
      ) : lassoing ? (
        <Armed
          icon={<IconLasso size={14} />}
          title="Lasso"
          hint="Draw around the items to select; each outline adds to the selection"
          onStop={onStop}
        />
      ) : laser ? (
        <Armed
          icon={<IconPointer size={14} />}
          title="Laser pointer"
          hint="Hold the button to draw strokes that fade, seen on this screen only"
          onStop={onStop}
        />
      ) : (
        tool && (
          <>
            <Armed
              icon={<IconPencil size={14} />}
              title={`Drawing: ${graphic?.name ?? TOOLS[tool].label}`}
              hint={(graphic && hintFor(graphic)) ?? HINT[tool]}
              onStop={onStop}
            />
            {!graphic && STYLED.includes(tool) && <StyleBar filled={tool !== "line"} />}
          </>
        )
      )))
    )}
  </Paper>
);
