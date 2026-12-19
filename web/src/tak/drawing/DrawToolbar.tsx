import { Badge, Button, Divider, Group, Kbd, Menu, Paper, Text, Tooltip } from "@mantine/core";
import {
  IconArrowBackUp,
  IconChevronDown,
  IconCircle,
  IconCircles,
  IconDrone,
  IconLasso,
  IconLine,
  IconMapPin,
  IconPointer,
  IconPolygon,
  IconRectangle,
  IconRoute,
  IconRuler2,
  IconShape,
  IconTarget,
  IconTools,
  IconX,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { useKeymap } from "../keys/useKeymap.ts";
import type { SymbolChoice } from "./symbol-catalogue.ts";
import { SymbolPickerButton } from "./SymbolPicker.tsx";
import { hintFor, type TacticalGraphic } from "./tactical-graphics.ts";
import { TacticalGraphicPicker } from "./TacticalGraphicPicker.tsx";
import { type Tool, TOOLS } from "./useDrawing.ts";

const ICONS = {
  marker: IconMapPin,
  line: IconLine,
  polygon: IconPolygon,
  rectangle: IconRectangle,
  circle: IconCircle,
  corridor: IconDrone,
  route: IconRoute,
  rings: IconCircles,
  bullseye: IconTarget,
} as const;

/** Under the Tools menu with Measure, so the toolbar stays short. */
const MENU_TOOLS = ["rings", "bullseye"] as const satisfies Tool[];
const isMenuTool = (tool: Tool | undefined) => MENU_TOOLS.some((id) => id === tool);
// Grouped under one Shape menu to keep the toolbar to one row on a narrow map.
const SHAPE_TOOLS = ["line", "polygon", "rectangle", "circle"] as const satisfies Tool[];
const isShapeTool = (tool: Tool | undefined) => SHAPE_TOOLS.some((id) => id === tool);

/** Their own menu, so later drone tools are added to this one list. */
export const DRONE_TOOLS = ["corridor"] as const satisfies Tool[];
const isDroneTool = (tool: Tool | undefined) => DRONE_TOOLS.some((id) => id === tool);

const HINT: Record<Tool, string> = {
  marker: "Click where the marker goes.",
  line: "Click to add points; click the last point again to finish, or the first to close the line.",
  polygon: "Click to add corners; click the first corner to close.",
  corridor: "Click to add corners; click the first corner to close, then fill in the form.",
  rectangle: "Click one corner, then the opposite corner.",
  circle: "Click the centre, then click again at the edge.",
  route:
    "Click each checkpoint in order; click the last one again to finish, or the first to make a loop.",
  rings: "Click the centre of the range rings.",
  bullseye: "Click the centre of the bullseye.",
};

const TOOLS_HINT =
  "Measure, lasso select (or Shift-drag), laser pointer, range rings and bullseye · ? lists the shortcuts";

const LASSO_HINT =
  "Draw around the items to select, with the mouse or a finger; each outline adds to the selection.";

const SYMBOL_HINT = "Click where the symbol goes.";

const EDIT_HINT =
  "Drag the item or its points. On a line, route or area, drag a midpoint to add a point and right-click a point to remove it.";

type Props = {
  tool: Tool | undefined;
  onChoose: (tool: Tool | undefined) => void;
  graphic: TacticalGraphic | undefined;
  onChooseGraphic: (graphic: TacticalGraphic | undefined) => void;
  symbol: SymbolChoice | undefined;
  onChooseSymbol: (symbol: SymbolChoice) => void;
  /** Why drawing is unavailable, or undefined when it is. */
  disabledReason: string | undefined;
  /** Whether the Drone tools menu is offered: only where the OpenDefence plugins are used. */
  droneTools: boolean;
  /** The plan new items go into; undefined = Live, straight to TAK. */
  planName: string | undefined;
  measuring: boolean;
  onToggleMeasure: () => void;
  /** Lasso selection on: drags draw an outline around items instead of panning. */
  lassoing: boolean;
  onToggleLasso: () => void;
  /** The laser pointer, for briefings: seen on this screen only. */
  laser: boolean;
  onToggleLaser: () => void;
  /** The measurement readout, shown while measuring. */
  children?: ReactNode;
  /** While an existing item's shape is being edited: its name and how to end the edit. */
  editing?: {
    name: string;
    saveLabel: string;
    onSave: () => void;
    onCancel: () => void;
    /** What stands in the way of saving, with its choices. */
    notice?: ReactNode;
  };
  /** Several items picked together: shown in place of the drawing tools. */
  selection?: ReactNode;
  undo?: ReactNode;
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
  /** Where the undo goes: TAK, or the plan being prepared. */
  destination: string;
  disabledReason: string | undefined;
  onUndo: () => void;
}) => (
  <Tooltip
    label={
      disabledReason ??
      (subject
        ? `Undo the latest change, to ${subject} (Ctrl+Z): sends the earlier version to ${destination} again, or deletes what was new (a new corridor is ended instead).`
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

/** Drawing tools over the map; the active tool shows how to use it. */
export const DrawToolbar = ({
  tool,
  onChoose,
  graphic,
  onChooseGraphic,
  symbol,
  onChooseSymbol,
  disabledReason,
  droneTools,
  planName,
  measuring,
  onToggleMeasure,
  lassoing,
  onToggleLasso,
  laser,
  onToggleLaser,
  children,
  editing,
  selection,
  undo,
}: Props) => (
  <Paper className="tak-draw-toolbar" shadow="sm" p={4} withBorder>
    {editing ? (
      <>
        <Group gap={4} wrap="nowrap" justify="space-between">
          <Text fz="xs" fw={600} px={6} truncate>
            Editing {editing.name}
          </Text>
          <Group gap={4} wrap="nowrap">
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
      (selection ?? (
        <ToolButtons
          tool={tool}
          graphic={graphic}
          onChooseGraphic={onChooseGraphic}
          symbol={symbol}
          onChooseSymbol={onChooseSymbol}
          onChoose={onChoose}
          disabledReason={disabledReason}
          droneTools={droneTools}
          planName={planName}
          measuring={measuring}
          onToggleMeasure={onToggleMeasure}
          lassoing={lassoing}
          onToggleLasso={onToggleLasso}
          laser={laser}
          onToggleLaser={onToggleLaser}
          undo={undo}
        >
          {children}
        </ToolButtons>
      ))
    )}
  </Paper>
);

// The button keeps its own title while a tool is active: the hint under the toolbar names the tool.
const DroneToolsMenu = ({
  tool,
  onChoose,
  disabledReason,
}: Pick<Props, "onChoose" | "disabledReason"> & { tool: Tool | undefined }) => {
  const { shortcutOf } = useKeymap();
  const active = isDroneTool(tool);
  return (
    <Menu position="bottom-start" withinPortal>
      <Menu.Target>
        <Button
          size="compact-xs"
          variant={active ? "filled" : "subtle"}
          color={active ? "primary" : "gray"}
          leftSection={<IconDrone size={14} />}
          rightSection={<IconChevronDown size={14} />}
          disabled={!!disabledReason}
          title={disabledReason ?? "Drone tools"}
        >
          <span className="tak-tool-label">Drone tools</span>
        </Button>
      </Menu.Target>
      <Menu.Dropdown>
        {DRONE_TOOLS.map((id) => {
          const Icon = ICONS[id];
          const key = shortcutOf(`draw.${id}`);
          return (
            <Menu.Item
              key={id}
              leftSection={<Icon size={14} />}
              rightSection={key && <Kbd size="xs">{key}</Kbd>}
              onClick={() => onChoose(tool === id ? undefined : id)}
            >
              {TOOLS[id].label}
            </Menu.Item>
          );
        })}
      </Menu.Dropdown>
    </Menu>
  );
};

const ToolButtons = ({
  tool,
  graphic,
  onChooseGraphic,
  symbol,
  onChooseSymbol,
  onChoose,
  disabledReason,
  droneTools,
  planName,
  measuring,
  onToggleMeasure,
  lassoing,
  onToggleLasso,
  laser,
  onToggleLaser,
  children,
  undo,
}: Omit<Props, "editing" | "selection">) => (
  <>
    <Group className="tak-draw-tools" gap={4}>
      {/* A plan catching edits must be unmissable; live is the quiet default. */}
      {planName ? (
        <Badge size="sm" variant="filled" title="Drawings and edits go into this plan">
          Plan: {planName}
        </Badge>
      ) : (
        <Text fz="xs" c="dimmed" px={6} title="Drawings and edits go straight to TAK">
          Live
        </Text>
      )}
      <Divider orientation="vertical" />
      {(["marker", "shape", "route"] as const).map((id) => {
        if (id === "shape") {
          const active = isShapeTool(tool) && !graphic ? tool : undefined;
          const Icon = active ? ICONS[active] : IconShape;
          return (
            <Menu key={id} position="bottom-start" withinPortal>
              <Menu.Target>
                <Button
                  size="compact-xs"
                  variant={active ? "filled" : "subtle"}
                  color={active ? "primary" : "gray"}
                  leftSection={<Icon size={14} />}
                  rightSection={<IconChevronDown size={14} />}
                  disabled={!!disabledReason}
                  title={disabledReason ?? (active ? TOOLS[active].label : "Shape")}
                >
                  <span className="tak-tool-label">{active ? TOOLS[active].label : "Shape"}</span>
                </Button>
              </Menu.Target>
              <Menu.Dropdown>
                {SHAPE_TOOLS.map((shape) => {
                  const ShapeIcon = ICONS[shape];
                  return (
                    <Menu.Item
                      key={shape}
                      leftSection={<ShapeIcon size={14} />}
                      onClick={() => onChoose(active === shape ? undefined : shape)}
                    >
                      {TOOLS[shape].label}
                    </Menu.Item>
                  );
                })}
              </Menu.Dropdown>
            </Menu>
          );
        }
        const Icon = ICONS[id];
        return (
          <Tooltip key={id} label={disabledReason} disabled={!disabledReason} withArrow>
            <Button
              size="compact-xs"
              variant={tool === id && !graphic && !symbol ? "filled" : "subtle"}
              color={tool === id && !graphic && !symbol ? "primary" : "gray"}
              leftSection={<Icon size={14} />}
              aria-pressed={tool === id && !graphic && !symbol}
              disabled={!!disabledReason}
              title={TOOLS[id].label}
              onClick={() => onChoose(tool === id && !graphic && !symbol ? undefined : id)}
            >
              <span className="tak-tool-label">{TOOLS[id].label}</span>
            </Button>
          </Tooltip>
        );
      })}
      <SymbolPickerButton
        value={symbol}
        onChange={onChooseSymbol}
        disabledReason={disabledReason}
      />
      <TacticalGraphicPicker
        value={graphic}
        onChange={onChooseGraphic}
        disabledReason={disabledReason}
      />
      {droneTools && (
        <DroneToolsMenu
          tool={tool && !graphic && !symbol ? tool : undefined}
          onChoose={onChoose}
          disabledReason={disabledReason}
        />
      )}
      <Divider orientation="vertical" />
      <Menu position="bottom-end" withinPortal>
        <Menu.Target>
          <Button
            size="compact-xs"
            variant={measuring || lassoing || laser || isMenuTool(tool) ? "filled" : "subtle"}
            color={measuring || lassoing || laser || isMenuTool(tool) ? "primary" : "gray"}
            leftSection={<IconTools size={14} />}
            rightSection={<IconChevronDown size={14} />}
            title={TOOLS_HINT}
          >
            <span className="tak-tool-label">Tools</span>
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item leftSection={<IconRuler2 size={14} />} onClick={onToggleMeasure}>
            {measuring ? "Stop measuring" : "Measure"}
          </Menu.Item>
          <Menu.Item leftSection={<IconLasso size={14} />} onClick={onToggleLasso}>
            {lassoing ? "Stop lasso" : "Lasso select"}
          </Menu.Item>
          <Menu.Item
            leftSection={<IconPointer size={14} />}
            rightSection={<Kbd size="xs">L</Kbd>}
            title="Point things out on this screen; hold the button to draw strokes that fade"
            onClick={onToggleLaser}
          >
            {laser ? "Stop laser pointer" : "Laser pointer"}
          </Menu.Item>
          {MENU_TOOLS.map((id) => {
            const Icon = ICONS[id];
            return (
              <Menu.Item
                key={id}
                leftSection={<Icon size={14} />}
                disabled={!!disabledReason}
                title={disabledReason}
                onClick={() => onChoose(tool === id ? undefined : id)}
              >
                {TOOLS[id].label}
              </Menu.Item>
            );
          })}
        </Menu.Dropdown>
      </Menu>
      {undo}
      {(tool || measuring || lassoing || laser) && (
        <Button
          size="compact-xs"
          variant="subtle"
          color="gray"
          leftSection={<IconX size={14} />}
          onClick={() =>
            measuring
              ? onToggleMeasure()
              : lassoing
                ? onToggleLasso()
                : laser
                  ? onToggleLaser()
                  : onChoose(undefined)
          }
        >
          <span className="tak-tool-label">Stop (Esc)</span>
        </Button>
      )}
    </Group>
    {lassoing && (
      <Text fz="xs" c="dimmed" px={6} pt={2}>
        {LASSO_HINT}
      </Text>
    )}
    {tool && (
      <Text fz="xs" c="dimmed" px={6} pt={2}>
        {(graphic && hintFor(graphic)) ?? (symbol ? SYMBOL_HINT : HINT[tool])}
      </Text>
    )}
    {measuring && children}
  </>
);
