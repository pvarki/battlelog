import { MOD } from "../platform.ts";
import { closeDialog, closeMenu, menuItem, openMenu, settle, visible, waitFor } from "./dom.ts";

/**
 * The guides: each step lights up one part of the real screen and explains it
 * in a card beside it. A step without a target, or whose target isn't on
 * screen (a phone, an empty list), shows its card in the middle instead.
 *
 * Bodies stay within about 170 characters, so the card keeps its size from
 * step to step.
 *
 * Five guides: the screen itself (the first visit to a view), edit mode (the
 * first time Edit is pressed), how events work (the first visit to Events),
 * RSS feeds (the first visit to their settings page) and the map (the first
 * visit to Map).
 */
export type GuideId = "basics" | "edit" | "events" | "rss" | "map";

/** Order guides queue in when several want to open at once. */
export const GUIDE_ORDER: readonly GuideId[] = ["basics", "edit", "events", "rss", "map"];

export type Side = "top" | "right" | "bottom" | "left";

export type GuideStep = {
  title: string;
  body: string;
  /** What the step lights up: a selector, or a function for what a selector can't say. */
  target?: string | (() => HTMLElement | undefined);
  /** Where the card sits beside the target. */
  side?: Side;
  /** Puts the screen in the step's state (a menu open, say) before the step shows. */
  enter?: () => Promise<void>;
  /** Undoes `enter`, whichever way the step is left. */
  leave?: () => Promise<void> | void;
};

export type Guide = { id: GuideId; title: string; steps: GuideStep[] };

/** The round book button in the corner, or the Guide button in the map's rail. */
const HELP = '.guide-help-button, [data-tour="help"]';

const SETTINGS = '[aria-label="Settings"]';
const FROM_TEMPLATE = '[aria-label="Add from template"]';
const WIDGET_MENU = '[aria-label^="Widget menu"]';
const FEED_MENU = '[aria-label^="Actions for"]';
const OPEN_MENU = ".mantine-Menu-dropdown";

const basics: Guide = {
  id: "basics",
  title: "Getting started",
  steps: [
    {
      title: "Welcome to BattleLog",
      body: "BattleLog is the shared event log behind your situational picture. This short tour points out the parts of the screen one at a time.",
    },
    {
      title: "Views, Events and Map",
      body: "Views are screens of widgets your unit builds, Events is the whole shared log, and Map is the TAK picture. Each has a guide of its own.",
      target: '[data-tour="pages"]',
      side: "bottom",
    },
    {
      title: "Views",
      body: `Your views; bold names are groups. Click a view to open it. The arrow at the foot hides the panel; ${MOD}+B or Views in the top bar brings it back.`,
      target: 'nav[aria-label="Views"]',
      side: "right",
    },
    {
      title: "Edit",
      body: `One Edit arranges both this view and the views panel: widgets, new views, groups and order (${MOD}+E). The first time, a short guide shows how.`,
      target: '[title^="Toggle edit mode"]',
      side: "bottom",
    },
    {
      title: "Settings",
      body: "The cog beside Edit opens Event rules and RSS Feeds. RSS Feeds has a guide of its own the first time you open it.",
      target: SETTINGS,
      side: "bottom",
    },
    {
      title: "Widget info",
      body: "Every widget has an (i). Hover it for a one-line summary; click it for what you can do with the widget and how it works.",
      target: '[aria-label^="About "]',
      side: "left",
    },
    {
      title: "Live connection",
      body: "The dot by Log shows whether you are connected to the server and seeing up-to-date information. Green: new events appear as they happen.",
      target: '[role="status"][title^="Event stream"]',
      side: "bottom",
    },
    {
      title: "Help",
      body: "The book opens the guide for the page you are on: this tour on a view, the edit guide in edit mode. If you moved it under the cog, it is there.",
      target: () => visible(HELP) ?? visible(SETTINGS),
      side: "left",
    },
  ],
};

const edit: Guide = {
  id: "edit",
  title: "Edit mode",
  steps: [
    {
      title: "Edit mode is on",
      body: "Both this view and the views panel can now be changed. Changes save on their own, and everyone with the view open sees them.",
    },
    {
      title: "Held until Done",
      body: "The banner and frame show that edit mode is on. Widgets still work, but forms, messages, reactions and image saves wait for Done.",
      target: ".view-bar[data-editing]",
      side: "bottom",
    },
    {
      title: "Add widget and Done",
      body: `Add widget places a new widget in the first free spot; Done ends editing. The arrows, or ${MOD}+Z and ${MOD}+Shift+Z, undo and redo layout and settings changes.`,
      target: '[data-tour="edit-toolbar"]',
      side: "bottom",
    },
    {
      title: "Move and resize",
      body: "Drag a widget by its header to move it. Drag its bottom-right corner to resize it.",
      target: ".react-grid-item",
      side: "right",
    },
    {
      title: "Widget menu",
      body: "… opens the widget's menu: Settings (title, data source, columns and so on), Duplicate, Reset size and Delete.",
      target: OPEN_MENU,
      side: "left",
      enter: () => openMenu(WIDGET_MENU),
      leave: () => closeMenu(WIDGET_MENU),
    },
    {
      title: "New views",
      body: "The icons above the list add an empty view, add one from a template, import a file someone shared, manage templates and add a group.",
      target: '[data-tour="view-tools"]',
      side: "right",
    },
    {
      title: "From a template",
      body: "The list shows the ready-made views: some came with BattleLog, others someone in your unit saved. You get your own copy; the template stays as it was.",
      target: ".mantine-Modal-content",
      side: "right",
      enter: async () => {
        visible(FROM_TEMPLATE)?.click();
        await waitFor(() => visible(".mantine-Modal-content input[type=checkbox]"));
        await settle(300);
      },
      leave: closeDialog,
    },
    {
      title: "Arrange views",
      body: "Drag views and groups to reorder them. Double-click a name to rename it; ⋯ holds the rest. The eye hides a view on this device only.",
      target: 'nav[aria-label="Views"]',
      side: "right",
    },
    {
      title: "Help",
      body: "In edit mode the book opens this guide, outside it the screen tour. The arrow beside it moves the book under the cog; the cog brings it back in edit mode.",
      target: () => visible('[data-tour="book"]') ?? visible(SETTINGS),
      side: "left",
    },
  ],
};

const events: Guide = {
  id: "events",
  title: "How events work",
  steps: [
    {
      title: "Everything is an event",
      body: "Forms, notes, lists and tables save entries in the log as events. The whole log of your unit is here, newest first.",
    },
    {
      title: "Search",
      body: "Matches event headers and applies as you type.",
      target: () =>
        visible('[aria-label="Search event headers"]')?.closest<HTMLElement>(
          ".mantine-TextInput-root",
        ) ?? undefined,
      side: "bottom",
    },
    {
      title: "Filters",
      body: "Narrows by type, tags, time, area, source rating or author. Changes apply when you press Apply; the × on a filter chip removes it.",
      target: '[data-tour="event-filters"]',
      side: "bottom",
    },
    {
      title: "Upload images",
      body: "Publishes pictures to the log, each as its own event, with tags and an optional place for the map.",
      target: '[data-tour="upload-images"]',
      side: "bottom",
    },
    {
      title: "The log",
      body: "New events appear here live, without reloading. Click a row to open the full event.",
      target: "main table",
      side: "top",
    },
    {
      title: "Versions",
      body: "Editing an event adds a new version and keeps the earlier ones; “Show all versions of this event” lists them. If two people edit at once, the first save wins.",
      target: "main table tbody tr",
      side: "bottom",
    },
    {
      title: "Help",
      body: "On this page the book opens this guide about events.",
      target: HELP,
      side: "left",
    },
  ],
};

const rss: Guide = {
  id: "rss",
  title: "RSS feeds",
  steps: [
    {
      title: "What is an RSS feed?",
      body: "Many news sites and agencies publish their newest headlines at a fixed web address, an RSS feed. BattleLog follows such feeds and logs the headlines for you.",
    },
    {
      title: "Add a feed",
      body: "Add feed takes the feed's address, often ending in /rss, /feed or .xml; look for the RSS icon on the site. The name is optional: the feed's own title is used.",
      target: '[data-tour="add-feed"]',
      side: "left",
    },
    {
      title: "Headlines become events",
      body: "Enabled feeds are checked every five minutes. Each new headline becomes an rss-news event in the shared log; a new feed starts with its ten newest.",
      target: '[data-tour="feed-polling"]',
      side: "bottom",
    },
    {
      title: "Feed status",
      body: "Each feed shows its address, the last successful pull and any error. Pull now checks the feed at once instead of waiting for the next round.",
      target: "main article",
      side: "bottom",
    },
    {
      title: "Feed menu",
      body: "… opens View events, Edit name, Pause or Resume, and Remove feed. Pausing or removing stops new headlines; those already logged stay.",
      target: OPEN_MENU,
      side: "left",
      enter: () => openMenu(FEED_MENU),
      leave: () => closeMenu(FEED_MENU),
    },
    {
      title: "Headlines on a view",
      body: "View events lists one feed's headlines in Events. To keep them in sight, add an Event feed widget to a view, filtered by the type rss-news.",
      target: () => menuItem("View events"),
      side: "left",
      enter: () => openMenu(FEED_MENU),
      leave: () => closeMenu(FEED_MENU),
    },
    {
      title: "Help",
      body: "On this page the book opens this guide about RSS feeds.",
      target: HELP,
      side: "left",
    },
  ],
};

/**
 * What TAK courses teach first (ATAK and WinTAK alike): your own position and
 * whether it is shared, moving the map, dropping and sharing points, drawing
 * and range & bearing, map layers, chat and contacts, and the emergency
 * alert. The steps follow that order, on BattleLog's own controls.
 */
const map: Guide = {
  id: "map",
  title: "The map",
  steps: [
    {
      title: "Welcome to the map",
      body: "The shared TAK picture: positions, markers and drawings of everyone on the TAK server, ATAK and WinTAK users included. This tour goes through the screen.",
    },
    {
      title: "TAK connection",
      body: "TAK live: connected, and positions and markers move as they change. Any other state means what you see may be out of date.",
      target: ".tak-statusbar .tak-status-chip",
      side: "top",
    },
    {
      title: "Your position",
      body: "Whether others see where you are. Click it to set your position on the map or follow GPS; nothing is shared before you choose.",
      target: ".tak-statusbar-sharing",
      side: "top",
    },
    {
      title: "Locate me",
      body: "Centres the map on you. It only moves your own map: it doesn't share your position.",
      target: ".tak-locate",
      side: "left",
    },
    {
      title: "Moving the map",
      body: "Drag to pan; the wheel or a pinch zooms. Ctrl+drag turns the map, and the compass brings it back north up. 3D tilts it over the terrain.",
      target: ".maplibregl-ctrl-top-right",
      side: "left",
    },
    {
      title: "Search",
      body: "Finds items, callsigns, places and coordinates, and runs commands by name. Press / to start typing.",
      target: ".tak-command-trigger",
      side: "bottom",
    },
    {
      title: "Mark",
      body: "Drops a point: pick a symbol (2525, spot or your favourites) and its affiliation, then click the map. M opens it.",
      target: ".tak-mark",
      side: "bottom",
    },
    {
      title: "Draw",
      body: "Lines, areas, routes and tactical graphics, and the measuring tools: R&B line, distance and area, the laser pointer.",
      target: ".tak-draw-toggle",
      side: "bottom",
    },
    {
      title: "Drafts until sent",
      body: "What you mark or draw waits in My drafts in this browser. Send to… on an item, or Broadcast in Plans, puts it on TAK; a named plan keeps a set apart.",
      target: ".tak-write-target",
      side: "bottom",
    },
    {
      title: "Acting on an item",
      body: "Click a marker or a person for details. Right-click or long-press it for actions: Send to…, Chat, R&B line, Bloodhound, range rings.",
    },
    {
      title: "Overlays",
      body: "Everything on the map, sorted by type and affiliation. The eye shows or hides a group; click an item to find it on the map.",
      target: '.tak-rail-button[data-drawer="items"]',
      side: "right",
    },
    {
      title: "Maps",
      body: "The background map, the layers over it, and offline maps you add for use without a connection.",
      target: '.tak-rail-button[data-drawer="layers"]',
      side: "right",
    },
    {
      title: "Chat and Contacts",
      body: "GeoChat with everyone on TAK, ATAK users too. Contacts lists who is on TAK; pick one to chat with them.",
      target: '.tak-rail-button[data-drawer="chat"]',
      side: "right",
    },
    {
      title: "More tools",
      body: "Data Sync shares mission packages, Updates collects alerts, Plans holds your drafts and Checklists the shared ones. The numbers in their tips are shortcuts.",
      target: ".tak-rail",
      side: "right",
    },
    {
      title: "SOS",
      body: "Alerts everyone on TAK with your position. Choose the kind, then hold the button for 1.5 s, so a slip can't send it; holding again cancels it.",
      target: ".tak-sos",
      side: "left",
    },
    {
      title: "Help",
      body: "Guide in the rail opens this tour again whenever you need it.",
      target: HELP,
      side: "right",
    },
  ],
};

export const GUIDES: Record<GuideId, Guide> = { basics, edit, events, rss, map };
