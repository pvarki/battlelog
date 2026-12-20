import { useEffect, useState } from "react";
import { useStoredSetting } from "../../stored-setting.ts";
import { useNow } from "../../use-now.ts";
import type { Position, TakItem } from "../cot.ts";
import { labelOf } from "../items.ts";
import { loadTrack } from "../session.ts";
import {
  DEFAULT_TRACK_STYLE,
  joinTracks,
  recordFix,
  SELF_TRACK_COLOR,
  trackColor,
  trackFeatures,
  type TrackPoint,
  type TrackStyle,
  type Trail,
  trailSince,
  type TrailSpan,
} from "../tracks.ts";
import { HISTORY_MS, loadHistoryTrack } from "./ExportTrack.tsx";

/** The user's own recorded track, in the track list and details. */
export const OWN_TRACK = "self";
const OWN_TRAIL_MS = 15 * 60_000;

type History = { uid: string; span: TrailSpan; points?: TrackPoint[]; error?: string };

type Options = {
  /** The picture shown: live, or the replayed moment. */
  items: TakItem[];
  /** The tracks drawn: live, or as they stood at the replayed moment. */
  tracks: ReadonlyMap<string, TrackPoint[]>;
  /** Live tracks, for the list and details, which stay whole through replay. */
  liveTracks: ReadonlyMap<string, TrackPoint[]>;
  hidden: ReadonlySet<string>;
  /** Every moving item's track is drawn (Layers' Tracks switch). */
  showAll: boolean;
  /** The device's own position, while it has one. */
  ownFix: Position | undefined;
  replaying: boolean;
};

/**
 * Tracks as ATAK keeps them: which are drawn and how (colour, line, how much,
 * times), the one whose details are open with TAK's history of it, and the
 * user's own track recorded in this browser until cleared.
 */
export const useTrackView = ({
  items,
  tracks,
  liveTracks,
  hidden,
  showAll,
  ownFix,
  replaying,
}: Options) => {
  const now = useNow(60_000);
  const [trackedUids, setTrackedUids] = useState<ReadonlySet<string>>(new Set());
  const [styles, setStyles] = useStoredSetting<Record<string, TrackStyle>>({
    key: "battleops.tak.trackStyles",
    defaultValue: {},
  });
  const [span, setSpan] = useStoredSetting<TrailSpan>({
    key: "battleops.tak.trailSpan",
    defaultValue: "all",
  });
  const [timeLabels, setTimeLabels] = useStoredSetting({
    key: "battleops.tak.trackTimes",
    defaultValue: false,
  });
  const [recording, setRecording] = useStoredSetting({
    key: "battleops.tak.recordOwnTrack",
    defaultValue: false,
  });
  // ponytail: the whole track is rewritten per fix that moves; IndexedDB if it gets slow.
  const [own, setOwn] = useStoredSetting<TrackPoint[]>({
    key: "battleops.tak.ownTrack",
    defaultValue: [],
  });
  const [showOwn, setShowOwn] = useStoredSetting({
    key: "battleops.tak.showOwnTrack",
    defaultValue: false,
  });
  const [openUid, setOpenUid] = useState<string>();
  const [history, setHistory] = useState<History>();

  useEffect(() => {
    if (recording && ownFix)
      setOwn((track) => recordFix(track, { position: ownFix, time: Date.now() }));
  }, [recording, ownFix, setOwn]);

  useEffect(() => {
    if (!openUid || openUid === OWN_TRACK) return;
    let current = true;
    const back = span === "all" ? HISTORY_MS : Date.now() - trailSince(span, Date.now());
    setHistory({ uid: openUid, span });
    loadHistoryTrack(openUid, back).then(
      (points) => current && setHistory({ uid: openUid, span, points }),
      (err: Error) => current && setHistory({ uid: openUid, span, error: err.message }),
    );
    return () => {
      current = false;
    };
  }, [openUid, span]);

  const since = trailSince(span, now);
  const itemOf = (uid: string) => items.find((i) => i.uid === uid);
  const colorOf = (uid: string) => {
    const item = itemOf(uid);
    return (
      styles[uid]?.color ??
      (uid === OWN_TRACK ? SELF_TRACK_COLOR : item ? trackColor(item) : "#ffffff")
    );
  };
  const styleOf = (uid: string): Required<TrackStyle> => ({
    line: styles[uid]?.line ?? DEFAULT_TRACK_STYLE.line,
    color: colorOf(uid),
  });
  const loaded = history?.uid === openUid ? history?.points : undefined;
  /** Where `uid` has been: what this browser holds, with TAK's history once loaded. */
  const pointsOf = (uid: string): TrackPoint[] => {
    if (uid === OWN_TRACK) return own;
    const held = liveTracks.get(uid) ?? [];
    return uid === openUid && loaded ? joinTracks(held, loaded) : held;
  };
  // Replay draws trails only up to the moment shown.
  const shownTracks =
    openUid && loaded && !replaying ? new Map(tracks).set(openUid, pointsOf(openUid)) : tracks;
  const ownShown = showOwn || openUid === OWN_TRACK;
  const ownTrail: Trail | undefined = ownShown
    ? {
        uid: OWN_TRACK,
        points: own,
        end: ownFix,
        ...styleOf(OWN_TRACK),
        timeLabels,
        // The quick look is the last minutes; open, it's as long as the other tracks.
        since: openUid === OWN_TRACK ? undefined : now - OWN_TRAIL_MS,
      }
    : undefined;
  const drawn = (uid: string) => showAll || trackedUids.has(uid);

  const features = trackFeatures(
    items.filter((i) => drawn(i.uid)),
    shownTracks,
    hidden,
    {
      lookOf: (item) => ({ ...styleOf(item.uid), timeLabels }),
      since,
      extra: ownTrail ? [ownTrail] : [],
    },
  );

  const toggleTrack = (uid: string) => {
    if (uid === OWN_TRACK) return setShowOwn(!showOwn);
    const next = new Set(trackedUids);
    if (next.delete(uid)) return setTrackedUids(next);
    setTrackedUids(next.add(uid));
    void loadTrack(uid);
  };

  /** Tracks this session has: the ones drawn, and the user's own. */
  const listed = items
    .filter(
      (i) =>
        i.geometry.type === "Point" && (liveTracks.get(i.uid)?.length ?? 0) > 1 && drawn(i.uid),
    )
    .map((i) => ({ uid: i.uid, name: labelOf(i) }));
  if (own.length > 1) listed.push({ uid: OWN_TRACK, name: "Me" });

  return {
    features,
    trackedUids,
    tracking: (uid: string) => drawn(uid),
    /** Undefined when all are drawn anyway. */
    toggleTrack: showAll ? undefined : toggleTrack,
    toggleListed: toggleTrack,
    isShown: (uid: string) => (uid === OWN_TRACK ? ownShown : drawn(uid)),
    showAll,
    openUid,
    /** Opens a track's details, turning its trail on like ATAK's Breadcrumbs. */
    open: (uid: string) => {
      setOpenUid(uid);
      if (uid === OWN_TRACK || trackedUids.has(uid)) return;
      setTrackedUids(new Set(trackedUids).add(uid));
      void loadTrack(uid);
    },
    close: () => setOpenUid(undefined),
    nameOf: (uid: string) => {
      if (uid === OWN_TRACK) return "Me";
      const item = itemOf(uid);
      return item ? labelOf(item) : uid;
    },
    /** The track's points within the span shown. */
    pointsOf: (uid: string) => pointsOf(uid).filter((p) => p.time >= since),
    loading:
      !!openUid &&
      openUid !== OWN_TRACK &&
      history?.uid === openUid &&
      !history.points &&
      !history.error,
    error: history?.uid === openUid ? history?.error : undefined,
    styleOf,
    setStyle: (uid: string, style: Partial<TrackStyle>) =>
      setStyles({ ...styles, [uid]: { line: styleOf(uid).line, ...styles[uid], ...style } }),
    span,
    setSpan,
    timeLabels,
    setTimeLabels,
    recording,
    setRecording,
    showOwn,
    setShowOwn,
    clearOwn: () => setOwn([]),
    listed,
  };
};

export type TrackView = ReturnType<typeof useTrackView>;
