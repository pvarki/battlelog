import { useState } from "react";
import { mapRoute } from "../routes.tsx";
import { TakWorkspace } from "../tak/TakWorkspace.tsx";
import { parseViewParam } from "../tak/tools.ts";
import { MOBILE_QUERY } from "../viewport.ts";
import { MapHandoff } from "./MapHandoff.tsx";

export const MapPage = () => {
  const { tak, event, at } = mapRoute.useSearch();
  const navigate = mapRoute.useNavigate();
  // Decided on arrival, so narrowing a window never takes the Map away mid-task.
  const [phone] = useState(() => window.matchMedia(MOBILE_QUERY).matches);
  if (phone) return <MapHandoff tak={tak} event={event} at={at} />;
  return (
    <TakWorkspace
      view={parseViewParam(at)}
      selection={{ tak, event }}
      onSelect={(next) => navigate({ search: (prev) => ({ ...prev, ...next }), replace: true })}
    />
  );
};
