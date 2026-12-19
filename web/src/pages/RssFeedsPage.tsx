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
import { t } from "../i18n/index.ts";
import { formatDateTime } from "../time.ts";

const route = getRouteApi("/settings/rss-feeds");
const displayName = (feed: FeedResponse) =>
  feed.name || feed.publisherTitle || new URL(feed.url).host;
type Editor = { kind: "add" } | { kind: "rename" | "remove"; feed: FeedResponse };

export const RssFeedsPage = () => {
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
            {t("pages.rssFeedsPage.rssFeeds")}
          </Title>
          <Button
            size="sm"
            leftSection={<IconPlus size={16} />}
            onClick={() => open({ kind: "add" })}
          >
            {t("pages.rssFeedsPage.addFeed")}
          </Button>
        </Group>
        <Text c="dimmed" size="sm">
          {t("pages.rssFeedsPage.enabledFeedsAreCheckedEvery")}
        </Text>
        {!editor && alert}
        {!feeds.length && (
          <Paper withBorder p="lg">
            <Text c="dimmed">{t("pages.rssFeedsPage.noFeedsSubscribed")}</Text>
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
                        {t("pages.rssFeedsPage.paused")}
                      </Badge>
                    )}
                  </Group>
                  <Text size="sm" c="dimmed" style={{ overflowWrap: "anywhere" }}>
                    {feed.url}
                  </Text>
                  <Text size="xs" c="dimmed" role="status">
                    {feed.lastSuccessAt
                      ? `Last successful pull ${formatDateTime(feed.lastSuccessAt)}`
                      : t("pages.rssFeedsPage.noSuccessfulPullsYet")}
                    {feed.pending && t("pages.rssFeedsPage.pullPending")}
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
                    {t("pages.rssFeedsPage.pullNow")}
                  </Button>
                  <Menu position="bottom-end">
                    <Menu.Target>
                      <ActionIcon
                        aria-label={t("manager.actionsFor", { name: label })}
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
                        {t("pages.rssFeedsPage.viewEvents")}
                      </Menu.Item>
                      <Menu.Item onClick={() => open({ kind: "rename", feed })}>
                        {t("pages.rssFeedsPage.editName")}
                      </Menu.Item>
                      <Menu.Item
                        onClick={() =>
                          void run(() =>
                            rssApi[":id"].$patch({ ...target, json: { enabled: !feed.enabled } }),
                          )
                        }
                      >
                        {feed.enabled ? t("tak.replay.pause") : t("pages.rssFeedsPage.resume")}
                      </Menu.Item>
                      <Menu.Item color="red" onClick={() => open({ kind: "remove", feed })}>
                        {t("pages.rssFeedsPage.removeFeed")}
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
            ? t("pages.rssFeedsPage.removeFeed")
            : editor?.kind === "rename"
              ? t("pages.rssFeedsPage.editFeedName")
              : t("pages.rssFeedsPage.addRssFeed")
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
                  {t("pages.rssFeeds.stopMonitoring", { name: displayName(editor.feed) })}
                </Text>
              ) : (
                <>
                  {editor.kind === "add" && (
                    <TextInput
                      label={t("pages.rssFeedsPage.feedUrl")}
                      type="url"
                      required
                      maxLength={2048}
                      value={url}
                      onChange={(e) => setUrl(e.currentTarget.value)}
                      data-autofocus
                    />
                  )}
                  <TextInput
                    label={t("pages.rssFeedsPage.displayNameOptional")}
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
                  {t("common.cancel")}
                </Button>
                <Button
                  type="submit"
                  loading={busy}
                  color={editor.kind === "remove" ? "red" : undefined}
                >
                  {editor.kind === "remove"
                    ? t("common.remove")
                    : editor.kind === "add"
                      ? t("pages.rssFeedsPage.subscribe")
                      : t("common.save")}
                </Button>
              </Group>
            </Stack>
          </form>
        )}
      </Modal>
    </Container>
  );
};
