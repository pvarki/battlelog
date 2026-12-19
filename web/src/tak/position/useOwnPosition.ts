import { notifications } from "@mantine/notifications";
import { type Map as MapLibreMap, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import type { Position } from "../cot.ts";
import { sendCot, withdrawPosition } from "../session.ts";
import {
  type Fix,
  IDLE_INTERVAL_MS,
  isSendDue,
  manualFix,
  newSelfSaEvent,
  type SelfIdentity,
} from "./self-sa.ts";

const FOCUS_ZOOM = 14;

type BatteryNavigator = Navigator & { getBattery?: () => Promise<{ level: number }> };

export const fixOf = (p: GeolocationPosition): Fix => ({
  position: [p.coords.longitude, p.coords.latitude],
  hae: p.coords.altitude ?? undefined,
  accuracy: p.coords.accuracy,
  altitudeAccuracy: p.coords.altitudeAccuracy ?? undefined,
  speed: p.coords.speed ?? undefined,
  // Browsers report NaN for a device standing still.
  course: Number.isFinite(p.coords.heading) ? (p.coords.heading as number) : undefined,
  time: p.timestamp,
});

const batteryPercent = async () => {
  const battery = await (navigator as BatteryNavigator).getBattery?.().catch(() => undefined);
  return battery && Math.round(battery.level * 100);
};

/** ATAK's self marker: a navigation arrow pointing where the user is heading. */
const selfMarkerElement = () => {
  const el = document.createElement("div");
  el.className = "tak-self-marker";
  el.innerHTML =
    '<svg viewBox="0 0 24 24" width="28" height="28"><path d="M12 2 20 21 12 16.5 4 21Z"/></svg>';
  return el;
};

/**
 * Where this browser is. Watched while the user shares it (then sent to TAK
 * as their position report) or asks to see it ("Locate me", kept local).
 * Nothing is sent while the page is hidden: the report then goes stale on
 * TAK, as a silent ATAK's does.
 */
export const useOwnPosition = (
  map: MapLibreMap | undefined,
  self: SelfIdentity | undefined,
  {
    hidden = false,
    watch = false,
    onMarkerClick,
  }: {
    /** ATAK's "Hide my position": still on TAK as a contact, but with no position. */
    hidden?: boolean;
    /** Watch the device's position though it isn't shared, e.g. while the card shows it. */
    watch?: boolean;
    onMarkerClick?: () => void;
  } = {},
) => {
  const [locating, setLocating] = useState(false);
  const [gpsFix, setFix] = useState<Fix>();
  // Kept for this page only, as ATAK keeps it until restart: a stale spot must not outlive the visit.
  const [manual, setManual] = useState<Fix>();
  // A fallback, as ATAK's manual provider has the lowest priority: real GPS wins.
  const fix = gpsFix ?? manual;
  const [error, setError] = useState<string>();
  const [lastFixAt, setLastFixAt] = useState<number>();
  const [lastKnown, setLastKnown] = useState<Fix>();
  const [attempt, setAttempt] = useState(0);
  const flyPending = useRef(false);
  const lastSent = useRef<{ position: Position; time: number }>(undefined);
  const watching = !!self || locating || watch;

  useEffect(() => {
    if (!watching) return;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const next = fixOf(p);
        setFix(next);
        setLastKnown(next);
        setLastFixAt(p.timestamp);
        setError(undefined);
      },
      (e) => {
        // Lost position: stop reporting the last one as current; TAK lets it go stale.
        setFix(undefined);
        if (e.code === e.PERMISSION_DENIED) setLastKnown(undefined);
        setError(
          e.code === e.PERMISSION_DENIED
            ? "Location is blocked for this site: allow it in the browser's site settings, then try again."
            : "This device can't find its position right now. Try again in a moment.",
        );
      },
      { enableHighAccuracy: true },
    );
    return () => {
      navigator.geolocation.clearWatch(id);
      setFix(undefined);
      setLastKnown(undefined);
    };
  }, [watching, attempt]);

  // Keep the last known point on the local map after signal loss. Only a current fix is shared.
  const markerFix = fix ?? (watching && error ? lastKnown : undefined);
  const markerTitle = fix?.manual ? "Manual position" : !fix ? "Last known position" : "";
  useEffect(() => {
    if (!map || !markerFix) return;
    const element = selfMarkerElement();
    element.title = markerTitle;
    const marker = new Marker({ element, rotationAlignment: "map" })
      .setLngLat(markerFix.position)
      .setRotation(markerFix.course ?? 0)
      .addTo(map);
    const click = (e: MouseEvent) => {
      // The map under the marker would take the click as a pick too.
      e.stopPropagation();
      onMarkerClick?.();
    };
    if (onMarkerClick) {
      element.addEventListener("click", click);
      element.style.cursor = "pointer";
    }
    if (flyPending.current) {
      flyPending.current = false;
      map.flyTo({ center: markerFix.position, zoom: Math.max(map.getZoom(), FOCUS_ZOOM) });
    }
    return () => {
      marker.remove();
    };
  }, [map, markerFix, markerTitle, onMarkerClick]);

  useEffect(() => {
    if (!self || !hidden) return;
    withdrawPosition();
    // Shown again: the next fix goes out at once, not at the next heartbeat.
    lastSent.current = undefined;
  }, [self, hidden]);

  useEffect(() => {
    if (!self || !fix || hidden) return;
    // Sharing switched off (or a newer fix) while the battery was read: send nothing.
    let current = true;
    const send = async (force: boolean) => {
      const now = Date.now();
      if (document.hidden || (!force && !isSendDue(lastSent.current, fix.position, now))) return;
      const battery = await batteryPercent();
      if (!current || document.hidden) return;
      const event = newSelfSaEvent(fix, self, { os: navigator.platform, battery });
      if (sendCot(event)) lastSent.current = { position: fix.position, time: now };
    };
    void send(false);
    const heartbeat = setInterval(() => void send(true), IDLE_INTERVAL_MS);
    return () => {
      current = false;
      clearInterval(heartbeat);
    };
  }, [self, fix, hidden]);

  // Locate me shows why it found nothing, instead of staying pressed with no position.
  useEffect(() => {
    if (!locating || !error) return;
    notifications.show({
      id: "locate-error",
      color: "warning",
      title: "Can't locate you",
      message: error,
    });
    if (!lastKnown) setLocating(false);
  }, [locating, error, lastKnown]);

  const flyToFix = (at: Position) =>
    map?.flyTo({ center: at, zoom: Math.max(map.getZoom(), FOCUS_ZOOM) });

  const toggleLocate = () => {
    // A fresh attempt: the last one's error would otherwise cancel it straight away.
    if (!locating) setError(undefined);
    if (!locating && fix) flyToFix(fix.position);
    else flyPending.current = !locating;
    setLocating(!locating);
  };

  const placeManually = (at: Position | undefined) => {
    // Cleared while it was what TAK saw: take it back now, not when it goes stale.
    if (!at && !gpsFix && self) withdrawPosition();
    setManual(at && manualFix(at));
  };

  /** Back to the device's GPS: the manual spot goes and a failed watch starts over. */
  const retryGps = () => {
    placeManually(undefined);
    setError(undefined);
    setAttempt((n) => n + 1);
  };

  return {
    fix,
    gpsFix,
    manualFix: manual,
    manual: manual?.position,
    lastFixAt,
    placeManually,
    retryGps,
    error,
    locating,
    toggleLocate,
  };
};
