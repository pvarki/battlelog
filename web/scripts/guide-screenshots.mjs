/**
 * Regenerates the guide pictures in web/public/guide/, in the Deploy App's
 * onboarding style (react-rasenmaeher-ui-v3): each step is a screenshot of a
 * demo view, blurred and darkened except the part the step is about, which
 * stays sharp with a glow and a mouse pointer on it. The first picture of a
 * guide is a title card. Steps follow src/guides/guides.ts.
 *
 * It writes a demo view and demo events, so run it against a throwaway
 * database, never a real one. It refuses a server with views of its own.
 *
 *   docker compose exec -T db createdb -U postgres battlelog_guide
 *   pnpm -C web build
 *   export DATABASE_URL=postgres://postgres:postgres@localhost:5432/battlelog_guide # pragma: allowlist secret
 *   (cd server && pnpm db:migrate && PORT=3100 pnpm exec tsx src/index.ts)
 *   CHROME_PATH=/usr/bin/google-chrome node web/scripts/guide-screenshots.mjs
 *
 * Use the port your compose file publishes Postgres on if it is not 5432.
 * BASE_URL defaults to http://localhost:3100. Without CHROME_PATH, Playwright's
 * "chrome" channel is used.
 */
/* global document, Image -- page.evaluate callbacks run in the browser */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const BASE = process.env.BASE_URL ?? "http://localhost:3100";
const OUT = fileURLToPath(new URL("../public/guide/", import.meta.url));
const DEMO_VIEW = "Päivystäjä (demo)";
// Empty views beside the demo one, so the views panel has a group and a list to show.
const OTHER_VIEWS = ["Esikunta/Huolto", "Esikunta/Tilannekuva", "Viestiliikenne"];
// Pictures are 1920×1080 of the app at 160% browser zoom: at 100% the text is
// too small to read once the guide's dialog shrinks the picture.
const PICTURE = { width: 1920, height: 1080 };
const BROWSER_ZOOM = 1.6;
const VIEWPORT = {
  width: Math.round(PICTURE.width / BROWSER_ZOOM),
  height: Math.round(PICTURE.height / BROWSER_ZOOM),
};
const GLOW = "rgba(138, 187, 255, 0.55)"; // the theme's accent (#8abbff)
const ICON = readFileSync(new URL("../public/icons/icon-512.png", import.meta.url)).toString(
  "base64",
);

const api = async (method, path, body) => {
  const res = await fetch(`${BASE}/api/v1${path}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.json();
};

const minutesAgo = (m) => new Date(Date.now() - m * 60_000).toISOString();
const minutesAhead = (m) => new Date(Date.now() + m * 60_000).toISOString();

const seed = async () => {
  const views = await api("GET", "/dashboards");
  const own = views.filter(
    (d) => !d.isTemplate && d.name !== DEMO_VIEW && !OTHER_VIEWS.includes(d.name),
  );
  if (own.length > 0) {
    throw new Error(`${BASE} has views of its own (${own.length}): use a throwaway database`);
  }
  for (const name of OTHER_VIEWS) {
    if (!views.some((d) => d.name === name))
      await api("POST", "/dashboards", { name, widgets: [] });
  }
  const existing = views.find((d) => d.name === DEMO_VIEW);
  if (existing) return existing.id;

  const reports = [
    ["Partio 2 lähti tehtävään", ["partio"], "B", "2", 170],
    ["Huoltokuljetus perillä, 2 ajoneuvoa", ["huolto"], "A", "1", 150],
    ["Havainto: drooni lännessä, korkeus n. 100 m", ["ilma", "havainto"], "C", "3", 120],
    ["Viestiyhteys 3. joukkueeseen katkesi", ["viesti"], "B", "2", 95],
    ["Viestiyhteys palautettu", ["viesti"], "A", "1", 80],
    ["Ilmahälytys päättyi", ["ilma"], "A", "1", 55],
    ["Partio 2 palasi, ei muutoksia", ["partio"], "B", "2", 30],
    ["Vuoronvaihto klo 18 vahvistettu", ["vuoro"], "A", "1", 12],
  ];
  for (const [header, tags, rel, cred, ago] of reports) {
    await api("POST", "/events", {
      header,
      type: "form-report",
      tags,
      admiraltyReliability: rel,
      admiraltyAccuracy: cred,
      eventTime: minutesAgo(ago),
    });
  }
  // One edited report, so the versions step has a history to show.
  const edited = await api("POST", "/events", {
    header: "Tie 3 suljettu",
    type: "form-report",
    tags: ["liikenne"],
    eventTime: minutesAgo(40),
  });
  await api("PATCH", `/events/${edited.eventId}`, {
    header: "Tie 3 suljettu klo 20 asti",
  });

  const note = await api("POST", "/events", {
    header: "Vuoronvaihto",
    type: "note",
    data: {
      text: "Vuoronvaihto klo 18.\n\nAvoinna:\n- 3. joukkueen viestiyhteys seurannassa\n- Tie 3 suljettu klo 20 asti\n- Huoltokuljetus seuraavaksi klo 21",
    },
  });
  const todo = await api("POST", "/events", {
    header: "Todo 1/3",
    type: "todo",
    data: {
      items: [
        { id: "t1", text: "Tarkista viestiyhteydet", done: true },
        { id: "t2", text: "Päivitä tilannekuva", done: false },
        { id: "t3", text: "Raportoi esikunnalle klo 20", done: false },
      ],
    },
  });
  const schedule = await api("POST", "/events", {
    header: "Schedule 2 timers",
    type: "schedule",
    data: {
      timers: [
        { id: "s1", label: "Tilannekatsaus", target: minutesAhead(25) },
        { id: "s2", label: "Vuoronvaihto", target: minutesAhead(95) },
      ],
    },
  });

  const id = () => crypto.randomUUID();
  const widgets = [
    {
      type: "feed",
      layout: { x: 0, y: 0, w: 20, h: 13 },
      config: {
        title: "Päiväkirja",
        types: ["form-report"],
        rows: 12,
        columns: ["time", "header", "tags"],
      },
    },
    {
      type: "form",
      layout: { x: 20, y: 0, w: 10, h: 13 },
      config: {
        title: "Lisää päiväkirjaan",
        reportType: "report",
        fields: [
          { id: id(), kind: "event", field: "header", label: "Mitä tapahtui", required: true },
          { id: id(), kind: "event", field: "eventTime", label: "Aika" },
          { id: id(), kind: "event", field: "tags" },
          { id: id(), kind: "data", input: "textarea", label: "Lisätiedot", options: [] },
        ],
      },
    },
    { type: "clock", layout: { x: 30, y: 0, w: 18, h: 5 }, config: {} },
    {
      type: "schedule",
      layout: { x: 30, y: 5, w: 18, h: 8 },
      config: { title: "Taistelurytmi", eventId: schedule.eventId },
    },
    {
      type: "note",
      layout: { x: 0, y: 13, w: 20, h: 11 },
      config: { title: "Vuoronvaihto", eventId: note.eventId },
    },
    {
      type: "todo",
      layout: { x: 20, y: 13, w: 28, h: 11 },
      config: { title: "Tehtävät", eventId: todo.eventId },
    },
  ].map((w) => ({ id: id(), ...w }));
  const view = await api("POST", "/dashboards", { name: DEMO_VIEW, widgets });
  return view.id;
};

/** Union of the boxes of `locators`, padded. */
const boxOf = async (locators, pad = 6) => {
  const boxes = [];
  for (const l of locators) {
    const b = await l.boundingBox();
    if (!b) throw new Error(`not on screen: ${l}`);
    boxes.push(b);
  }
  const x = Math.min(...boxes.map((b) => b.x)) - pad;
  const y = Math.min(...boxes.map((b) => b.y)) - pad;
  const r = Math.max(...boxes.map((b) => b.x + b.width)) + pad;
  const btm = Math.max(...boxes.map((b) => b.y + b.height)) + pad;
  return { x, y, width: r - x, height: btm - y };
};

const settle = (page, ms = 800) => page.waitForTimeout(ms);

/**
 * Draws a picture on a blank page's canvas: the screenshot blurred and
 * darkened, then either the focus box sharp with a glow and a pointer, or a
 * title card. Returns JPEG bytes.
 */
const compose = async (composer, png, { box, pointer, title }) => {
  const dataUrl = await composer.evaluate(
    async ({ shot, icon, box, pointer, title, glow, size, viewport }) => {
      const load = (src) =>
        new Promise((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = reject;
          img.src = src;
        });
      const screen = await load(`data:image/png;base64,${shot}`);
      // Picture pixels per CSS pixel.
      const zoom = size.width / viewport.width;
      const canvas = document.createElement("canvas");
      canvas.width = size.width;
      canvas.height = size.height;
      const ctx = canvas.getContext("2d");
      // Overdraw past the edges so the blur doesn't fade them to transparent.
      ctx.filter = `blur(${title ? 14 : 7 * zoom}px) brightness(${title ? 0.35 : 0.5})`;
      ctx.drawImage(screen, -30, -30, size.width + 60, size.height + 60);
      ctx.filter = "none";

      const roundRect = (x, y, w, h, r) => {
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, r);
      };

      if (title) {
        const iconImg = await load(`data:image/png;base64,${icon}`);
        const s = 150;
        ctx.font = "700 76px 'Inter Variable', Inter, sans-serif";
        const textW = ctx.measureText(title).width;
        const gap = 32;
        const x0 = (size.width - (s + gap + textW)) / 2;
        const y0 = (size.height - s) / 2;
        const halo = ctx.createRadialGradient(
          size.width / 2,
          size.height / 2,
          0,
          size.width / 2,
          size.height / 2,
          420,
        );
        halo.addColorStop(0, "rgba(57, 68, 148, 0.45)");
        halo.addColorStop(1, "rgba(57, 68, 148, 0)");
        ctx.fillStyle = halo;
        ctx.fillRect(0, 0, size.width, size.height);
        // The icon file has square corners; the app shows it rounded.
        ctx.save();
        roundRect(x0, y0, s, s, s * 0.2);
        ctx.clip();
        ctx.drawImage(iconImg, x0, y0, s, s);
        ctx.restore();
        ctx.fillStyle = "#f6f7f9";
        ctx.textBaseline = "middle";
        ctx.fillText(title, x0 + s + gap, size.height / 2 + 4);
        return canvas.toDataURL("image/jpeg", 0.88);
      }

      // The focus box in picture pixels.
      const b = {
        x: box.x * zoom,
        y: box.y * zoom,
        w: box.width * zoom,
        h: box.height * zoom,
      };
      const radius = 12 * zoom;

      // The sharp part, lifted off the blur by a glow.
      ctx.save();
      ctx.shadowColor = glow;
      ctx.shadowBlur = 56;
      roundRect(b.x, b.y, b.w, b.h, radius);
      ctx.fillStyle = "#111418";
      ctx.fill();
      ctx.restore();
      ctx.save();
      roundRect(b.x, b.y, b.w, b.h, radius);
      ctx.clip();
      ctx.drawImage(screen, 0, 0, size.width, size.height);
      ctx.restore();

      // Mouse pointer, tip on the target.
      const tipX = b.x + b.w * pointer.x;
      const tipY = b.y + b.h * pointer.y;
      const k = 2.8;
      const arrow = [
        [0, 0],
        [0, 17],
        [4.2, 13.2],
        [7, 19.6],
        [9.6, 18.5],
        [6.9, 12.2],
        [12.2, 12.2],
      ];
      ctx.save();
      ctx.translate(tipX, tipY);
      ctx.beginPath();
      arrow.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
      ctx.closePath();
      ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
      ctx.shadowBlur = 12;
      ctx.shadowOffsetY = 4;
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.lineJoin = "round";
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#111418";
      ctx.stroke();
      ctx.restore();
      return canvas.toDataURL("image/jpeg", 0.88);
    },
    {
      shot: png.toString("base64"),
      icon: ICON,
      box,
      pointer,
      title,
      glow: GLOW,
      size: PICTURE,
      viewport: VIEWPORT,
    },
  );
  return Buffer.from(dataUrl.split(",")[1], "base64");
};

const save = (name, jpeg) => {
  writeFileSync(`${OUT}${name}.jpg`, jpeg);
  console.log(`  ${name}.jpg`);
};

/**
 * Shoots one step: `prepare` (optional) puts the page in the step's state and
 * returns the focus box; the pointer lands at `pointer` (fractions of the box).
 * `reset` undoes `prepare`.
 */
const step = async (
  page,
  composer,
  name,
  { box, prepare, reset, pointer = { x: 0.6, y: 0.6 } },
) => {
  // `prepare` returns the box, or { box, pointer } when the pointer has to
  // land on something only it can find.
  const prepared = prepare ? await prepare() : { box };
  const focus = prepared.box ?? prepared;
  const png = await page.screenshot({ type: "png" });
  save(name, await compose(composer, png, { box: focus, pointer: prepared.pointer ?? pointer }));
  if (reset) await reset();
};

const titleCard = async (page, composer, name, title) =>
  save(name, await compose(composer, await page.screenshot({ type: "png" }), { title }));

// The RSS guide's feed, with a few headlines of its own so its pictures show
// events even if the real feed cannot be reached from where this runs.
const DEMO_FEED = { url: "https://yle.fi/rss/uutiset/tuoreimmat", name: "Yle Uutiset" };

const seedRss = async () => {
  const feeds = await api("GET", "/rss-feeds");
  if (feeds.some((f) => f.url === DEMO_FEED.url)) return;
  const feed = await api("POST", "/rss-feeds", DEMO_FEED);
  const headlines = [
    ["Myrskyvaroitus annettu Pohjanlahdelle", 25],
    ["Junaliikenteessä häiriöitä pääradalla", 70],
    ["Sähkökatkoja Itä-Suomessa", 140],
  ];
  for (const [header, ago] of headlines) {
    await api("POST", "/events", {
      header,
      type: "rss-news",
      tags: [`rss-feed:${feed.id}`],
      eventTime: minutesAgo(ago),
      data: { feedId: feed.id, feedTitle: DEMO_FEED.name, feedUrl: DEMO_FEED.url },
    });
  }
};

const main = async () => {
  mkdirSync(OUT, { recursive: true });
  const viewId = await seed();
  await seedRss();
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" },
  );
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: BROWSER_ZOOM,
    locale: "fi-FI",
  });
  // The guides would open over the screens they are pictures of.
  await context.addInitScript(() => localStorage.setItem("battlelog.guides.autoOpen", "off"));
  const page = await context.newPage();
  // A blank page draws the pictures; the app page stays as it is.
  const composer = await context.newPage();
  await composer.goto(`${BASE}/icons/icon-192.png`);
  await composer.evaluate(() => document.fonts.load("700 76px 'Inter Variable'"));
  await page.bringToFront();

  const escape = async () => {
    await page.keyboard.press("Escape");
    await settle(page, 300);
  };

  console.log("basics");
  // The live stream keeps the network busy: wait for content, not idle.
  await page.goto(`${BASE}/d/${viewId}`, { waitUntil: "load" });
  await page.getByPlaceholder("Write a note…").waitFor();
  await settle(page, 1500);
  // Inputs keep hidden popovers of their own: pick the (i) one by its content.
  const infoPopover = page
    .locator(".mantine-Popover-dropdown")
    .filter({ hasText: "What you can do" });
  const info = page.getByRole("button", { name: "About Event feed" });
  const templateDialog = page.getByRole("dialog", { name: "New view from template" });
  await titleCard(page, composer, "basics-0", "BattleLog");
  const panel = page.locator(".mantine-AppShell-navbar");
  const viewsMenu = page.getByRole("button", { name: "Views menu" });
  // The fraction of `box` where `target`'s point (fx, fy) lies: a pointer on one control.
  const pointerAt = (box, target, fx = 0.5, fy = 0.5) => ({
    x: (target.x + target.width * fx - box.x) / box.width,
    y: (target.y + target.height * fy - box.y) / box.height,
  });
  await step(page, composer, "basics-1", {
    prepare: async () => {
      const box = await boxOf([panel], -2);
      // On the open view's row, past the end of its name.
      const row = await panel.getByRole("link", { name: DEMO_VIEW }).boundingBox();
      return { box, pointer: pointerAt(box, row, 0.75, 0.5) };
    },
  });
  await step(page, composer, "basics-2", {
    box: await boxOf([viewsMenu]),
    // High in the box: the button sits at the foot of the screen, and the arrow hangs below its tip.
    pointer: { x: 0.7, y: 0.1 },
  });
  await step(page, composer, "basics-3", {
    prepare: async () => {
      await viewsMenu.click();
      const menu = page.locator(".mantine-Menu-dropdown");
      const item = page.getByRole("menuitem", { name: "From template" });
      await item.waitFor();
      // Hovered, so the item is highlighted as it is under a real pointer.
      await item.hover();
      await settle(page, 300);
      const box = await boxOf([viewsMenu, menu], 6);
      // At the item's far end, so the arrow covers no text.
      return { box, pointer: pointerAt(box, await item.boundingBox(), 0.95, 0.4) };
    },
    reset: escape,
  });
  await step(page, composer, "basics-4", {
    prepare: async () => {
      await viewsMenu.click();
      await page.getByRole("menuitem", { name: "From template" }).click();
      await templateDialog.getByRole("radio").first().waitFor();
      await settle(page, 400);
      return boxOf([templateDialog], 2);
    },
    reset: escape,
    // Beside the list, not over a template's name.
    pointer: { x: 0.1, y: 0.42 },
  });
  // The panel's own edit mode: one view starred, pointer on its star.
  const doneEditingViews = page.getByRole("button", { name: "Done editing views" });
  await step(page, composer, "basics-5", {
    prepare: async () => {
      await viewsMenu.click();
      await page.getByRole("menuitem", { name: "Edit view list" }).click();
      await doneEditingViews.waitFor();
      await panel.getByRole("button", { name: "Add to favorites" }).last().click();
      const star = panel.getByRole("button", { name: "Remove from favorites" });
      await star.waitFor();
      // Off the row, so no hover state is in the picture.
      await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
      await settle(page, 300);
      const box = await boxOf([panel], -2);
      // On the star's lower edge, so the arrow leaves it in view.
      return { box, pointer: pointerAt(box, await star.boundingBox(), 0.7, 0.85) };
    },
    reset: async () => {
      await panel.getByRole("button", { name: "Remove from favorites" }).click();
      await doneEditingViews.click();
      await settle(page, 300);
    },
  });
  const editView = page.getByRole("button", { name: "Edit", exact: true });
  await step(page, composer, "basics-6", {
    box: await boxOf([editView]),
  });
  await step(page, composer, "basics-7", {
    prepare: async () => {
      await info.click();
      await infoPopover.waitFor();
      await settle(page, 300);
      return boxOf([info, infoPopover], 8);
    },
    reset: escape,
    pointer: { x: 0.93, y: 0.05 },
  });
  await step(page, composer, "basics-8", {
    box: await boxOf([page.locator('[role="status"][title^="Event stream"]')], 12),
    pointer: { x: 0.5, y: 0.55 },
  });
  await step(page, composer, "basics-9", {
    box: await boxOf([page.getByRole("button", { name: "Guide: Getting started" })]),
    pointer: { x: 0.5, y: 0.55 },
  });

  console.log("edit");
  await editView.click();
  await settle(page);
  const viewDone = page.getByRole("button", { name: "Done", exact: true });
  const menuButton = page.getByRole("button", { name: "Widget menu" }).first();
  await titleCard(page, composer, "edit-0", "Edit mode");
  await step(page, composer, "edit-1", {
    box: await boxOf([page.getByRole("button", { name: "Add widget" }), viewDone]),
    pointer: { x: 0.3, y: 0.6 },
  });
  await step(page, composer, "edit-2", {
    // The whole widget, pointer on the grip in its bottom-right corner.
    box: await boxOf([page.locator(".react-grid-item").first()], 4),
    pointer: { x: 0.985, y: 0.975 },
  });
  await step(page, composer, "edit-3", {
    prepare: async () => {
      await menuButton.click();
      await page.locator(".mantine-Menu-dropdown").waitFor();
      await settle(page, 300);
      return boxOf([menuButton, page.locator(".mantine-Menu-dropdown")], 4);
    },
    reset: escape,
    pointer: { x: 0.8, y: 0.12 },
  });
  await step(page, composer, "edit-4", {
    box: await boxOf([page.getByRole("button", { name: "Guide: Edit mode" })]),
    pointer: { x: 0.5, y: 0.55 },
  });
  await viewDone.click();

  console.log("events");
  await page.goto(`${BASE}/events`, { waitUntil: "load" });
  await page.getByRole("cell", { name: "Tie 3 suljettu klo 20 asti" }).waitFor();
  await settle(page, 1200);
  await titleCard(page, composer, "events-0", "Events");
  await step(page, composer, "events-1", {
    box: await boxOf([page.getByLabel("Search event headers")]),
    pointer: { x: 0.3, y: 0.6 },
  });
  await step(page, composer, "events-2", {
    box: await boxOf([page.getByRole("button", { name: /^Filters/ })]),
    pointer: { x: 0.4, y: 0.6 },
  });
  await step(page, composer, "events-3", {
    box: await boxOf([page.locator("table").first()], 2),
    pointer: { x: 0.3, y: 0.12 },
  });
  await step(page, composer, "events-5", {
    box: await boxOf([page.getByRole("button", { name: "Guide: How events work" })]),
    pointer: { x: 0.5, y: 0.55 },
  });
  // Versions: the edited event's history, as its detail's button shows it.
  await page.getByRole("cell", { name: "Tie 3 suljettu klo 20 asti" }).click();
  await page.getByRole("button", { name: "Show all versions of this event" }).click();
  await page.getByRole("cell", { name: "Tie 3 suljettu", exact: true }).waitFor();
  await settle(page, 800);
  await step(page, composer, "events-4", {
    box: await boxOf([page.locator("table").first()], 2),
    pointer: { x: 0.3, y: 0.75 },
  });

  console.log("rss");
  await page.goto(`${BASE}/settings/rss-feeds`, { waitUntil: "load" });
  const feedCard = page.getByRole("article").first();
  await feedCard.waitFor();
  await settle(page, 1200);
  const feedMenu = feedCard.getByRole("button", { name: /^Actions for/ });
  await titleCard(page, composer, "rss-0", "RSS feeds");
  await step(page, composer, "rss-1", {
    prepare: async () => {
      await page.getByRole("button", { name: "Add feed" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await settle(page, 300);
      return boxOf([dialog], 2);
    },
    reset: escape,
    pointer: { x: 0.3, y: 0.45 },
  });
  await step(page, composer, "rss-2", {
    box: await boxOf([page.getByText("Enabled feeds are checked every five minutes.")]),
    pointer: { x: 0.5, y: 0.6 },
  });
  await step(page, composer, "rss-3", {
    box: await boxOf([feedCard], 4),
    // On Pull now.
    pointer: { x: 0.86, y: 0.35 },
  });
  await step(page, composer, "rss-4", {
    prepare: async () => {
      await feedMenu.click();
      const menu = page.locator(".mantine-Menu-dropdown");
      await menu.waitFor();
      await settle(page, 300);
      return boxOf([feedMenu, menu], 4);
    },
    reset: escape,
    pointer: { x: 0.8, y: 0.12 },
  });
  await step(page, composer, "rss-6", {
    box: await boxOf([page.getByRole("button", { name: "Guide: RSS feeds" })]),
    pointer: { x: 0.5, y: 0.55 },
  });
  // View events: the feed's own headlines in Event Explorer.
  await feedMenu.click();
  await page.getByRole("menuitem", { name: "View events" }).click();
  await page.getByRole("cell", { name: "Myrskyvaroitus annettu Pohjanlahdelle" }).waitFor();
  await settle(page, 1200);
  await step(page, composer, "rss-5", {
    box: await boxOf([page.locator("table").first()], 2),
    pointer: { x: 0.3, y: 0.12 },
  });

  await browser.close();
};

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
