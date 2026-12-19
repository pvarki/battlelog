import { useState } from "react";
import type { Position } from "./cot.ts";
import type { RabEnd } from "./drawing/rab.ts";
import { defaultRingsLook, type RingsLook } from "./drawing/rings-look.ts";
import { type Tool, TOOLS, type useDrawing } from "./drawing/useDrawing.ts";
import type { useMeasure } from "./drawing/useMeasure.ts";
import type { RabTool } from "./drawing/useRabLine.ts";

/** What a map click does besides selecting, apart from drawing and measuring, which own their state. */
type Mode = "lasso" | "laser" | "move" | "bloodhound" | "redx";

/**
 * The map's interaction tools and the switches between them: one at a time,
 * so starting any tool ends the others (a group Move left on would turn the next
 * map click into a move). Also the group of items picked together.
 */
export const useMapTools = ({
  drawing,
  measure,
  rab,
  nameFor,
  setRingsLook,
  selectedUid,
  setSelectedUid,
}: {
  drawing: ReturnType<typeof useDrawing>;
  measure: ReturnType<typeof useMeasure>;
  rab: RabTool;
  nameFor: (label: string) => string;
  setRingsLook: (look: RingsLook) => void;
  selectedUid: string | undefined;
  setSelectedUid: (uid: string | undefined) => void;
}) => {
  const [mode, setMode] = useState<Mode>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [grouped, setGrouped] = useState<ReadonlySet<string>>(new Set());

  const stopMode = () => setMode(undefined);
  /** Measure and the R&B line both take map clicks: one ends when anything else starts. */
  const stopMeasuring = () => {
    measure.stop();
    rab.stopPicking();
  };
  const toggleMode = (next: Mode) => setMode((current) => (current === next ? undefined : next));

  /** The item selected on its own becomes the first of the group. */
  const groupBase = () => new Set(grouped.size || !selectedUid ? grouped : [selectedUid]);
  const toggleGrouped = (uid: string) => {
    const next = groupBase();
    if (!next.delete(uid)) next.add(uid);
    setGrouped(next);
    setSelectedUid(undefined);
  };
  const addToGroup = (uids: string[]) => {
    setGrouped(new Set([...groupBase(), ...uids]));
    setSelectedUid(undefined);
  };
  const selectGroup = (uids: string[]) => {
    setGrouped(new Set(uids));
    setSelectedUid(undefined);
  };
  const clearGroup = () => {
    setGrouped(new Set());
    if (mode === "move") stopMode();
  };

  // Whatever is under way says so, and how to stop it.
  const toolbarShown =
    (!!drawing.tool && !drawing.drawn) ||
    !!drawing.editing ||
    measure.active ||
    !!mode ||
    grouped.size > 0;

  const chooseTool = (tool: Tool | undefined) => {
    stopMode();
    stopMeasuring();
    drawing.choose(tool);
    if (tool === "rings" || tool === "bullseye")
      setRingsLook(defaultRingsLook(nameFor(TOOLS[tool].label), tool));
  };

  return {
    mode,
    lassoing: mode === "lasso",
    laser: mode === "laser",
    movingGroup: mode === "move",
    /** The next map click picks a Bloodhound target: an item, or a point for a GOTO waypoint. */
    pickingHoundTarget: mode === "bloodhound",
    /** The next map click drops the Red X. */
    placingRedX: mode === "redx",
    stopMode,
    /** A tool is in the middle of something: map clicks belong to it. */
    busy: !!(drawing.tool || drawing.editing || measure.active || rab.picking || mode === "laser"),
    /** The Draw menu is open. */
    menuOpen,
    setMenuOpen,
    toolbarShown,
    grouped,
    toggleGrouped,
    addToGroup,
    selectGroup,
    clearGroup,
    chooseTool,
    /** Drawing from the symbol or graphic pickers, which choose the tool themselves. */
    beforeDrawing: () => {
      stopMode();
      stopMeasuring();
    },
    toggleMeasure: () => {
      stopMode();
      if (measure.active) return measure.stop();
      rab.stopPicking();
      drawing.choose(undefined);
      measure.start();
    },
    /** An R&B line from `from`, an item's end following it as ATAK's pairing line does. */
    rabFrom: (from: RabEnd) => {
      stopMode();
      measure.stop();
      drawing.choose(undefined);
      rab.start(from);
    },
    toggleRab: () => {
      if (rab.picking) return rab.close();
      stopMode();
      measure.stop();
      drawing.choose(undefined);
      rab.start();
    },
    toggleLasso: () => {
      stopMeasuring();
      drawing.choose(undefined);
      toggleMode("lasso");
    },
    toggleLaser: () => {
      stopMeasuring();
      drawing.choose(undefined);
      toggleMode("laser");
    },
    pickHoundTarget: () => {
      stopMeasuring();
      drawing.choose(undefined);
      setMode("bloodhound");
    },
    placeRedX: () => {
      stopMeasuring();
      drawing.choose(undefined);
      setMode("redx");
    },
    /** Measuring from `from`, the next leg following the pointer. */
    measureFrom: (from: Position) => {
      stopMode();
      rab.stopPicking();
      drawing.choose(undefined);
      measure.start(from);
    },
    startMove: () => {
      chooseTool(undefined);
      setMode("move");
    },
    toggleDrawing: () => setMenuOpen((open) => !open),
    /** Ends the tool in use, as Esc would; a drawn shape awaiting its dialog stays. */
    stopTool: () => {
      stopMeasuring();
      stopMode();
      if (!drawing.drawn) drawing.clear();
    },
  };
};
