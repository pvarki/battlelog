import { Anchor, AppShell, Box, Group, Text, VisuallyHidden } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconLoader2, IconPlugConnectedX, IconPointFilled } from "@tabler/icons-react";
import {
  createRootRoute,
  createRoute,
  type ErrorComponentProps,
  lazyRouteComponent,
  Link,
  notFound,
  Outlet,
  redirect,
  useNavigate,
  useRouter,
  useRouterState,
} from "@tanstack/react-router";
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { type DashboardResponse, dashboardsApi, rssApi } from "./api.ts";
import { Placeholder } from "./components/Placeholder.tsx";
import { DashboardNav, DashboardRail } from "./dashboard/DashboardNav.tsx";
import { MobileViews } from "./dashboard/MobileViews.tsx";
import { NAV_OPEN_KEY, readHidden } from "./dashboard/nav-prefs.ts";
import { setEditMode, useEditMode } from "./dashboard/panel-state.ts";
import { forgetOpened, recentlyOpened, viewToOpen } from "./dashboard/recent.ts";
import { SettingsMenu, ShowRulesContext } from "./dashboard/SettingsMenu.tsx";
import { validateEventSearch } from "./events/event-filters.ts";
import { CONNECTION_LABEL, useConnectionState } from "./events/live-events.ts";
import { GuideHost } from "./guides/GuideHost.tsx";
import { useAutoGuide } from "./guides/store.ts";
import { DashboardsPage } from "./pages/DashboardsPage.tsx";
import { RssFeedsPage } from "./pages/RssFeedsPage.tsx";
import { RuleManager } from "./rules/RuleManager.tsx";
import { useStoredSetting } from "./stored-setting.ts";
import { TakIndicator } from "./tak/TakIndicator.tsx";
import { MOBILE_QUERY, useIsMobile } from "./viewport.ts";

// The current page renders full-strength; elsewhere links stay dimmed.
const CURRENT = { color: "var(--mantine-color-dark-0)", fontWeight: 600 };
// `current`: for a link whose page lives at other addresses too (Views opens a view at /d/…).
const NavLink = ({
  to,
  current,
  onClick,
  children,
}: {
  to: string;
  current?: boolean;
  onClick?: (e: MouseEvent) => void;
  children: string;
}) => (
  <Anchor
    fz="sm"
    onClick={onClick}
    // Mantine's `c` outranks `style`, so the current colour has to go through it too.
    c={current ? "dark.0" : "dimmed"}
    fw={current ? 600 : undefined}
    renderRoot={(props) => (
      <Link
        to={to}
        activeOptions={{ exact: to === "/" }}
        activeProps={{ style: CURRENT }}
        {...props}
      />
    )}
  >
    {children}
  </Anchor>
);

// Stream health. Quiet when live (a bare dot) and labelled the moment it is
// not: the dangerous failure is a stalled stream that still looks healthy, so
// the indicator has to be present enough that its absence registers. Icon
// differs per state, so colour is never the only carrier.
const STREAM_LOOK = {
  live: { Icon: IconPointFilled, c: "success.4" },
  connecting: { Icon: IconLoader2, c: "warning.4" },
  down: { Icon: IconPlugConnectedX, c: "danger.4" },
} as const;

const ConnectionIndicator = () => {
  const state = useConnectionState();
  const label = CONNECTION_LABEL[state];
  const { Icon, c } = STREAM_LOOK[state];
  const previous = useRef(state);

  // A toast on losing/regaining the stream: on a phone the header shows only
  // a small icon, and even on desktop a stalled live log failing silently is
  // the product's core hazard. Transitions only — the initial connect is not
  // an outage.
  useEffect(() => {
    if (state === "down" && previous.current !== "down") {
      notifications.show({
        color: "danger",
        title: "Event stream down",
        message: "Live updates are not arriving — data shown may be stale.",
        autoClose: 8000,
      });
    } else if (state === "live" && previous.current === "down") {
      notifications.show({ color: "success", message: "Event stream reconnected" });
    }
    previous.current = state;
  }, [state]);

  return (
    <Group gap={4} ml="auto" c={c} title={`Event stream: ${label}`} role="status" wrap="nowrap">
      <Icon size={16} stroke={1.5} />
      {/* Icon-only on phones: a label wraps the 48px header onto the page. */}
      <Text fz="xs" c={state === "live" ? "dark.0" : undefined} visibleFrom="sm">
        {state === "live" ? "Log" : `Log ${label.toLowerCase()}`}
      </Text>
      <VisuallyHidden hiddenFrom="sm">Event stream: {label}</VisuallyHidden>
    </Group>
  );
};

// The views panel hidden: just wide enough for the button that brings it back.
const NAV_RAIL = 44;

// Without `dashboards` (the root loader itself failed) the panel is left out,
// but the header still renders so its nav remains a way out.
const Shell = ({
  dashboards,
  children,
}: {
  dashboards?: DashboardResponse[];
  children: ReactNode;
}) => {
  // Phones already have their own switchers; the panel is a desktop affordance.
  const isMobile = useIsMobile();
  const [navOpen, setNavOpen] = useStoredSetting({ key: NAV_OPEN_KEY, defaultValue: true });
  // Editing a view edits the list too, so the panel comes out for it.
  const editing = useEditMode();
  useEffect(() => {
    if (editing) setNavOpen(true);
  }, [editing, setNavOpen]);
  // The panel belongs to Views: Events and Map are whole-screen workspaces of their own.
  const onView = useRouterState({
    select: (s) => s.location.pathname === "/" || s.location.pathname.startsWith("/d/"),
  });
  // The cog belongs to Views. A view on desktop has it beside its Edit button; up here it
  // is left for where there is no such button: phones and an empty list.
  const viewLoaded = useRouterState({
    select: (s) => s.matches.some((m) => m.routeId === "/d/$dashboardId" && m.status === "success"),
  });
  const settingsOnPage = viewLoaded && !isMobile;
  // Editing is something done to a view: leaving for Events or Map ends it.
  useEffect(() => {
    if (!onView) setEditMode(false);
  }, [onView]);
  const [mobileViewsOpen, setMobileViewsOpen] = useState(false);
  const hasNav = !!dashboards && !isMobile && onView;
  // Only where there is a panel to toggle: registered elsewhere it would still
  // swallow the key (the Map page's own shortcuts, the browser's). And not from
  // an editor that took the key for itself, such as bold in a spreadsheet cell.
  useEffect(() => {
    if (!hasNav) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target instanceof HTMLElement ? e.target : null;
      if (
        e.key.toLowerCase() !== "b" ||
        !(e.metaKey || e.ctrlKey) ||
        e.altKey ||
        e.shiftKey ||
        e.defaultPrevented ||
        target?.closest("input, textarea, select, [contenteditable]")
      )
        return;
      e.preventDefault();
      setNavOpen((open) => !open);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [hasNav, setNavOpen]);
  // First visit to a view on this browser: the screen tour, which points at the
  // views panel. Phones have their one-widget switcher instead, and Events and
  // Map open guides of their own.
  useAutoGuide("basics", hasNav);
  return (
    <RuleManager>
      {(showRules) => (
        <ShowRulesContext value={showRules}>
          <AppShell
            header={{ height: 48 }}
            navbar={{
              width: navOpen ? 260 : NAV_RAIL,
              breakpoint: "sm",
              collapsed: { mobile: true, desktop: !hasNav },
            }}
            padding={0}
          >
            <AppShell.Header>
              <Group h="100%" px="md" gap={isMobile ? "sm" : "lg"} wrap="nowrap">
                <Text fw={700} style={{ letterSpacing: "0.04em" }}>
                  BATTLELOG
                </Text>
                {/* Coming back from Events or Map, Views returns to the view with the panel
              as it was left. With a view already open there is nowhere to go (following
              the link would only reload it), so asking again brings the list up: the
              side panel if hidden, the sheet on a phone. */}
                <Group gap={isMobile ? "sm" : "lg"} wrap="nowrap" data-tour="pages">
                  <NavLink
                    to="/"
                    current={onView}
                    onClick={(e) => {
                      // Without the list (it failed to load) the link is the way to retry it,
                      // and a modified click means "open in a new tab": both follow the link.
                      const plain =
                        e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
                      if (!onView || !dashboards || !plain) return;
                      e.preventDefault();
                      if (isMobile) setMobileViewsOpen(true);
                      else setNavOpen(true);
                    }}
                  >
                    Views
                  </NavLink>
                  <NavLink to="/events">Events</NavLink>
                  {!isMobile && <NavLink to="/map">Map</NavLink>}
                </Group>
                <Group gap="md" ml="auto" wrap="nowrap">
                  {onView && !settingsOnPage && (
                    <SettingsMenu guide={isMobile ? undefined : "basics"} />
                  )}
                  <TakIndicator />
                  <ConnectionIndicator />
                </Group>
              </Group>
            </AppShell.Header>
            {dashboards && !isMobile && (
              // The panel stays mounted while hidden or away on Events and Map, so its
              // folded groups, edit mode, search and open dialogs are there on return.
              // inert: out of sight, its controls would otherwise stay tabbable.
              <AppShell.Navbar aria-label="Views" inert={!hasNav}>
                <Box h="100%" display={navOpen ? undefined : "none"}>
                  <DashboardNav dashboards={dashboards} onCollapse={() => setNavOpen(false)} />
                </Box>
                {/* Hidden, the panel leaves a rail beside the view rather than a button over it. */}
                {!navOpen && (
                  <DashboardRail dashboards={dashboards} onExpand={() => setNavOpen(true)} />
                )}
              </AppShell.Navbar>
            )}
            {isMobile && dashboards && (
              <MobileViews
                dashboards={dashboards}
                opened={mobileViewsOpen}
                onClose={() => setMobileViewsOpen(false)}
              />
            )}
            <AppShell.Main>{children}</AppShell.Main>
            <GuideHost />
          </AppShell>
        </ShowRulesContext>
      )}
    </RuleManager>
  );
};

const RootLayout = () => (
  <Shell dashboards={rootRoute.useLoaderData()}>
    <Outlet />
  </Shell>
);

/**
 * Every route's failure screen. Loaders throw on a bad response, so this is
 * where a network blip on the most ordinary navigation lands — it renders
 * inside the layout, so the header nav stays available as a way out.
 */
const RouteError = ({ error, reset }: ErrorComponentProps) => {
  const router = useRouter();
  const detail = error instanceof Error && error.message ? error.message : "Something went wrong.";
  return (
    <Placeholder
      title="Couldn't load this"
      detail={detail}
      action={{
        label: "Try again",
        onClick: () => {
          reset();
          void router.invalidate();
        },
      }}
    />
  );
};

const RouteNotFound = () => {
  const navigate = useNavigate();
  return (
    <Placeholder
      title="Nothing here"
      detail="That address doesn't match anything — the view may have been deleted."
      action={{ label: "Views", onClick: () => void navigate({ to: "/" }) }}
    />
  );
};

export const routerDefaults = {
  defaultErrorComponent: RouteError,
  defaultNotFoundComponent: RouteNotFound,
};

// Offline fallback for the route loaders: the last successful dashboards list,
// one localStorage key. A handful of small JSON docs overwritten on every
// successful load, so no eviction. Saves stay online-only; editing a stale
// copy after reconnect lands in the existing 409 version-conflict path.
const DASHBOARDS_CACHE_KEY = "battlelog.dashboards";

const cacheDashboards = (dashboards: DashboardResponse[]) => {
  try {
    localStorage.setItem(DASHBOARDS_CACHE_KEY, JSON.stringify(dashboards));
  } catch {
    // storage denied — offline reloads just fail as before
  }
};

const cachedDashboards = (): DashboardResponse[] | undefined => {
  try {
    const raw = localStorage.getItem(DASHBOARDS_CACHE_KEY);
    return raw ? (JSON.parse(raw) as DashboardResponse[]) : undefined;
  } catch {
    return undefined;
  }
};

// The list lives on the root so the side panel has it on every page, and one
// router.invalidate() after a create/rename/delete refreshes panel and page alike.
const loadDashboards = async (): Promise<DashboardResponse[]> => {
  try {
    const res = await dashboardsApi.dashboards.$get();
    if (!res.ok) throw new Error(`Failed to load views (${res.status})`);
    const dashboards = await res.json();
    cacheDashboards(dashboards);
    return dashboards;
  } catch (err) {
    // fetch rejects transport failures as TypeError (offline): last-known
    // copy. A server that answered with an error still gets the error
    // screen — cached data must not dress a 500 up as a fresh load.
    if (err instanceof TypeError) return cachedDashboards() ?? Promise.reject(err);
    throw err;
  }
};

const rootRoute = createRootRoute({
  loader: loadDashboards,
  component: RootLayout,
  // Neither RootLayout nor the root loader has a parent to catch it.
  errorComponent: (props) => (
    <Shell>
      <RouteError {...props} />
    </Shell>
  ),
});

export const dashboardsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  // Its own fetch rather than the root's copy: that one is only refreshed by
  // invalidate(), and a view someone else deleted since would be opened as a 404.
  loader: async () => {
    const views = (await loadDashboards()).filter((d) => !d.isTemplate);
    // A hidden view is opened only when there is nothing else to open.
    const hidden = readHidden();
    const shown = views.filter((d) => !hidden.includes(d.id));
    const target = viewToOpen(shown, recentlyOpened()) ?? viewToOpen(views, recentlyOpened());
    if (target) {
      throw redirect({ to: "/d/$dashboardId", params: { dashboardId: target.id }, replace: true });
    }
  },
  component: DashboardsPage,
});

// `event`: the event a widget selected (a feed row click) for others to act on,
// e.g. a form loading it for editing. Malformed values degrade to none.
// The dashboard's selection, which widgets follow: a log event, or a TAK item by uid.
const dashboardSearchSchema = z.object({
  event: z.string().uuid().optional().catch(undefined),
  tak: z.string().min(1).max(200).optional().catch(undefined),
});

export const dashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/d/$dashboardId",
  validateSearch: (search: unknown) => dashboardSearchSchema.parse(search),
  loader: async ({ params }) => {
    try {
      const res = await dashboardsApi.dashboards[":dashboardId"].$get({
        param: { dashboardId: params.dashboardId },
      });
      // A stale link to a deleted dashboard is the likeliest failure on this
      // route, and it deserves the not-found screen rather than a status code.
      if (res.status === 404) {
        forgetOpened(params.dashboardId);
        throw notFound();
      }
      if (!res.ok) throw new Error(`Failed to load view (${res.status})`);
      return await res.json();
    } catch (err) {
      // fetch rejects transport failures as TypeError (offline): last-known
      // copy. Server-answered errors (403/500, and the 404 above) fall
      // through to their usual screens instead of a stale render.
      if (err instanceof TypeError) {
        const dashboard = cachedDashboards()?.find((d) => d.id === params.dashboardId);
        if (dashboard) return dashboard;
      }
      throw err;
    }
  },
  component: lazyRouteComponent(() => import("./pages/DashboardPage.tsx"), "DashboardPage"),
});

export const eventExplorerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/events",
  validateSearch: validateEventSearch,
  component: lazyRouteComponent(() => import("./pages/EventExplorerPage.tsx"), "EventExplorerPage"),
});

// What "Open in Map" carries over: the selection and the view (`lng,lat,zoom[,bearing]`).
const mapSearchSchema = z.object({
  tak: z.string().min(1).max(200).optional().catch(undefined),
  event: z.string().uuid().optional().catch(undefined),
  at: z.string().max(80).optional().catch(undefined),
});

export const mapRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/map",
  validateSearch: (search: unknown) => mapSearchSchema.parse(search),
  // Desktop only. A phone gets a shared link's spot (MapPage); with nothing shared, Views.
  // ("stay" is a selection changing the address on the Map itself.)
  beforeLoad: ({ cause, search }) => {
    const shared = search.tak || search.event || search.at;
    if (cause !== "stay" && !shared && window.matchMedia(MOBILE_QUERY).matches) {
      throw redirect({ to: "/", replace: true });
    }
  },
  component: lazyRouteComponent(() => import("./pages/MapPage.tsx"), "MapPage"),
});

const rssFeedsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/settings/rss-feeds",
  loader: async () => {
    const res = await rssApi.$get();
    if (!res.ok) throw new Error("Could not load RSS feeds.");
    return res.json();
  },
  component: RssFeedsPage,
});

export const routeTree = rootRoute.addChildren([
  dashboardsRoute,
  dashboardRoute,
  eventExplorerRoute,
  mapRoute,
  rssFeedsRoute,
]);
