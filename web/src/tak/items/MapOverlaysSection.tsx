import { ActionIcon, UnstyledButton } from "@mantine/core";
import {
  IconCalendarEvent,
  IconChevronDown,
  IconChevronRight,
  IconEye,
  IconEyeOff,
  IconGrid4x4,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import type { EventLayer } from "../event-layers/layers.ts";
import { type Eye, eyeOfAll } from "../overlays.ts";
import type { MapSettings } from "../settings.ts";
import { LabelledSwitch as Toggle } from "./FilterControls.tsx";

export const EyeIcon = ({ eye }: { eye: Eye }) =>
  eye === "off" ? <IconEyeOff size={16} /> : <IconEye size={16} />;

const Section = ({
  label,
  detail,
  icon,
  eye,
  onEye,
  open,
  onOpen,
  children,
}: {
  label: string;
  detail: string;
  icon: ReactNode;
  eye: Eye;
  /** As in ATAK, a partly shown section counts as on: a tap turns all of it off. */
  onEye: (on: boolean) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  children: ReactNode;
}) => (
  <div className="tak-om-section">
    <div className="tak-group-header">
      <UnstyledButton
        className="tak-group-toggle"
        aria-expanded={open}
        onClick={() => onOpen(!open)}
      >
        {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        {icon}
        <span className="tak-om-section-label">
          {label}
          <span className="tak-om-section-detail">{detail}</span>
        </span>
      </UnstyledButton>
      <ActionIcon
        variant="subtle"
        color="gray"
        size="sm"
        className="tak-om-eye"
        data-eye={eye}
        aria-label={`Show ${label}`}
        aria-pressed={eye === "partial" ? "mixed" : eye === "on"}
        onClick={() => onEye(eye === "off")}
      >
        <EyeIcon eye={eye} />
      </ActionIcon>
    </div>
    {open && <div className="tak-om-switches">{children}</div>}
  </div>
);

/** What the map draws besides items, switched in the same tree as in ATAK's Overlay Manager. */
export const MapOverlaysSection = ({
  settings,
  eventLayers,
  open,
  onOpen,
  eventsOpen,
  onEventsOpen,
}: {
  settings: MapSettings;
  eventLayers: EventLayer[];
  open: boolean;
  onOpen: (open: boolean) => void;
  eventsOpen: boolean;
  onEventsOpen: (open: boolean) => void;
}) => {
  const { mgrsGrid, setMgrsGrid, showAllTracks, setShowAllTracks } = settings;
  const { shownEventLayers, setShownEventLayers, toggleEventLayer } = settings;
  return (
    <>
      {eventLayers.length > 0 && (
        <Section
          label="BattleOps events"
          detail="Event layers with a location"
          icon={<IconCalendarEvent size={16} />}
          eye={eyeOfAll(eventLayers.map((l) => shownEventLayers.has(l.eventId)))}
          onEye={(on) => setShownEventLayers(on ? eventLayers.map((l) => l.eventId) : [])}
          open={eventsOpen}
          onOpen={onEventsOpen}
        >
          {eventLayers.map((layer) => (
            <Toggle
              key={layer.eventId}
              label={layer.definition.name || "(unnamed)"}
              checked={shownEventLayers.has(layer.eventId)}
              onChange={() => toggleEventLayer(layer.eventId)}
            />
          ))}
        </Section>
      )}
      <Section
        label="Map overlays"
        detail="MGRS grid, tracks"
        icon={<IconGrid4x4 size={16} />}
        eye={eyeOfAll([mgrsGrid, showAllTracks])}
        onEye={(on) => {
          setMgrsGrid(on);
          setShowAllTracks(on);
        }}
        open={open}
        onOpen={onOpen}
      >
        <Toggle
          label="MGRS grid lines"
          detail="Labels follow the zoom"
          checked={mgrsGrid}
          onChange={setMgrsGrid}
        />
        <Toggle
          label="Tracks"
          detail="Where moving users and units went in the last 2 hours"
          checked={showAllTracks}
          onChange={setShowAllTracks}
        />
      </Section>
    </>
  );
};
