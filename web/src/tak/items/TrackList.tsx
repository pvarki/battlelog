import { ActionIcon, Text, UnstyledButton } from "@mantine/core";
import { IconEye, IconEyeOff } from "@tabler/icons-react";
import { formatClockTime } from "../../time.ts";
import { trackSummary } from "../tracks.ts";
import { type DistanceUnit, formatRange } from "../units.ts";
import { OWN_TRACK, type TrackView } from "./use-track-view.ts";

/** The tracks this session has, each with an eye: ATAK's Track History list. */
export const TrackList = ({
  view,
  distanceUnit,
}: {
  view: TrackView;
  distanceUnit: DistanceUnit;
}) => {
  if (!view.listed.length)
    return (
      <Text fz="xs" c="dimmed">
        No other tracks yet: turn on Show track on a moving item, or record your own.
      </Text>
    );
  return (
    <div className="tak-track-list">
      {view.listed.map(({ uid, name }) => {
        const summary = trackSummary(view.pointsOf(uid));
        const shown = view.isShown(uid);
        const fixed = view.showAll && uid !== OWN_TRACK;
        return (
          <div key={uid} className="tak-track-row" data-open={uid === view.openUid || undefined}>
            <UnstyledButton className="tak-track-row-main" onClick={() => view.open(uid)}>
              <span className="tak-track-swatch" style={{ background: view.styleOf(uid).color }} />
              <span>
                <Text fz="sm" fw={600} lh={1.3}>
                  {name}
                </Text>
                <Text fz="xs" c="dimmed">
                  {summary
                    ? `${formatRange(summary.metres, distanceUnit)} · ${formatClockTime(summary.start)}–${formatClockTime(summary.end)}`
                    : "No movement in the span"}
                  {uid === OWN_TRACK && view.recording ? " · recording" : ""}
                </Text>
              </span>
            </UnstyledButton>
            <ActionIcon
              variant="subtle"
              color="gray"
              onClick={() => view.toggleListed(uid)}
              disabled={fixed}
              aria-pressed={shown}
              aria-label={`${shown ? "Hide" : "Show"} ${name}'s track`}
              title={
                fixed
                  ? "All tracks are shown (Layers)"
                  : shown
                    ? "Hide on the map"
                    : "Show on the map"
              }
            >
              {shown ? <IconEye size={16} /> : <IconEyeOff size={16} />}
            </ActionIcon>
          </div>
        );
      })}
    </div>
  );
};
