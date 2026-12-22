import { useRef, useState } from "react";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import { clockProblem } from "../../server-clock.ts";
import { publish } from "../../tak/commands.ts";
import { useTakSession } from "../../tak/connect.ts";
import { type Sender, takSender, useCallsign } from "../../tak/identity.ts";
import { refreshFeedItem, useMissions } from "../../tak/missions/store.ts";
import { addItem } from "../../tak/missions/writes.ts";
import type { CotEvent } from "../../tak/protocol/cot-event.ts";
import { useTakStatus } from "../../tak/session.ts";
import { FEEDS, findFeed } from "../drone-desk/link.ts";
import type { DeclineReason, UavopsMission } from "../drone-desk/wire/uavops.ts";
import type { TakRequestFacts } from "./uavops.ts";
import {
  type Asker,
  planOf,
  type Step,
  stepWrites,
  takeWrites,
  type Taking,
} from "./uavops-mission.ts";
import { assignWrites, declineWrites, sendWrites, type Write } from "./uavops-write.ts";

/**
 * HQ's and a drone team's writes to TAK for UAVOps requests and missions. Holds the TAK connection while mounted: the items go out over it as the
 * phones' do. `blocked` says why nothing can be written now; with the OpenDefence plugins support off it is "off" and
 * the caller shows nothing.
 */
export const useUavopsWrite = () => {
  useTakSession();
  const plugins = useOpendefencePlugins();
  const { connection } = useTakStatus();
  const callsign = useCallsign();
  const listed = useMissions().missions ?? [];
  const [uav, fires] = FEEDS.map((want) => findFeed(listed, want));
  const sender = callsign ? takSender(callsign) : undefined;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  // State would let a second click through before the next render.
  const running = useRef(false);

  const blocked =
    plugins !== true
      ? "off"
      : connection !== "live"
        ? "TAK ei ole yhteydessä."
        : !sender
          ? "Kutsumerkkiä ei saatu."
          : !uav || !fires
            ? "UAV- tai FIRES-syöte puuttuu TAKista."
            : undefined;

  const run = async (
    build: (sender: Sender, feeds: { uav: string; fires: string }) => Promise<Write[] | string>,
  ): Promise<boolean> => {
    if (blocked || !sender || !uav || !fires || running.current) return false;
    // Phones order an assignment by the `mod` this computer's clock gives, and drop one an hour ahead.
    if (clockProblem()) {
      setMessage("Tietokoneen kello ei täsmää palvelimen kanssa. Korjaa kello ja yritä uudelleen.");
      return false;
    }
    running.current = true;
    setBusy(true);
    setMessage(undefined);
    try {
      const writes = await build(sender, { uav, fires });
      const problem =
        typeof writes === "string"
          ? writes
          : await sendWrites(writes, {
              publish,
              addItem: (feed, uid) => addItem(feed, uid, sender.uid),
              refresh: refreshFeedItem,
            });
      setMessage(problem);
      return problem === undefined;
    } catch (err) {
      setMessage(`Ei lähetetty: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return {
    blocked,
    busy,
    message,
    assign: (request: TakRequestFacts, unit: { id: string; path: string }) =>
      run((s, feeds) => assignWrites(request, unit, s, feeds, Date.now())),
    decline: (request: TakRequestFacts, reason: DeclineReason) =>
      run((s, feeds) => declineWrites(request, reason, s, feeds, Date.now())),
    /** The team takes `request` for its unit: a new Accepted mission `minutes` long, the number after `highest`. */
    take: (
      request: Taking,
      asker: Asker,
      unit: { id: string; path: string },
      minutes: number,
      highest: number,
    ) =>
      run(async (s, feeds) => {
        const now = Date.now();
        const plan = planOf(request, unit, minutes, highest, now);
        return typeof plan === "string" ? plan : takeWrites(plan, asker, s, feeds, now);
      }),
    /** The team moves its mission on: `held` is the copy TAK holds, which the step is written over. */
    step: (
      held: CotEvent,
      mission: UavopsMission,
      step: Step,
      asker: Asker | undefined,
      path?: string,
    ) => run((s, feeds) => stepWrites(held, mission, step, asker, s, feeds, Date.now(), path)),
  };
};
