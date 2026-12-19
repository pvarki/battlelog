import { Alert, Button, CloseButton, Group, Kbd, Popover, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCheck, IconCrosshair, IconCurrentLocation, IconUrgent } from "@tabler/icons-react";
import type { Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";
import { type CSSProperties, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { useStoredSetting } from "../../stored-setting.ts";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { type CoordFormat, formatCoord } from "../coords.ts";
import type { TakItem } from "../cot.ts";
import type { Sender } from "../identity.ts";
import { anchorOf } from "../items.ts";
import type { Fix } from "../position/self-sa.ts";
import { fixOf } from "../position/useOwnPosition.ts";
import { sendCot } from "../session.ts";
import {
  type AlertPlace,
  cancelEmergencyEvent,
  EMERGENCY_KINDS,
  emergencyEvent,
  type EmergencyKind,
  formatElapsed,
  kindOf,
  titleOf,
} from "./emergency.ts";

const HOLD_MS = 1500;

const notifySent = (sent: boolean, message: string) =>
  notifications.show(
    sent ? { color: "success", message } : { color: "danger", message: "Not connected to TAK" },
  );

type KnownFix = { fix: Fix; at: number };

/**
 * The device's last position, kept after sharing stops, as ATAK sends its alert from the
 * self marker's last point whether or not it reports itself. With none known, the browser
 * is asked once for any position it has cached.
 */
const useLastKnownFix = (fix: Fix | undefined, wanted: boolean) => {
  const [last, setLast] = useState<KnownFix>();
  const [locating, setLocating] = useState(false);
  useEffect(() => {
    if (fix) setLast({ fix, at: Date.now() });
  }, [fix]);
  const known = !!last;
  useEffect(() => {
    if (!wanted || known) return;
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLast({ fix: fixOf(p), at: p.timestamp });
        setLocating(false);
      },
      () => setLocating(false),
      { enableHighAccuracy: true, maximumAge: Infinity, timeout: 10_000 },
    );
  }, [wanted, known]);
  return { last, locating };
};

/**
 * Raising the user's own emergency at their last known position, or at a point they pick
 * when the browser has none, and cancelling it.
 */
export const useRaiseEmergency = (
  map: MapLibreMap | undefined,
  sender: Sender,
  fix: Fix | undefined,
) => {
  const [choosing, setChoosing] = useState(false);
  const [picking, setPicking] = useState<EmergencyKind>();
  const { last, locating } = useLastKnownFix(fix, choosing);
  const [kindType, setKindType] = useStoredSetting<string>({
    key: "battlelog.tak.emergencyKind",
    defaultValue: EMERGENCY_KINDS[0].type,
  });

  const raise = (kind: EmergencyKind, place: AlertPlace) =>
    notifySent(sendCot(emergencyEvent(kind, sender, place)), `${kind.title} sent to TAK`);

  useEffect(() => {
    if (!map || !picking) return;
    const onClick = (e: MapMouseEvent) => {
      setPicking(undefined);
      raise(picking, { position: [e.lngLat.lng, e.lngLat.lat], picked: true });
    };
    const onMove = () => {
      // After MapCanvas's hover handler, which resets the cursor.
      map.getCanvas().style.cursor = "crosshair";
    };
    map.once("click", onClick);
    map.on("mousemove", onMove);
    return () => {
      map.off("click", onClick);
      map.off("mousemove", onMove);
      map.getCanvas().style.cursor = "";
    };
  });

  return {
    choosing,
    choose: () => setChoosing(true),
    closeChooser: () => setChoosing(false),
    kind: kindOf(kindType),
    setKind: (kind: EmergencyKind) => setKindType(kind.type),
    last,
    locating,
    send: () => {
      const kind = kindOf(kindType);
      setChoosing(false);
      if (last) raise(kind, { ...last.fix, picked: last.fix.manual });
      else setPicking(kind);
    },
    picking,
    stopPicking: () => setPicking(undefined),
    cancelOwn: (alert: TakItem) =>
      notifySent(
        sendCot(
          cancelEmergencyEvent(sender, last?.fix ?? { position: anchorOf(alert), picked: true }),
        ),
        "Emergency cancelled",
      ),
  };
};

export type RaiseEmergency = ReturnType<typeof useRaiseEmergency>;

/**
 * Fires only after being held down for 1.5 s, by pointer or by Space/Enter; letting go,
 * leaving it or Esc aborts. A slip can't send, so no confirm step is needed.
 */
const HoldButton = ({
  label,
  onHeld,
  className,
}: {
  label: string;
  onHeld: () => void;
  className?: string;
}) => {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const stop = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  const start = () => {
    if (holding) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      setHolding(false);
      onHeld();
    }, HOLD_MS);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  const isHoldKey = (e: KeyboardEvent) => e.key === " " || e.key === "Enter";
  return (
    <button
      type="button"
      className={`tak-hold ${className ?? ""}`}
      data-holding={holding || undefined}
      style={{ "--tak-hold-ms": `${HOLD_MS}ms` } as CSSProperties}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        start();
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onLostPointerCapture={stop}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if (e.key === "Escape" && holding) {
          e.stopPropagation();
          stop();
        } else if (isHoldKey(e)) {
          e.preventDefault();
          if (!e.repeat) start();
        }
      }}
      onKeyUp={(e) => isHoldKey(e) && stop()}
      onBlur={stop}
    >
      <IconUrgent size={22} />
      <span>{label}</span>
    </button>
  );
};

const PositionLine = ({
  raise,
  coordFormat,
}: {
  raise: RaiseEmergency;
  coordFormat: CoordFormat;
}) => {
  const now = useNow(1000);
  const { last, locating } = raise;
  return (
    <Group gap={6} wrap="nowrap" className="tak-sos-position">
      <IconCurrentLocation size={14} />
      <Text fz="xs" className="tak-mono">
        {last
          ? `At ${last.fix.manual ? "your set position" : "your position"} ${formatCoord(last.fix.position, coordFormat)} · ±${Math.round(last.fix.accuracy)} m · ${formatAge(now - last.at)} ago`
          : locating
            ? "Finding your position…"
            : "No position: you'll pick the point on the map"}
      </Text>
    </Group>
  );
};

/**
 * The SOS corner: the button opens the raise panel right above it, type buttons then hold
 * to send. While the user's own alert is up it takes the button's place, with hold to cancel.
 */
export const EmergencyCorner = ({
  raise,
  own,
  reason,
  coordFormat,
}: {
  raise: RaiseEmergency;
  /** The user's own alert, while it is up. */
  own: TakItem | undefined;
  /** Why the user can't raise one, if so. */
  reason: string | undefined;
  coordFormat: CoordFormat;
}) => {
  const now = useNow(1000);
  if (own)
    return (
      <div className="tak-sos-own" role="status">
        <IconUrgent size={22} />
        <div className="tak-sos-own-text">
          <Text fw={700}>Your alert is active</Text>
          <Text fz="xs" className="tak-mono">
            {`${titleOf(own.emergency?.kind ?? "")} · ${formatElapsed(now - own.time)}`}
          </Text>
        </div>
        <HoldButton
          label="Hold to cancel"
          className="tak-hold-cancel"
          onHeld={() => raise.cancelOwn(own)}
        />
      </div>
    );
  return (
    <Popover
      opened={raise.choosing}
      onChange={(opened) => !opened && raise.closeChooser()}
      position="top-end"
      offset={8}
      width={340}
      trapFocus
      returnFocus
      zIndex={1000}
      classNames={{ dropdown: "tak-sos-panel" }}
    >
      <Popover.Target>
        <Button
          className="tak-sos"
          color="danger"
          leftSection={<IconUrgent size={18} />}
          title={reason ?? "Raise emergency"}
          aria-label="Raise emergency"
          aria-expanded={raise.choosing}
          disabled={!!reason}
          onClick={() => (raise.choosing ? raise.closeChooser() : raise.choose())}
        >
          SOS
        </Button>
      </Popover.Target>
      <Popover.Dropdown>
        <Stack gap="xs">
          <Group justify="space-between" wrap="nowrap">
            <Text fw={700} fz="lg">
              Emergency
            </Text>
            <CloseButton size="sm" aria-label="Close" onClick={raise.closeChooser} />
          </Group>
          <Stack gap={8} role="radiogroup" aria-label="Emergency type">
            {EMERGENCY_KINDS.map((k) => {
              const chosen = k.type === raise.kind.type;
              return (
                <button
                  key={k.type}
                  type="button"
                  role="radio"
                  aria-checked={chosen}
                  className="tak-sos-kind"
                  onClick={() => raise.setKind(k)}
                >
                  <span>
                    <span className="tak-sos-kind-title">{k.title}</span>
                    <span className="tak-sos-kind-hint">{k.hint}</span>
                  </span>
                  {chosen && <IconCheck size={18} />}
                </button>
              );
            })}
          </Stack>
          <PositionLine raise={raise} coordFormat={coordFormat} />
          <HoldButton
            label={raise.last ? "Hold to send" : "Hold, then pick point"}
            onHeld={raise.send}
          />
          <Group justify="space-between" wrap="nowrap" gap="xs">
            <Text fz="xs" c="dimmed">
              Everyone on TAK is alerted. Release to abort.
            </Text>
            <Kbd size="xs">Esc</Kbd>
          </Group>
        </Stack>
      </Popover.Dropdown>
    </Popover>
  );
};

export const PickEmergencyBanner = ({ raise }: { raise: RaiseEmergency }) =>
  raise.picking ? (
    <Alert color="danger" variant="outline" icon={<IconCrosshair size={18} />}>
      <Group justify="space-between" wrap="nowrap">
        <Text fz="sm">Click the map where you are to send {raise.picking.title}</Text>
        <Button size="compact-xs" variant="default" onClick={raise.stopPicking}>
          Cancel
        </Button>
      </Group>
    </Alert>
  ) : null;
