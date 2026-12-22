import type { ReactNode } from "react";
import { useOpendefencePlugins } from "../../opendefence-plugins.ts";
import type { TakTask } from "./uavops.ts";
import { NO_TAK_TASKS, useUavops } from "./useUavops.ts";

type Render = (tasks: readonly TakTask[] | undefined) => ReactNode;

const Live = ({ children }: { children: Render }) => children(useUavops());

/**
 * Gives `children` the UAVOps items from TAK when this deployment has the OpenDefence plugins support on, and none
 * otherwise (also while the server has not said, or could not be asked), so that the view is then as it is without TAK.
 * Undefined means the feeds are still being read.
 */
export const WithUavops = ({ children }: { children: Render }) =>
  useOpendefencePlugins() === true ? <Live>{children}</Live> : children(NO_TAK_TASKS);
