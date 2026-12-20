import { Text } from "@mantine/core";
import { Activity, type ReactNode, useEffect, useState } from "react";
import { verifiedCallsign } from "../identity.ts";
import { bindPlanAccount, usePlanAccountLocked } from "./plans.ts";

export const PlanAccountGate = ({
  children,
}: {
  children: (callsign: string, canvasKey: number) => ReactNode;
}) => {
  const locked = usePlanAccountLocked();
  const [account, setAccount] = useState<string>();
  const [visible, setVisible] = useState(false);
  const [canvasKey, setCanvasKey] = useState(0);
  const [message, setMessage] = useState("Verifying map account…");
  useEffect(() => {
    let generation = 0;
    const hideWorkspace = () => {
      setVisible(false);
      // Activity preserves React state, but hiding it disposes the MapLibre instance.
      setCanvasKey((key) => key + 1);
    };
    const verify = async (hide: boolean) => {
      const current = ++generation;
      if (hide) hideWorkspace();
      if (document.hidden) return;
      try {
        const cn = await verifiedCallsign();
        if (generation !== current) return;
        if (cn && bindPlanAccount(cn)) {
          setAccount(cn);
          setVisible(true);
        } else {
          bindPlanAccount(null);
          setAccount(undefined);
          setVisible(false);
          setMessage("Map account changed or unavailable. Reload after signing in.");
        }
      } catch {
        if (generation !== current) return;
        hideWorkspace();
        setMessage("Unable to verify your map account. Reconnect to resume.");
      }
    };
    const resume = () => void verify(true);
    resume();
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    document.addEventListener("visibilitychange", resume);
    const interval = window.setInterval(() => void verify(false), 30000);
    return () => {
      generation++;
      window.clearInterval(interval);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, []);
  if (locked) return <Text role="status">Map account changed. Reload after signing in.</Text>;
  return (
    <>
      {!visible && <Text role="status">{message}</Text>}
      {account && (
        <Activity mode={visible ? "visible" : "hidden"}>{children(account, canvasKey)}</Activity>
      )}
    </>
  );
};
