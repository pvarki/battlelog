import { Alert, Button, Group, Modal, Radio, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconCrosshair } from "@tabler/icons-react";
import type { Map as MapLibreMap, MapMouseEvent } from "maplibre-gl";
import { useEffect, useState } from "react";
import type { TakItem } from "../cot.ts";
import type { Sender } from "../identity.ts";
import { anchorOf } from "../items.ts";
import type { Fix } from "../position/self-sa.ts";
import { sendCot } from "../session.ts";
import {
  type AlertPlace,
  cancelEmergencyEvent,
  EMERGENCY_KINDS,
  emergencyEvent,
  type EmergencyKind,
} from "./emergency.ts";

const notifySent = (sent: boolean, message: string) =>
  notifications.show(
    sent ? { color: "success", message } : { color: "danger", message: "Not connected to TAK" },
  );

/**
 * Raising the user's own emergency at their position, or at a point they pick
 * when the browser has none, and cancelling it. Sent alerts are also applied
 * here, so the user's own alert shows in the emergency banner until cancelled.
 */
export const useRaiseEmergency = (
  map: MapLibreMap | undefined,
  sender: Sender,
  fix: Fix | undefined,
) => {
  const [choosing, setChoosing] = useState(false);
  const [picking, setPicking] = useState<EmergencyKind>();

  const raise = (kind: EmergencyKind, place: AlertPlace) =>
    notifySent(sendCot(emergencyEvent(kind, sender, place)), `${kind.label} sent to TAK`);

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
    hasPosition: !!fix,
    confirm: (kind: EmergencyKind) => {
      setChoosing(false);
      if (fix) raise(kind, { ...fix, picked: fix.manual });
      else setPicking(kind);
    },
    picking,
    stopPicking: () => setPicking(undefined),
    cancelOwn: (alert: TakItem) =>
      notifySent(
        sendCot(cancelEmergencyEvent(sender, fix ?? { position: anchorOf(alert), picked: true })),
        "Emergency cancelled",
      ),
  };
};

export type RaiseEmergency = ReturnType<typeof useRaiseEmergency>;

/** The confirm step: Cancel holds the focus, so a stray Enter or click alerts no one. */
export const RaiseEmergencyDialog = ({ raise }: { raise: RaiseEmergency }) => {
  const [type, setType] = useState<string>(EMERGENCY_KINDS[0].type);
  const kind = EMERGENCY_KINDS.find((k) => k.type === type) ?? EMERGENCY_KINDS[0];
  return (
    <Modal
      opened={raise.choosing}
      onClose={raise.closeChooser}
      title="Raise an emergency?"
      centered
    >
      <Stack gap="sm">
        <Radio.Group value={type} onChange={setType} aria-label="Emergency type">
          <Stack gap="xs">
            {EMERGENCY_KINDS.map((k) => (
              <Radio key={k.type} value={k.type} label={k.label} />
            ))}
          </Stack>
        </Radio.Group>
        <Text fz="sm">
          Everyone on TAK will be alerted at{" "}
          {raise.hasPosition ? "your position" : "a point you pick on the map"}.
        </Text>
        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={raise.closeChooser} data-autofocus>
            Cancel
          </Button>
          <Button size="xs" color="danger" onClick={() => raise.confirm(kind)}>
            {raise.hasPosition ? "Send alert" : "Pick point"}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
};

export const PickEmergencyBanner = ({ raise }: { raise: RaiseEmergency }) =>
  raise.picking ? (
    <Alert color="danger" variant="outline" icon={<IconCrosshair size={18} />}>
      <Group justify="space-between" wrap="nowrap">
        <Text fz="sm">Click the map to place your {raise.picking.label}</Text>
        <Button size="compact-xs" variant="default" onClick={raise.stopPicking}>
          Cancel
        </Button>
      </Group>
    </Alert>
  ) : null;
