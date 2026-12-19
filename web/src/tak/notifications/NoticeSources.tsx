import { useEffect } from "react";
import { noticeInvitations, setOpenUpdates } from "./store.ts";

/**
 * Feeds the Updates inbox from the Map page's state: feed invitations TAK
 * lists for this client, and where a click on a notice toast leads.
 */
export const NoticeSources = ({
  invitations,
  onOpenUpdates,
}: {
  /** Feeds this client is invited to and doesn't show yet. */
  invitations: string[];
  onOpenUpdates: () => void;
}) => {
  const invited = invitations.join("\n");
  useEffect(() => {
    if (invited) noticeInvitations(invited.split("\n"));
  }, [invited]);
  useEffect(() => {
    setOpenUpdates(onOpenUpdates);
    return () => setOpenUpdates(undefined);
  });
  return null;
};
