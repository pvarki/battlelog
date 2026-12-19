import type { WorkerGlobalScopeInterface } from "maplibre-gl";
import { utm } from "../utm.ts";

/** GeoJSON sources are tiled in MapLibre's workers, which need TM35FIN's math there too. */
const zone35 = utm(35, false);

(self as unknown as WorkerGlobalScopeInterface).setProjectionHandler(() => ({
  forward: ([lon, lat]) => zone35.forward([lon as number, lat as number]),
  inverse: ([e, n]) => zone35.inverse([e as number, n as number]),
}));
