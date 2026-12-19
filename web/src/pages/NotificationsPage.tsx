import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Container,
  Group,
  Paper,
  Stack,
  Text,
  Title,
} from "@mantine/core";
import {
  IconAlertTriangle,
  IconBell,
  IconBellOff,
  IconCheck,
  IconSend,
  IconTrash,
} from "@tabler/icons-react";
import { getRouteApi, useRouter } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { pushApi, type TestPushResponse } from "../api.ts";
import {
  type DevicePushStatus,
  disableDevicePush,
  enableDevicePush,
  inspectDevicePushStatus,
  sendTestNotification,
  summarizeUserAgent,
} from "../push/client.ts";
import { formatDateTime } from "../time.ts";

const route = getRouteApi("/settings/notifications");

const STATUS_BADGE: Record<DevicePushStatus["state"], { label: string; color: string }> = {
  enabled: { label: "Enabled on this device", color: "teal" },
  prompt: { label: "Off on this device", color: "gray" },
  unregistered: { label: "Needs re-sync", color: "yellow" },
  lost: { label: "Subscription lost", color: "orange" },
  "needs-install": { label: "Install to Home Screen", color: "yellow" },
  denied: { label: "Blocked in browser", color: "red" },
  unsupported: { label: "Unsupported browser", color: "gray" },
};

export const NotificationsPage = () => {
  const { subscriptions, vapidPublicKey } = route.useLoaderData();
  const router = useRouter();
  const [status, setStatus] = useState<DevicePushStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [testResult, setTestResult] = useState<TestPushResponse | null>(null);

  const refreshStatus = useCallback(async () => {
    const next = await inspectDevicePushStatus(subscriptions, vapidPublicKey);
    setStatus(next);
  }, [subscriptions, vapidPublicKey]);

  useEffect(() => {
    void refreshStatus();
  }, [refreshStatus]);

  const reload = async () => {
    await router.invalidate({ filter: (match) => match.routeId === route.id });
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not complete request.");
    } finally {
      await refreshStatus();
      setBusy(false);
    }
  };

  const onEnable = () =>
    run(async () => {
      setTestResult(null);
      await enableDevicePush(vapidPublicKey, status);
    });

  const onDisable = () =>
    run(async () => {
      setTestResult(null);
      await disableDevicePush(status);
    });

  const onTest = (endpoint?: string) =>
    run(async () => {
      const result = await sendTestNotification(endpoint);
      setTestResult(result);
    });

  const onRemove = (id: string) =>
    run(async () => {
      const res = await pushApi.subscriptions[":id"].$delete({ param: { id } });
      if (!res.ok && res.status !== 404) {
        throw new Error(`Could not remove device (${res.status}).`);
      }
    });

  const badge = status ? STATUS_BADGE[status.state] : null;
  const canEnable =
    status?.state === "prompt" || status?.state === "lost" || status?.state === "unregistered";

  return (
    <Container size="md" py="lg">
      <Stack gap="md">
        <Group justify="space-between" align="center">
          <Title order={1} size="h2">
            Notifications
          </Title>
          {badge && (
            <Badge variant="light" color={badge.color}>
              {badge.label}
            </Badge>
          )}
        </Group>

        <Text c="dimmed" size="sm">
          Receive push notifications on installed mobile PWAs and supported desktop browsers. Use
          the test button below to confirm end-to-end delivery on this device.
        </Text>

        {error && (
          <Alert color="red" role="alert">
            {error}
          </Alert>
        )}

        {status?.state === "needs-install" && (
          <Alert
            color="yellow"
            icon={<IconAlertTriangle size={18} />}
            title="Home Screen install required on iOS"
          >
            Safari tabs on iPhone and iPad cannot receive Web Push. Tap the browser Share button,
            choose <strong>Add to Home Screen</strong>, then open BattleLog from your Home Screen
            and return here to enable notifications.
          </Alert>
        )}

        {status?.state === "lost" && (
          <Alert
            color="orange"
            icon={<IconAlertTriangle size={18} />}
            title="Push subscription disappeared"
          >
            Notification permission is granted, but the browser no longer holds an active push
            subscription. Re-enable below to restore delivery on this device.
          </Alert>
        )}

        {status?.state === "denied" && (
          <Alert color="red" icon={<IconBellOff size={18} />} title="Notifications blocked">
            Notifications are blocked for BattleLog in your browser or OS settings. Allow
            notifications there and reload this page.
          </Alert>
        )}

        {status?.state === "unsupported" && (
          <Alert
            color="gray"
            icon={<IconBellOff size={18} />}
            title={
              status.serviceWorkerMissing
                ? "Service worker not active"
                : "Web Push not supported here"
            }
          >
            {status.serviceWorkerMissing
              ? "BattleLog's service worker is not registered in this browser session (private browsing or dev mode without VITE_PWA_DEV=1). Reload in a regular window or installed PWA to enable notifications."
              : "This browser does not support Web Push notifications."}
          </Alert>
        )}

        <Paper withBorder p="md">
          <Group justify="space-between" align="center" gap="md" wrap="wrap">
            <Stack gap={2} style={{ flex: "1 1 16rem" }}>
              <Group gap="xs">
                <Text fw={600}>This device</Text>
                {status?.declarative && (
                  <Badge size="xs" variant="outline" color="blue">
                    Declarative Web Push
                  </Badge>
                )}
              </Group>
              <Text size="xs" c="dimmed">
                {status?.state === "enabled"
                  ? "Subscribed and registered with BattleLog."
                  : status?.state === "unregistered"
                    ? "Local subscription exists, but is not saved on the server."
                    : status?.state === "lost"
                      ? "Re-subscribe to restore push delivery."
                      : "Enable notifications on each phone or browser you want alerted."}
              </Text>
            </Stack>

            <Group gap="xs">
              {canEnable && (
                <Button
                  size="sm"
                  leftSection={<IconBell size={16} />}
                  loading={busy}
                  onClick={() => void onEnable()}
                >
                  {status?.state === "lost"
                    ? "Re-enable"
                    : status?.state === "unregistered"
                      ? "Re-sync device"
                      : "Enable notifications"}
                </Button>
              )}
              {status?.state === "enabled" && (
                <>
                  <Button
                    size="sm"
                    variant="light"
                    leftSection={<IconSend size={16} />}
                    loading={busy}
                    onClick={() => void onTest(status.endpoint ?? undefined)}
                  >
                    Send test push
                  </Button>
                  <Button
                    size="sm"
                    variant="subtle"
                    color="gray"
                    leftSection={<IconBellOff size={16} />}
                    disabled={busy}
                    onClick={() => void onDisable()}
                  >
                    Turn off
                  </Button>
                </>
              )}
            </Group>
          </Group>
        </Paper>

        {testResult && (
          <Alert
            color={testResult.failed > 0 || testResult.removed > 0 ? "yellow" : "teal"}
            icon={
              testResult.sent > 0 && testResult.failed === 0 ? (
                <IconCheck size={18} />
              ) : (
                <IconAlertTriangle size={18} />
              )
            }
            title={`Test push result: ${testResult.sent} sent, ${testResult.removed} expired, ${testResult.failed} failed`}
          >
            <Stack gap={4}>
              {testResult.results.length === 0 && (
                <Text size="sm">No matching registered devices found.</Text>
              )}
              {testResult.results.map((r) => (
                <Text key={r.subscriptionId} size="xs">
                  {r.ok
                    ? `Delivered (HTTP ${r.status})`
                    : r.gone
                      ? `Expired and removed (${r.reason})`
                      : `Failed: ${r.reason}`}
                </Text>
              ))}
            </Stack>
          </Alert>
        )}

        <Group justify="space-between" align="center" mt="xs">
          <Title order={2} size="h4">
            Registered devices ({subscriptions.length})
          </Title>
          {subscriptions.length > 1 && (
            <Button
              size="xs"
              variant="subtle"
              leftSection={<IconSend size={14} />}
              disabled={busy}
              onClick={() => void onTest()}
            >
              Test all devices
            </Button>
          )}
        </Group>

        {subscriptions.length === 0 ? (
          <Paper withBorder p="lg">
            <Text c="dimmed" size="sm">
              No devices registered for your callsign yet.
            </Text>
          </Paper>
        ) : (
          subscriptions.map((sub) => {
            const isCurrent = status?.endpoint === sub.endpoint;
            return (
              <Paper key={sub.id} withBorder p="md" component="article">
                <Group justify="space-between" align="flex-start" gap="md">
                  <Stack gap={4} style={{ minWidth: 0, flex: "1 1 16rem" }}>
                    <Group gap="xs">
                      <Text fw={600}>{summarizeUserAgent(sub.userAgent)}</Text>
                      {isCurrent && (
                        <Badge size="xs" variant="light" color="teal">
                          This device
                        </Badge>
                      )}
                      {sub.isApple && (
                        <Badge size="xs" variant="light" color="gray">
                          Apple Push
                        </Badge>
                      )}
                    </Group>
                    <Text size="xs" c="dimmed">
                      Added {formatDateTime(sub.createdAt)}
                      {sub.lastSuccessAt &&
                        ` · Last delivered ${formatDateTime(sub.lastSuccessAt)}`}
                    </Text>
                    {sub.lastError && (
                      <Text size="xs" c="red.4">
                        {sub.lastErrorAt && `${formatDateTime(sub.lastErrorAt)} · `}
                        {sub.lastError}
                      </Text>
                    )}
                  </Stack>
                  <Group gap="xs" wrap="nowrap">
                    <Button
                      size="xs"
                      variant="light"
                      leftSection={<IconSend size={14} />}
                      disabled={busy}
                      onClick={() => void onTest(sub.endpoint)}
                    >
                      Test
                    </Button>
                    <ActionIcon
                      aria-label={`Remove ${summarizeUserAgent(sub.userAgent)}`}
                      variant="subtle"
                      color="red"
                      disabled={busy}
                      onClick={() => void onRemove(sub.id)}
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  </Group>
                </Group>
              </Paper>
            );
          })
        )}
      </Stack>
    </Container>
  );
};
