import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Menu,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  UnstyledButton,
} from "@mantine/core";
import { useFileDialog } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { IconArrowLeft, IconDownload, IconPlus, IconTrash, IconUpload } from "@tabler/icons-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { Placeholder } from "../../components/Placeholder.tsx";
import { formatAge } from "../../time.ts";
import { useNow } from "../../use-now.ts";
import { type RecipientGroup, SendTo } from "../contacts/SendTo.tsx";
import type { CotEvent, TakItem } from "../cot.ts";
import { download } from "../download.ts";
import type { Sender } from "../identity.ts";
import { InboxSection } from "../inbox/InboxSection.tsx";
import { count } from "../items.ts";
import { ItemRow } from "../items/ItemRow.tsx";
import { PanelActions, PanelFooter, PanelMenu } from "../panel.tsx";
import { sendPlan } from "../send.ts";
import { kmlBlob } from "./overlay-files.ts";
import {
  createPlan,
  deletePlan,
  exportPlan,
  IMPORT_ACCEPT,
  importPlan,
  LOCAL_PLAN_ID,
  type Plan,
  type PlansState,
  planSubset,
  publishPlan,
  removeFromPlan,
  renamePlan,
  replacementProblem,
  setActivePlan,
} from "./plans.ts";

type Props = {
  state: PlansState;
  /** Drafts of a plan as map items, whether TAK changed the original since, and staged deletes. */
  draftsOf: (plan: Plan) => { item: TakItem; conflict: boolean; deleted: boolean }[];
  selectedUid: string | undefined;
  onPick: (item: TakItem) => void;
  /** Why publishing is unavailable, or undefined when it is. */
  publishReason: string | undefined;
  /** Named as the creator of drawings imported from overlay files, and the sender of plans sent to people. */
  sender: Sender;
  /** TAK users a plan can be sent to. */
  contacts: RecipientGroup[];
  /** Who this browser writes to TAK missions as; undefined without a callsign. */
  clientUid: string | undefined;
  /**
   * Hears what a broadcast sent to TAK, so the feeds that hold a changed item can be told of the change;
   * `replaces` names the corridor each replacement took over from.
   */
  onPublished?: (events: CotEvent[], replaces: Record<string, string>) => void;
  /** The plan shown in full, or undefined for the list. */
  open: string | undefined;
  onOpen: (id: string | undefined) => void;
};

const PlanDetail = ({ plan, onBack, ...props }: Props & { plan: Plan; onBack: () => void }) => {
  const now = useNow(10_000);
  const [confirmBroadcast, setConfirmBroadcast] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [removing, setRemoving] = useState<TakItem>();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const local = plan.id === LOCAL_PLAN_ID;
  const active = local ? !props.state.activeId : props.state.activeId === plan.id;
  const allDrafts = props.draftsOf(plan);
  const chosen = allDrafts.filter((d) => picked.has(d.item.uid));
  // Actions take the ticked drafts, or every draft when none is ticked.
  const drafts = chosen.length ? chosen : allDrafts;
  const uids = chosen.length ? new Set(chosen.map((d) => d.item.uid)) : undefined;
  const scope = chosen.length ? `${chosen.length} selected` : `all ${allDrafts.length}`;
  const conflicts = drafts.filter((d) => d.conflict).length;
  const toggle = (uid: string) =>
    setPicked((now) => {
      const next = new Set(now);
      if (!next.delete(uid)) next.add(uid);
      return next;
    });

  const publishAll = async () => {
    if (props.publishReason || publishing || !drafts.length) return;
    const problem = replacementProblem(plan, uids);
    if (problem) {
      notifications.show({ color: "danger", title: "Nothing was broadcast", message: problem });
      return;
    }
    setPublishing(true);
    const { sent, kept, published, replaces } = await publishPlan(plan, uids);
    setPicked(new Set());
    setPublishing(false);
    props.onPublished?.(published, replaces);
    notifications.show(
      kept
        ? {
            color: "warning",
            title: `${sent} sent, ${kept} not confirmed`,
            message: "Those stay in the plan; broadcast again to retry.",
          }
        : { color: "success", message: `${sent} broadcast to TAK` },
    );
  };

  return (
    <Stack gap="xs" h="100%">
      <Group gap="xs" wrap="nowrap">
        <ActionIcon variant="subtle" color="gray" onClick={onBack} aria-label="Back to plans">
          <IconArrowLeft size={16} />
        </ActionIcon>
        {local ? (
          <Text fz="sm" fw={500} style={{ flex: 1 }}>
            {plan.name}
          </Text>
        ) : (
          <TextInput
            size="xs"
            style={{ flex: 1 }}
            aria-label="Plan name"
            defaultValue={plan.name}
            onBlur={(e) =>
              e.currentTarget.value.trim() && renamePlan(plan, e.currentTarget.value.trim())
            }
          />
        )}
      </Group>
      {local ? (
        !active && (
          <Button size="xs" variant="default" onClick={() => setActivePlan(undefined)}>
            Draw and edit into My drafts
          </Button>
        )
      ) : (
        <Button
          size="xs"
          variant={active ? "filled" : "default"}
          onClick={() => setActivePlan(active ? undefined : plan.id)}
        >
          {active ? "Drawing into this plan — switch to My drafts" : "Draw and edit into this plan"}
        </Button>
      )}
      <Text fz="xs" c="dimmed">
        Stored in this browser only. Nothing reaches TAK until you send or broadcast it.
      </Text>
      {conflicts > 0 && (
        <Text fz="xs" c="warning.4">
          {conflicts} item{conflicts > 1 ? "s" : ""} changed in TAK after you edited{" "}
          {conflicts > 1 ? "them" : "it"}; broadcasting overwrites those changes.
        </Text>
      )}
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        {allDrafts.length === 0 ? (
          <Box py="md">
            <Placeholder
              title="Empty plan"
              detail="Draw or edit items while this plan is selected."
            />
          </Box>
        ) : (
          allDrafts.map(({ item, conflict, deleted }) => (
            <Group key={item.uid} gap={4} wrap="nowrap">
              <Checkbox
                size="xs"
                aria-label={`Select ${item.callsign ?? item.uid}`}
                checked={picked.has(item.uid)}
                onChange={() => toggle(item.uid)}
              />
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  textDecoration: deleted ? "line-through" : undefined,
                }}
              >
                <ItemRow
                  item={item}
                  now={now}
                  selected={item.uid === props.selectedUid}
                  onPick={() => props.onPick(item)}
                />
              </div>
              {deleted && (
                <Badge size="xs" color="danger" variant="outline">
                  Delete
                </Badge>
              )}
              {conflict && (
                <Badge size="xs" color="warning" variant="outline">
                  Changed
                </Badge>
              )}
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`Remove ${item.callsign ?? item.uid} from the plan`}
                onClick={() => setRemoving(item)}
              >
                <IconTrash size={16} />
              </ActionIcon>
            </Group>
          ))
        )}
      </ScrollArea>
      <Stack gap={4}>
        <Button
          size="xs"
          onClick={() => setConfirmBroadcast(true)}
          loading={publishing}
          disabled={drafts.length === 0 || !!props.publishReason}
          title={props.publishReason}
        >
          Broadcast {scope}…
        </Button>
        <Text fz="xs" c="dimmed">
          Feed-only sharing is unavailable: TAK offers no verified way here to deliver a draft to
          only a feed's members, so nothing is sent to feeds.
        </Text>
      </Stack>
      <Stack gap={4}>
        <SendTo
          what={chosen.length ? `${chosen.length} items from ${plan.name}` : plan.name}
          contacts={props.contacts}
          note="It arrives as a data package; the drafts stay here. Photos stay in this browser: send an item from its details to include them."
          disabledReason={drafts.length === 0 ? "The plan is empty" : props.publishReason}
          onSend={async (callsigns) => {
            const problem = replacementProblem(plan, uids);
            if (problem) throw new Error(problem);
            await sendPlan(planSubset(plan, uids), props.sender, callsigns);
          }}
        />
        <Text fz="xs" c="dimmed">
          Sends {scope}. Only the people you pick get a copy; TAK keeps the package for them.
        </Text>
      </Stack>
      <Group gap="xs" grow>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconDownload size={14} />}
          onClick={() => download(exportPlan(planSubset(plan, uids)), `${plan.name}.zip`)}
          disabled={drafts.length === 0}
        >
          Export
        </Button>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconDownload size={14} />}
          onClick={() =>
            download(
              kmlBlob(
                plan.name,
                drafts.map((d) => d.item),
              ),
              `${plan.name}.kml`,
            )
          }
          disabled={drafts.length === 0}
        >
          KML
        </Button>
      </Group>
      <Button
        size="xs"
        variant="subtle"
        color="danger"
        leftSection={<IconTrash size={14} />}
        onClick={() => setDiscarding(true)}
      >
        Discard plan
      </Button>
      <ConfirmDialog
        opened={confirmBroadcast}
        title={`Broadcast ${drafts.length} of ${allDrafts.length} drafts from ${plan.name}?`}
        confirmLabel={`Broadcast ${drafts.length}`}
        onClose={() => setConfirmBroadcast(false)}
        onConfirm={() => void publishAll()}
      >
        <Stack gap="xs">
          <Text fz="sm">
            Audience: everyone the TAK server shares broadcasts with, not only chosen people or a
            feed. It can't be taken back once sent.
          </Text>
          <Text fz="sm">
            {drafts
              .slice(0, 8)
              .map((d) => d.item.callsign ?? d.item.uid)
              .join(", ")}
            {drafts.length > 8 ? ` and ${drafts.length - 8} more` : ""}
          </Text>
          <Text fz="xs" c="dimmed">
            {drafts.length < allDrafts.length
              ? `The other ${allDrafts.length - drafts.length} stay private here. `
              : ""}
            Photos are not sent. Confirmed items leave the plan.
          </Text>
        </Stack>
      </ConfirmDialog>
      <ConfirmDialog
        opened={!!removing}
        onClose={() => setRemoving(undefined)}
        title={`Remove ${removing?.callsign ?? "this draft"} from the plan?`}
        confirmLabel="Remove"
        onConfirm={() => removing && removeFromPlan(plan, removing.uid)}
      >
        The draft exists only in this browser and can't be recovered.
      </ConfirmDialog>
      <ConfirmDialog
        opened={discarding}
        onClose={() => setDiscarding(false)}
        title={`Discard ${plan.name}?`}
        confirmLabel="Discard"
        onConfirm={() => deletePlan(plan)}
      >
        {allDrafts.length === 0
          ? "The plan is empty."
          : `Its ${allDrafts.length} draft${allDrafts.length === 1 ? "" : "s"} exist only in this browser and can't be recovered.`}
      </ConfirmDialog>
    </Stack>
  );
};

/** Plans: My drafts and named plans, kept in this browser until sent to people or broadcast. */
export const PlansDrawer = (props: Props) => {
  const now = useNow(60_000);
  const importDialog = useFileDialog({
    accept: IMPORT_ACCEPT,
    multiple: true,
    resetOnOpen: true,
    onChange: (files) => {
      if (!files?.length) return;
      importPlan(Array.from(files), props.sender).then(
        (plan) => props.onOpen(plan.id),
        (err) =>
          notifications.show({ color: "danger", title: "Couldn't import", message: String(err) }),
      );
    },
  });
  const open = props.state.plans.find((p) => p.id === props.open);
  if (open) return <PlanDetail {...props} plan={open} onBack={() => props.onOpen(undefined)} />;
  return (
    <Stack gap="xs" h="100%">
      <PanelActions>
        <PanelMenu>
          <Menu.Item
            leftSection={<IconUpload size={14} />}
            title="A data package, KML, GPX, GeoJSON or shapefile"
            onClick={importDialog.open}
          >
            Import plan…
          </Menu.Item>
        </PanelMenu>
      </PanelActions>
      {props.state.status === "failed" && props.state.activeId && (
        <Alert color="warning" variant="outline" p="xs">
          <Text fz="xs">
            The active plan couldn't be read from this browser, so changes are held back.
          </Text>
          <Group mt={6}>
            <Button size="xs" variant="default" onClick={() => setActivePlan(undefined)}>
              Switch to My drafts
            </Button>
          </Group>
        </Alert>
      )}
      <ScrollArea style={{ flex: 1 }} offsetScrollbars="present">
        {props.state.plans.length === 0 ? (
          <Box py="md">
            <Placeholder
              title="No plans"
              detail="What you draw or change is kept in My drafts in this browser until you send it. A named plan collects a separate set; export one as a data package to move it to another computer or ATAK."
            />
          </Box>
        ) : (
          props.state.plans.map((plan) => (
            <UnstyledButton key={plan.id} className="tak-row" onClick={() => props.onOpen(plan.id)}>
              <Group gap={6} wrap="nowrap">
                <Text fz="sm" fw={500} truncate style={{ flex: 1 }}>
                  {plan.name}
                </Text>
                {(props.state.activeId ?? LOCAL_PLAN_ID) === plan.id && (
                  <Badge size="xs" variant="filled">
                    Active
                  </Badge>
                )}
              </Group>
              <Text fz="xs" c="dimmed">
                {count(plan.entries.length, "item")} · edited {formatAge(now - plan.updated)} ago
              </Text>
            </UnstyledButton>
          ))
        )}
        <InboxSection onOpenPlan={props.onOpen} clientUid={props.clientUid} />
      </ScrollArea>
      <PanelFooter>
        <Button
          size="xs"
          variant="default"
          leftSection={<IconPlus size={14} />}
          onClick={() => props.onOpen(createPlan(`Plan ${props.state.plans.length + 1}`).id)}
        >
          New plan
        </Button>
      </PanelFooter>
    </Stack>
  );
};
