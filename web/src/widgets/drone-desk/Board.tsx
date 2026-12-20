import { Center, Loader, Stack, Text } from "@mantine/core";
import { useState } from "react";
import { Placeholder } from "../../components/Placeholder.tsx";
import { StaleNotice } from "../../components/StaleNotice.tsx";
import { useUnits } from "../../tak/corridors/units.ts";
import { takSender, useCallsign } from "../../tak/identity.ts";
import { useMissions, useMissionsSync } from "../../tak/missions/store.ts";
import { useNow } from "../../use-now.ts";
import { boardOf } from "./board/board.ts";
import { itemFacts, type Opened } from "./board/facts.ts";
import { setupOf } from "./board/setup.ts";
import { useHistory } from "./board/use-history.ts";
import { useRead } from "./board/use-read.ts";
import { BoardLists } from "./BoardLists.tsx";
import { ItemPanel } from "./ItemPanel.tsx";
import {
  deskLink,
  type FeedItems,
  feedItems,
  firstReadPending,
  NO_ITEMS,
  wantedFeeds,
} from "./link.ts";

/** What a feed that gave nothing says: the notice over the board, which still shows what the other feed gives. */
const feedNotice = (name: string, state: "no-access" | "failed"): string =>
  state === "no-access"
    ? `${name}: locked with a password. Subscribe to it on the Map page.`
    : `${name}: could not read. BattleOps tries again.`;

const Reading = () => (
  <Center h="100%">
    <Stack align="center" gap="xs">
      <Loader size="sm" />
      <Text c="dimmed" fz="xs">
        Reading the feeds
      </Text>
    </Stack>
  </Center>
);

/**
 * The desk holds no TAK connection: it reads the feed list, the feeds'
 * contents and the unit list, which come over plain requests while this is
 * mounted, draws what they hold as the board's lists, and says what stands
 * between the user and reading them. It only reads.
 */
export const Board = () => {
  // The uid BattleOps writes as on TAK, which is also the client the unit list is asked for as; none without a callsign.
  const callsign = useCallsign();
  const clientUid = callsign ? takSender(callsign).uid : undefined;
  // Until the list is there, every unit reads "Unit not known".
  const setup = setupOf(useUnits().units);
  const missions = useMissions();
  // The listed name, which Data Sync may have lower-cased; the exact name for a feed the list lacks, such as an invite-only one.
  useMissionsSync(wantedFeeds(missions), clientUid);
  const link = deskLink(missions);
  // The hooks stand before the switch, so they run in every state: until the link is ready both feeds are the one empty array.
  const items: FeedItems = link.kind === "ready" ? feedItems(missions) : [NO_ITEMS, NO_ITEMS];
  const shown = useRead(...items);
  const now = useNow(30_000);
  const [opened, setOpened] = useState<Opened>();
  // A feed in no-access or failed is not waited for: it never gives items, and its notice says why. A loaded feed is
  // waited for until a reading of its items is on screen: the reading shown before it was made of nothing.
  const drawn =
    link.kind === "ready" &&
    shown !== undefined &&
    !link.feeds.some((feed) => feed.state === "reading") &&
    !firstReadPending(link.feeds, items, shown)
      ? shown
      : undefined;
  const board = drawn && boardOf(drawn.read, setup, now);
  const facts =
    drawn && board && opened !== undefined
      ? itemFacts(board, drawn.read, setup, opened, now)
      : undefined;
  // An opened item with no facts (it left the board, or no board is drawn) closes the panel for good: it does not open again on its return.
  if (opened !== undefined && facts === undefined) setOpened(undefined);
  const history = useHistory(facts === undefined ? undefined : opened, facts?.modified);

  switch (link.kind) {
    case "listing":
      return <Reading />;
    case "unreachable":
      return (
        <Placeholder
          title="Cannot read the feeds"
          detail="Open BattleOps from the Deploy App, so your device certificate is used. If that does not help, TAK is unreachable or does not allow BattleOps yet."
          action={{ label: "Reload", onClick: () => window.location.reload() }}
        />
      );
    case "no-feeds": {
      const one = link.missing.length === 1;
      return (
        <Placeholder
          title={
            one
              ? `Feed ${link.missing[0]} is not listed`
              : `Feeds ${link.missing.join(" and ")} are not listed`
          }
          detail={
            one
              ? "It does not exist yet, or you are not invited to it. A TAK administrator creates it once for the OpenDefence plugins."
              : "They do not exist yet, or you are not invited to them. A TAK administrator creates them once for the OpenDefence plugins."
          }
        />
      );
    }
    case "ready": {
      if (board === undefined) return <Reading />;
      const [droneFeed, firesFeed] = link.feeds;
      return (
        <Stack gap="xs" p="sm" h="100%" style={{ overflowY: "auto" }}>
          {link.stale && (
            <StaleNotice>
              TAK did not answer the last check. This is what was read before.
            </StaleNotice>
          )}
          {link.feeds.map((feed) =>
            feed.state === "no-access" || feed.state === "failed" ? (
              <StaleNotice key={feed.name}>{feedNotice(feed.name, feed.state)}</StaleNotice>
            ) : null,
          )}
          <BoardLists
            board={board}
            drone={droneFeed?.state === "loaded"}
            fires={firesFeed?.state === "loaded"}
            onOpen={setOpened}
          />
          <ItemPanel
            facts={facts}
            history={history}
            setup={setup}
            now={now}
            onClose={() => setOpened(undefined)}
          />
        </Stack>
      );
    }
  }
};
