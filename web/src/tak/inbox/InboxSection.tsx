import { ActionIcon, Anchor, Button, Group, Loader, Stack, Text } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconChevronDown, IconChevronRight, IconTrash, IconX } from "@tabler/icons-react";
import { useState } from "react";
import { ConfirmDialog } from "../../components/ConfirmDialog.tsx";
import { t } from "../../i18n/index.ts";
import { formatClockTime, formatDateTime } from "../../time.ts";
import { useCallsign } from "../identity.ts";
import { notifyFailure } from "../notify.ts";
import { takBaseUrl, takPublicUrl } from "../rest.ts";
import { isOnTak, type PackageRef } from "./fileshare.ts";
import {
  deleteTakPackage,
  fetchTakPackages,
  importPackage,
  isOwnPackage,
  type TakPackage,
  useImported,
} from "./import.ts";
import { dismissShare, useInbox } from "./store.ts";

const formatSize = (bytes: number) =>
  bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.ceil(bytes / 1024)} kB`;

type RowProps = {
  pkg: PackageRef;
  detail: string;
  /** Why it can't be imported, or undefined when it can. */
  unavailable?: string;
  onDismiss?: () => void;
  onDelete?: () => void;
  onOpenPlan: (id: string) => void;
};

const PackageRow = ({ pkg, detail, unavailable, onDismiss, onDelete, onOpenPlan }: RowProps) => {
  const [busy, setBusy] = useState(false);
  const result = useImported(pkg.hash);

  const runImport = async () => {
    setBusy(true);
    try {
      const { planId, attached, files } = await importPackage(pkg);
      const made = [
        planId && "a plan of its map items",
        attached && `${attached} attachment${attached > 1 ? "s" : ""} shown in item details`,
        files.length && `${files.length} file${files.length > 1 ? "s" : ""} to save`,
      ].filter(Boolean);
      notifications.show({
        color: made.length ? "teal" : "orange",
        title: `Imported ${pkg.name}`,
        message: made.length ? `Made ${made.join(", ")}.` : "The package held nothing to show.",
      });
      if (planId) onOpenPlan(planId);
    } catch (err) {
      notifications.show({
        color: "danger",
        title: t("tak.inbox.couldnTImport"),
        message: String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tak-row">
      <Group gap={6} wrap="nowrap">
        <Text fz="sm" fw={500} truncate style={{ flex: 1 }}>
          {pkg.name}
        </Text>
        {!result && (
          <Button
            size="compact-xs"
            variant="default"
            loading={busy}
            disabled={!!unavailable}
            title={unavailable}
            onClick={() => void runImport()}
          >
            {t("common.import")}
          </Button>
        )}
        {onDismiss && (
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={`Dismiss ${pkg.name}`}
            onClick={onDismiss}
          >
            <IconX size={16} />
          </ActionIcon>
        )}
        {onDelete && (
          <ActionIcon
            variant="subtle"
            color="gray"
            size="sm"
            aria-label={t("tak.inbox.deleteNamedFromTak", { name: pkg.name })}
            title={t("tak.inbox.deleteFromTak")}
            onClick={onDelete}
          >
            <IconTrash size={16} />
          </ActionIcon>
        )}
      </Group>
      <Text fz="xs" c="dimmed">
        {unavailable ?? detail}
      </Text>
      {result?.planId && (
        <Anchor component="button" fz="xs" onClick={() => onOpenPlan(result.planId as string)}>
          {t("tak.inbox.openPlan")}
        </Anchor>
      )}
      {result?.files.map((file) => (
        <Anchor key={file.url} href={file.url} download={file.name} fz="xs" display="block">
          {t("tak.inbox.saveFile", { name: file.name })}
        </Anchor>
      ))}
    </div>
  );
};

/** Data packages sent to us, and those anyone put on TAK Server, ready to import. */
export const InboxSection = ({
  onOpenPlan,
  clientUid,
}: {
  onOpenPlan: (id: string) => void;
  /** Who this browser writes to TAK as; undefined when it may not change TAK. */
  clientUid: string | undefined;
}) => {
  const shares = useInbox();
  const callsign = useCallsign();
  const [onTak, setOnTak] = useState<TakPackage[] | "loading" | "failed">();
  const [deleting, setDeleting] = useState<TakPackage>();
  const takUrls = [takBaseUrl(), takPublicUrl()];

  const deletePackage = (pkg: TakPackage) =>
    deleteTakPackage(pkg.hash).then(setOnTak, notifyFailure("Data package not deleted"));

  const toggleOnTak = () => {
    if (onTak) return setOnTak(undefined);
    setOnTak("loading");
    fetchTakPackages().then(setOnTak, (err: unknown) => {
      console.warn("TAK data packages unavailable", err);
      setOnTak("failed");
    });
  };

  return (
    <Stack gap={4}>
      {shares.length > 0 && (
        <Text fz="xs" fw={600} c="dimmed">
          {t("tak.inbox.receivedDataPackages")}
        </Text>
      )}
      {shares.map((share) => (
        <PackageRow
          key={share.id}
          pkg={share}
          detail={`From ${share.senderCallsign || "unknown"} · ${formatSize(share.size)} · ${formatClockTime(share.time)}`}
          unavailable={
            isOnTak(share.senderUrl, takUrls) ? undefined : t("tak.inbox.offeredFromTheSenderS")
          }
          onDismiss={() => dismissShare(share.id)}
          onOpenPlan={onOpenPlan}
        />
      ))}
      <Button
        size="xs"
        variant="subtle"
        color="gray"
        justify="start"
        leftSection={onTak ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
        onClick={toggleOnTak}
      >
        {t("tak.inbox.dataPackagesOnTak")}
      </Button>
      {onTak === "loading" && <Loader size="xs" mx="auto" />}
      {onTak === "failed" && (
        <Text fz="xs" c="danger.4">
          {t("tak.inbox.couldnTListTakS")}
        </Text>
      )}
      {Array.isArray(onTak) &&
        (onTak.length === 0 ? (
          <Text fz="xs" c="dimmed">
            {t("tak.inbox.noDataPackagesOnTak")}
          </Text>
        ) : (
          onTak.map((pkg) => (
            <PackageRow
              key={pkg.hash}
              pkg={pkg}
              detail={`${pkg.by || t("tak.drawing.unknown")} · ${formatSize(pkg.size)} · ${formatDateTime(pkg.submitted)}`}
              onDelete={
                clientUid && isOwnPackage(pkg, callsign) ? () => setDeleting(pkg) : undefined
              }
              onOpenPlan={onOpenPlan}
            />
          ))
        ))}
      <ConfirmDialog
        opened={!!deleting}
        onClose={() => setDeleting(undefined)}
        title={`Delete ${deleting?.name}?`}
        confirmLabel={t("common.delete")}
        onConfirm={() => deleting && void deletePackage(deleting)}
      >
        {t("tak.inbox.thePackageIsRemovedFrom")}
      </ConfirmDialog>
    </Stack>
  );
};
