import type { Map as MapLibreMap } from "maplibre-gl";
import { useState } from "react";
import { deleteEvent } from "../commands.ts";
import { type CorridorContext, CorridorForm } from "../corridors/CorridorForm.tsx";
import { type CorridorFields, corridorStyle } from "../corridors/events.ts";
import { type CotEvent, type Position, type TakItem, toChange } from "../cot.ts";
import type { takSender } from "../identity.ts";
import { anchorOf, labelOf } from "../items.ts";
import { stickyOn } from "../items/hashtags.ts";
import { useStickyTags, withStickyTags } from "../items/tagging.ts";
import { useNorthRef } from "../settings.ts";
import { useLastStyle } from "./last-style.ts";
import { markerLook } from "./mark-palette.ts";
import {
  newBullseyeEvent,
  newMarkerEvent,
  newRangeRingsEvent,
  newRouteEvent,
  newShapeEvent,
  type ShapeStyle,
} from "./new-items.ts";
import { NewItemDialog } from "./NewItemDialog.tsx";
import {
  defaultRingsLook,
  lookOf,
  ringsInput,
  type RingsKind,
  type RingsLook,
  typeOfKind,
} from "./rings-look.ts";
import { RingsCard } from "./RingsCard.tsx";
import { newTacticalGraphicEvent, type TacticalLook } from "./tactical-graphics.ts";
import { TacticalGraphicDialog } from "./TacticalGraphicDialog.tsx";
import type { Drawn, useDrawing } from "./useDrawing.ts";

const KIND_NAME: Record<Drawn["kind"], string> = {
  marker: "Marker",
  line: "Line",
  polygon: "Area",
  rectangle: "Rectangle",
  circle: "Circle",
  route: "Route",
};

/** What's being drawn as it will look once saved, and the dialog that saves it. */
export const useDrawingWorkflow = ({
  map,
  drawing,
  sender,
  nameFor,
  submit: submitAny,
  submitLabel,
  corridors,
}: {
  map: MapLibreMap | undefined;
  drawing: ReturnType<typeof useDrawing>;
  sender: ReturnType<typeof takSender>;
  nameFor: (label: string) => string;
  submit: (event: CotEvent) => void;
  submitLabel: string;
  corridors: CorridorContext;
}) => {
  const [sticky] = useStickyTags();
  /** Only what is created here takes the sticky tags, as ATAK adds them to user-placed items. */
  const submit = (event: CotEvent) => submitAny(withStickyTags(event, stickyOn(sticky)));
  const [tacticalLook, setTacticalLook] = useState<TacticalLook>();
  const pointsOf = (shape: Drawn | undefined) => (shape && "points" in shape ? shape.points : []);
  const tacticalPoints = pointsOf(drawing.drawn);
  const tacticalEvent = (points: Position[], uid?: string) =>
    drawing.graphic && tacticalLook
      ? newTacticalGraphicEvent(drawing.graphic, points, tacticalLook, sender, Date.now(), uid)
      : undefined;
  const [chosenStyle, setChosenStyle] = useState<ShapeStyle>();
  const [lastStyle] = useLastStyle();
  const [northRef] = useNorthRef();
  /** Rings or a bullseye started from an item, and the ones already on it being changed. */
  const [onItem, setOnItem] = useState<{ kind: RingsKind; item: TakItem; existing?: TakItem }>();
  const [corridorLook, setCorridorLook] = useState<Pick<CorridorFields, "name" | "type">>();
  const ringsKind =
    onItem?.kind ??
    (drawing.tool === "rings" || drawing.tool === "bullseye" ? drawing.tool : undefined);
  const ringsCentre = onItem
    ? anchorOf(onItem.item)
    : drawing.drawn?.kind === "marker"
      ? drawing.drawn.position
      : undefined;
  const [ringsLook, setRingsLook] = useState<RingsLook>();
  const ringsEvent = (uid = onItem?.existing?.uid) => {
    if (!ringsKind || !ringsLook || !ringsCentre) return undefined;
    const anchor = onItem && { uid: onItem.item.uid, type: onItem.item.type };
    const input = ringsInput(ringsKind, ringsLook, ringsCentre, northRef, anchor);
    return input.kind === "rings"
      ? newRangeRingsEvent(input, sender, Date.now(), uid)
      : newBullseyeEvent(input, sender, Date.now(), uid);
  };
  const closeRings = () => {
    setOnItem(undefined);
    drawing.clear();
  };
  /** Opens the card on `item`: on the rings (or bullseye) already following it, if any. */
  const startRingsOn = (kind: RingsKind, item: TakItem, items: TakItem[]) => {
    drawing.clear();
    const existing = items.find((i) => i.anchorUid === item.uid && i.type === typeOfKind(kind));
    setOnItem({ kind, item, existing });
    setRingsLook(
      existing
        ? lookOf(existing)
        : defaultRingsLook(nameFor(kind === "rings" ? "Range rings" : "Bullseye"), kind),
    );
  };
  /** The shape being drawn as it will look once saved. */
  const previewOf = (sketch: Drawn | undefined, cursor: Position | undefined): TakItem[] => {
    const shape = drawing.drawn ?? sketch;
    // A mark chosen before placing rides under the pointer until the click.
    const placing = drawing.tool === "marker" && !drawing.drawn ? drawing.mark : undefined;
    const event = placing
      ? cursor &&
        newMarkerEvent(
          { position: cursor, name: "", remarks: "", ...markerLook(placing) },
          sender,
          Date.now(),
          "preview",
        )
      : ringsKind
        ? ringsEvent("preview")
        : drawing.graphic
          ? pointsOf(shape).length > 1
            ? tacticalEvent(pointsOf(shape), "preview")
            : undefined
          : shape && shape.kind !== "marker" && shape.kind !== "route"
            ? newShapeEvent(
                shape,
                drawing.tool === "corridor"
                  ? corridorStyle({
                      // Without a name the map would show the preview's uid.
                      name: (drawing.drawn && corridorLook?.name) || "Corridor",
                      type: (drawing.drawn && corridorLook?.type) || "air",
                    })
                  : (drawing.drawn && chosenStyle) || {
                      ...lastStyle,
                      name: nameFor(KIND_NAME[shape.kind]),
                      remarks: "",
                      labelsOn: false,
                    },
                sender,
                Date.now(),
                "preview",
              )
            : undefined;
    const change = event && toChange(event);
    if (change?.kind !== "upsert") return [];
    return [placing ? { ...change.item, hideLabel: true } : change.item];
  };
  const newItemDialog = drawing.drawn && (
    <NewItemDialog
      drawn={drawing.drawn}
      defaultName={nameFor(KIND_NAME[drawing.drawn.kind])}
      onCancel={drawing.clear}
      onStyle={setChosenStyle}
      saveLabel={submitLabel}
      initialMark={drawing.mark}
      map={drawing.map}
      onSaveShape={(style) => {
        if (drawing.drawn && drawing.drawn.kind !== "marker" && drawing.drawn.kind !== "route")
          submit(newShapeEvent(drawing.drawn, style, sender));
        drawing.clear();
      }}
      onSaveMarker={(marker) => {
        if (drawing.drawn?.kind === "marker")
          submit(newMarkerEvent({ ...marker, position: drawing.drawn.position }, sender));
        drawing.clear();
      }}
      onSaveRoute={(route) => {
        if (drawing.drawn?.kind === "route")
          submit(newRouteEvent({ ...route, points: drawing.drawn.points }, sender));
        drawing.clear();
      }}
    />
  );
  const tacticalDialog = drawing.drawn && drawing.graphic && tacticalLook && (
    <TacticalGraphicDialog
      graphic={drawing.graphic}
      pointCount={tacticalPoints.length}
      value={tacticalLook}
      onChange={setTacticalLook}
      onCancel={drawing.clear}
      saveLabel={submitLabel}
      onSave={() => {
        const event = tacticalEvent(tacticalPoints);
        if (event) submit(event);
        drawing.clear();
      }}
    />
  );
  const existing = onItem?.existing;
  const ringsDialog = map && ringsKind && ringsLook && ringsCentre && (
    <RingsCard
      kind={ringsKind}
      map={map}
      at={ringsCentre}
      around={onItem && labelOf(onItem.item)}
      value={ringsLook}
      onChange={setRingsLook}
      onCancel={closeRings}
      saveLabel={submitLabel}
      onSave={() => {
        const event = ringsEvent();
        if (event) (existing ? submitAny : submit)(event);
        closeRings();
      }}
      onRemove={
        existing &&
        (() => {
          submitAny(deleteEvent(existing));
          closeRings();
        })
      }
    />
  );
  const corridorForm = drawing.tool === "corridor" && drawing.drawn && (
    <CorridorForm
      {...corridors}
      subject={{ points: pointsOf(drawing.drawn) }}
      onLook={setCorridorLook}
      onClose={drawing.clear}
    />
  );
  const dialog = drawing.graphic
    ? tacticalDialog
    : drawing.tool === "corridor"
      ? corridorForm
      : ringsDialog || newItemDialog;
  return {
    previewOf,
    dialog,
    setTacticalLook,
    setRingsLook,
    startRingsOn,
    /** The rings being changed, which the preview stands in for. */
    ringsEditedUid: existing?.uid,
  };
};
