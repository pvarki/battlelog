import type { MeApi } from "@server/routes/me/me.routes.ts";
import { hc } from "hono/client";
import { useEffect, useState } from "react";
import { noteServerDate } from "./server-clock.ts";

const meApi = hc<MeApi>("/api/v1");

let cached: Promise<boolean> | undefined;

/**
 * Whether this deployment offers what works with the OpenDefence ATAK plugins, asked of the server
 * once per page; a failed ask is made again by the next caller. The answer's `Date` header is the server's
 * time, which the check of this computer's clock reads.
 */
export const loadOpendefencePlugins = (): Promise<boolean> => {
  cached ??= meApi.me
    .$get()
    .then(async (res) => {
      noteServerDate(res);
      if (!res.ok) throw new Error(`Failed to load the deployment's settings (${res.status})`);
      return (await res.json()).opendefencePlugins;
    })
    .catch((err: unknown) => {
      cached = undefined;
      throw err;
    });
  return cached;
};

/**
 * Whether the views for the OpenDefence ATAK plugins are on in this deployment; undefined until the
 * server has said, null when it couldn't be asked. Anything new waits for a true. After a failed ask the
 * server is asked again whenever the window regains focus, so one failure doesn't hide the views until a reload.
 */
export const useOpendefencePlugins = (): boolean | null | undefined => {
  const [on, setOn] = useState<boolean | null>();
  useEffect(() => {
    let current = true;
    const ask = () =>
      loadOpendefencePlugins().then(
        (value) => current && setOn(value),
        () => current && setOn(null),
      );
    void ask();
    // An answer is kept and a pending ask is shared, so only a failed ask makes this one go to the server.
    window.addEventListener("focus", ask);
    return () => {
      current = false;
      window.removeEventListener("focus", ask);
    };
  }, []);
  return on;
};
