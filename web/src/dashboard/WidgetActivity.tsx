import {
  Activity,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useState,
} from "react";
import type { DocStatus } from "./useEventDocument.ts";

const WidgetActivityContext = createContext<{
  active: boolean;
  setPending: (pending: boolean) => void;
} | null>(null);

// Hiding a React Activity tears down effects, including document autosave.
// Leave only dirty widgets running until their save and config callback finish.
export const WidgetActivity = ({
  active,
  keepMounted,
  children,
}: {
  active: boolean;
  keepMounted?: boolean;
  children: ReactNode;
}) => {
  const [pending, setPending] = useState(false);
  if (!keepMounted && !active && !pending) return null;
  return (
    <WidgetActivityContext value={{ active, setPending }}>
      <Activity mode={active || pending ? "visible" : "hidden"}>{children}</Activity>
    </WidgetActivityContext>
  );
};

export const useDocumentActivity = (status: DocStatus, flush: () => void) => {
  const activity = useContext(WidgetActivityContext);
  const setPending = activity?.setPending;
  const busy = status === "waiting" || status === "saving" || status === "error";
  useLayoutEffect(() => {
    if (!busy || !setPending) return;
    setPending(true);
    return () => setPending(false);
  }, [busy, setPending]);
  const flushOnSwitch = useEffectEvent(flush);
  useEffect(() => {
    if (activity?.active === false && status === "waiting") flushOnSwitch();
  }, [activity?.active, status]);
};
