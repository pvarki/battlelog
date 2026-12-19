import { Button, Kbd, Menu, UnstyledButton } from "@mantine/core";
import {
  IconBroadcast,
  IconCheck,
  IconChevronDown,
  IconClipboardList,
  IconMapPin,
  IconPencil,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { type Plan, setActivePlan } from "./plans/plans.ts";

/** Who sees a change: everyone on TAK, or nobody until the plan is published. */
export const writeTargetLabel = (planName: string | undefined) =>
  planName ? `Plan: ${planName}` : "To TAK: everyone";

/** Where changes go, always in sight, and the switch for it. */
const WriteTarget = ({
  plans,
  activePlan,
  onManage,
  compact,
}: {
  plans: Plan[];
  activePlan: Plan | undefined;
  onManage: () => void;
  compact: boolean;
}) => {
  const label = writeTargetLabel(activePlan?.name);
  const tick = (on: boolean) => (on ? <IconCheck size={14} /> : undefined);
  return (
    <Menu position="bottom-start" withinPortal>
      <Menu.Target>
        <UnstyledButton
          className="tak-chrome-chip tak-write-target"
          data-plan={activePlan ? true : undefined}
          aria-label={`Changes go: ${label}. Switch`}
          title="Where your changes go: click to switch"
        >
          {activePlan ? <IconClipboardList size={16} /> : <IconBroadcast size={16} />}
          {!compact && <span>{label}</span>}
          <IconChevronDown size={14} />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          leftSection={<IconBroadcast size={14} />}
          rightSection={tick(!activePlan)}
          onClick={() => setActivePlan(undefined)}
        >
          {writeTargetLabel(undefined)}
        </Menu.Item>
        {plans.map((plan) => (
          <Menu.Item
            key={plan.id}
            leftSection={<IconClipboardList size={14} />}
            rightSection={tick(plan.id === activePlan?.id)}
            onClick={() => setActivePlan(plan.id)}
          >
            {writeTargetLabel(plan.name)}
          </Menu.Item>
        ))}
        <Menu.Divider />
        <Menu.Item onClick={onManage}>Manage plans…</Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
};

/** The map's top row: search, Mark (the one filled button), Draw, and where changes go. */
export const MapChrome = ({
  search,
  onMark,
  markKey,
  drawShown,
  onToggleDraw,
  drawKey,
  plans,
  activePlan,
  onManagePlans,
  compact,
}: {
  search: ReactNode;
  onMark: () => void;
  markKey: string | undefined;
  drawShown: boolean;
  onToggleDraw: () => void;
  drawKey: string | undefined;
  plans: Plan[];
  activePlan: Plan | undefined;
  onManagePlans: () => void;
  /** A phone: icons only. */
  compact: boolean;
}) => (
  <div className="tak-command-row">
    <div className="tak-search-slot">{search}</div>
    <Button
      className="tak-mark"
      leftSection={<IconMapPin size={16} />}
      rightSection={!compact && markKey ? <Kbd size="xs">{markKey.toUpperCase()}</Kbd> : undefined}
      onClick={onMark}
      aria-label="Mark"
      title={markKey ? `Place a marker (${markKey.toUpperCase()})` : "Place a marker"}
    >
      {!compact && "Mark"}
    </Button>
    <UnstyledButton
      className="tak-draw-toggle"
      aria-pressed={drawShown}
      aria-label="Drawing tools"
      onClick={onToggleDraw}
      title={drawKey ? `Drawing tools (${drawKey.toUpperCase()})` : "Drawing tools"}
    >
      <IconPencil size={18} stroke={1.5} />
      {!compact && <span>Draw</span>}
    </UnstyledButton>
    <WriteTarget plans={plans} activePlan={activePlan} onManage={onManagePlans} compact={compact} />
  </div>
);
