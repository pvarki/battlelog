import { Menu, UnstyledButton } from "@mantine/core";
import { IconCheck, IconChevronDown, IconClipboardList, IconPencil } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { LOCAL_PLAN_ID, LOCAL_PLAN_NAME, type Plan, setActivePlan } from "./plans/plans.ts";

/** Where map edits are kept: a named plan, or else My drafts. Either stays in this browser. */
export const writeTargetLabel = (planName: string | undefined) =>
  planName ? `Local plan: ${planName}` : LOCAL_PLAN_NAME;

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
          aria-label={`${label}. Choose an editing plan`}
          title="Choose a plan to edit locally"
        >
          {activePlan ? <IconClipboardList size={16} /> : <IconPencil size={16} />}
          {!compact && <span>{label}</span>}
          <IconChevronDown size={14} />
        </UnstyledButton>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Item
          leftSection={<IconPencil size={14} />}
          rightSection={tick(!activePlan)}
          onClick={() => setActivePlan(undefined)}
        >
          {writeTargetLabel(undefined)}
        </Menu.Item>
        {plans
          .filter((plan) => plan.id !== LOCAL_PLAN_ID)
          .map((plan) => (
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
  mark,
  draw,
  plans,
  activePlan,
  onManagePlans,
  compact,
}: {
  search: ReactNode;
  /** The Mark button with its palette. */
  mark: ReactNode;
  /** The Draw menu. */
  draw: ReactNode;
  plans: Plan[];
  activePlan: Plan | undefined;
  onManagePlans: () => void;
  /** A phone: icons only. */
  compact: boolean;
}) => (
  <div className="tak-command-row">
    <div className="tak-search-slot">{search}</div>
    {mark}
    {draw}
    <WriteTarget plans={plans} activePlan={activePlan} onManage={onManagePlans} compact={compact} />
  </div>
);
