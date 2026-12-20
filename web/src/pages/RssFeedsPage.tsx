import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Container,
  Group,
  Menu,
  Modal,
  Paper,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { IconDots, IconPlus, IconRefresh } from "@tabler/icons-react";
import { getRouteApi, Link, useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { type FeedResponse, rssApi } from "../api.ts";
import { HelpButton } from "../guides/GuideHost.tsx";
import { useAutoGuide } from "../guides/store.ts";
import { formatDateTime } from "../time.ts";

const route = getRouteApi("/settings/rss-feeds");
const displayName = (feed: FeedResponse) =>
  feed.name || feed.publisherTitle || new URL(feed.url).host;
type Editor = { kind: "add" } | { kind: "rename" | "remove"; feed: FeedResponse };

export const RssFeedsPage = () => {
  useAutoGuide("rss");
  const feeds = route.useLoaderData();
  const router = useRouter();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = feeds.some((feed) => feed.pending);
  useEffect(() => {
    const timer = setInterval(
      () => {
        if (!document.hidden)
          void router.invalidate({ filter: (match) => match.routeId === route.id });
      },
      pending ? 2000 : 15000,
    );
    return () => clearInterval(timer);
  }, [router, pending]);

  const open = (next: Editor) => {
    setError("");
    setUrl("");
    setName(next.kind === "rename" ? (next.feed.name ?? "") : "");
    setEditor(next);
  };
  const run = async (send: () => Promise<Response>) => {
    setBusy(true);
    setError("");
    try {
      const res = await send();
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        throw new Error(body?.error || `Request failed (${res.status}).`);
      }
      setEditor(null);
      await router.invalidate({ filter: (match) => match.routeId === route.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not reach Battlelog.");
    } finally {
      setBusy(false);
    }
  };
  const save = () => {
    if (!editor) return;
    if (editor.kind === "add")
      return run(() => rssApi.$post({ json: { url: url.trim(), name: name.trim() || null } }));
    const target = { param: { id: editor.feed.id } };
    if (editor.kind === "remove") return run(() => rssApi[":id"].$delete(target));
    return run(() => rssApi[":id"].$patch({ ...target, json: { name: name.trim() || null } }));
  };
  const alert = error && (
    <Alert color="red" role="alert">
      {error}
    </Alert>
  );

  return (
    <Container size="md" py="lg">
      <Stack gap="md">
        <Group justify="space-between">
          <Title order={1} size="h2">
            RSS Feeds
          </Title>
          <Button
            size="sm"
            leftSection={<IconPlus size={16} />}
            onClick={() => open({ kind: "add" })}
            data-tour="add-feed"
          >
            Add feed
          </Button>
        </Group>
        <Text c="dimmed" size="sm" data-tour="feed-polling">
          Enabled feeds are checked every five minutes. Headlines appear in the shared event log.
        </Text>
        {!editor && alert}
        {!feeds.length && (
          <Paper withBorder p="lg">
            <Text c="dimmed">No feeds subscribed.</Text>
          </Paper>
        )}
        {feeds.map((feed) => {
          const label = displayName(feed);
          const target = { param: { id: feed.id } };
          return (
            <Paper key={feed.id} withBorder p="md" component="article" aria-label={label}>
              <Group justify="space-between" align="flex-start" gap="md">
                <Stack gap={4} style={{ minWidth: 0, flex: "1 1 16rem" }}>
                  <Group gap="xs">
                    <Text fw={600} style={{ overflowWrap: "anywhere" }}>
                      {label}
                    </Text>
                    {!feed.enabled && (
                      <Badge variant="light" color="gray">
                        Paused
                      </Badge>
                    )}
                  </Group>
                  <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
                    {feed.url}
                  </Text>
                  <Text size="xs" c="dimmed" role="status">
                    {feed.lastSuccessAt
                      ? `Last successful pull ${formatDateTime(feed.lastSuccessAt)}`
                      : "No successful pulls yet"}
                    {feed.pending && " · Pull pending"}
                  </Text>
                  {feed.lastError && (
                    <Text size="sm" c="red.4">
                      {feed.lastCheckedAt && `${formatDateTime(feed.lastCheckedAt)} · `}
                      {feed.lastError}
                    </Text>
                  )}
                </Stack>
                <Group gap="xs" wrap="nowrap">
                  <Button
                    size="xs"
                    variant="light"
                    leftSection={<IconRefresh size={14} />}
                    disabled={busy || feed.pending || !feed.enabled}
                    onClick={() => void run(() => rssApi[":id"].pull.$post(target))}
                  >
                    Pull now
                  </Button>
                  <Menu position="bottom-end">
                    <Menu.Target>
                      <ActionIcon
                        aria-label={`Actions for ${label}`}
                        variant="subtle"
                        color="gray"
                        disabled={busy}
                      >
                        <IconDots size={18} />
                      </ActionIcon>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Item
                        renderRoot={(props) => (
                          <Link
                            to="/events"
                            search={{ tags: [`rss-feed:${feed.id}`] }}
                            {...props}
                          />
                        )}
                      >
                        View events
                      </Menu.Item>
                      <Menu.Item onClick={() => open({ kind: "rename", feed })}>
                        Edit name
                      </Menu.Item>
                      <Menu.Item
                        onClick={() =>
                          void run(() =>
                            rssApi[":id"].$patch({ ...target, json: { enabled: !feed.enabled } }),
                          )
                        }
                      >
                        {feed.enabled ? "Pause" : "Resume"}
                      </Menu.Item>
                      <Menu.Item color="red" onClick={() => open({ kind: "remove", feed })}>
                        Remove feed
                      </Menu.Item>
                    </Menu.Dropdown>
                  </Menu>
                </Group>
              </Group>
            </Paper>
          );
        })}
      </Stack>
      <Modal
        opened={!!editor}
        onClose={() => {
          if (!busy) {
            setEditor(null);
            setError("");
          }
        }}
        title={
          editor?.kind === "remove"
            ? "Remove feed"
            : editor?.kind === "rename"
              ? "Edit feed name"
              : "Add RSS feed"
        }
        centered
      >
        {editor && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <Stack>
              {editor.kind === "remove" ? (
                <Text>
                  Stop monitoring {displayName(editor.feed)}? Its events will stay in Battlelog.
                </Text>
              ) : (
                <>
                  {editor.kind === "add" && (
                    <TextInput
                      label="Feed URL"
                      type="url"
                      required
                      maxLength={2048}
                      value={url}
                      onChange={(e) => setUrl(e.currentTarget.value)}
                      data-autofocus
                    />
                  )}
                  <TextInput
                    label="Display name (optional)"
                    maxLength={100}
                    value={name}
                    onChange={(e) => setName(e.currentTarget.value)}
                  />
                </>
              )}
              {alert}
              <Group justify="flex-end">
                <Button
                  variant="default"
                  disabled={busy}
                  onClick={() => {
                    setEditor(null);
                    setError("");
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  loading={busy}
                  color={editor.kind === "remove" ? "red" : undefined}
                >
                  {editor.kind === "remove"
                    ? "Remove"
                    : editor.kind === "add"
                      ? "Subscribe"
                      : "Save"}
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
      <HelpButton guide="rss" />
    </Container>
  );
};
