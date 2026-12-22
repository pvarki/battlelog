import "driver.js/dist/driver.css";
import "./tour.css";
import { ActionIcon, Affix, Group, Tooltip } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { IconArrowUp, IconBook } from "@tabler/icons-react";
import { type Driver, driver, type DriveStep } from "driver.js";
import { useEffect } from "react";
import { useIsMobile } from "../viewport.ts";
import { DIM_OPACITY } from "./dim.ts";
import { visible } from "./dom.ts";
import { type Guide, type GuideId, GUIDES, type GuideStep } from "./guides.ts";
import { closeGuide, openGuide, turnOffAutoOpen, useBookInMenu, useGuideState } from "./store.ts";

/*
 * The guides walk through the real screen with Driver.js: the rest of the page
 * dims, the part a step is about stays lit, and a card beside it explains it.
 * The card is styled after the app's Mantine dialogs in tour.css. Which guide
 * opens when lives in store.ts.
 */

const resolve = (target: GuideStep["target"]) =>
  typeof target === "function" ? target() : target ? visible(target) : undefined;

/** Keys the tour itself uses: moving between its buttons, pressing them, Esc and the arrows. */
const TOUR_KEYS = new Set(["Tab", "Enter", " ", "Escape", "ArrowLeft", "ArrowRight"]);

/**
 * While a tour runs, the page's own shortcuts (M for Mark, / for search, the
 * rail's numbers, undo) would change the screen under the card as a click
 * would; they wait until it closes.
 */
const holdShortcuts = (event: KeyboardEvent) => {
  if (TOUR_KEYS.has(event.key)) return;
  event.stopPropagation();
  event.preventDefault();
};

const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The card's extras: which guide and step, a progress line, and on the first step the quiet opt-out. */
const decorate = (
  guide: Guide,
  index: number,
  card: { wrapper: HTMLElement; title: HTMLElement; description: HTMLElement; footer: HTMLElement },
  onSkip: () => void,
) => {
  const step = guide.steps[index];
  // Plain text: the body is never parsed as HTML.
  card.description.textContent = step?.body ?? "";

  const eyebrow = document.createElement("div");
  eyebrow.className = "bl-tour-eyebrow";
  eyebrow.textContent = `${guide.title} · ${index + 1} / ${guide.steps.length}`;
  card.title.before(eyebrow);

  const progress = document.createElement("div");
  progress.className = "bl-tour-progress";
  progress.setAttribute("aria-hidden", "true");
  progress.style.setProperty("--bl-tour-done", `${((index + 1) / guide.steps.length) * 100}%`);
  card.wrapper.prepend(progress);

  if (index === 0) {
    // Easy to miss on purpose: whoever onboards a group can still say "press
    // that". The book button keeps working afterwards.
    const skip = document.createElement("button");
    skip.type = "button";
    skip.className = "bl-tour-skip";
    skip.textContent = "Skip guides";
    skip.title =
      "Close this guide and don't open guides by themselves. The book button still opens them.";
    skip.addEventListener("click", onSkip);
    card.footer.prepend(skip);
  }
};

/** Runs the open guide, if any. Mounted once, in the app shell. */
export const GuideHost = () => {
  const { open } = useGuideState();

  useEffect(() => {
    if (!open) return;
    const guide = GUIDES[open];
    const steps = guide.steps;
    // How the tour ended decides what follows: only the user's own finish or
    // close marks the guide seen and lets the next waiting one open.
    let outcome: "running" | "finished" | "closed" | "silent" = "running";
    let moving = false;
    // The step whose screen state is set up: ahead of the card while a step's `enter` runs.
    let shown = 0;

    const stop = (how: Exclude<typeof outcome, "running">) => {
      if (outcome !== "running") return;
      outcome = how;
      window.removeEventListener("keydown", holdShortcuts, true);
      void steps[shown]?.leave?.();
      tour.destroy();
    };

    const go = async (to: number) => {
      if (moving || outcome !== "running") return;
      if (to >= steps.length) return stop("finished");
      moving = true;
      await steps[shown]?.leave?.();
      shown = Math.max(0, to);
      await steps[shown]?.enter?.();
      moving = false;
      if (outcome === "running") tour.moveTo(shown);
    };

    const skip = () => {
      stop("silent");
      turnOffAutoOpen();
      notifications.show({
        message: "Guides won't open by themselves any more. The book button still opens them.",
        autoClose: 4000,
      });
    };

    const driveSteps: DriveStep[] = steps.map((step, index) => ({
      // A missing target leaves the card in the middle of the screen.
      element: step.target ? () => resolve(step.target) as Element : undefined,
      popover: {
        title: step.title,
        description: step.body,
        side: step.side,
        align: "center",
        showButtons: index === 0 ? ["next", "close"] : ["previous", "next", "close"],
      },
    }));

    const tour: Driver = driver({
      steps: driveSteps,
      animate: !reducedMotion(),
      smoothScroll: !reducedMotion(),
      overlayColor: "#000",
      overlayOpacity: DIM_OPACITY,
      stagePadding: 6,
      stageRadius: 10,
      popoverOffset: 12,
      popoverClass: "bl-tour",
      // The lit part is for looking at: a click on Mark, a rail button or a
      // link would open a palette, a drawer or another page under the card
      // and leave the tour pointing at the wrong place. Steps that need a menu
      // or dialog open open it themselves.
      disableActiveInteraction: true,
      nextBtnText: "Next",
      prevBtnText: "Back",
      doneBtnText: "Finish",
      // Next, Back and the arrow keys, so a step can set the screen up first.
      onNextClick: () => void go((tour.getActiveIndex() ?? 0) + 1),
      onPrevClick: () => void go((tour.getActiveIndex() ?? 0) - 1),
      // Two steps in a row on one element can leave its highlight behind on
      // the way to a third: only the current step's stays.
      onHighlighted: (element) =>
        document
          .querySelectorAll(".driver-active-element")
          .forEach((other) => other !== element && other.classList.remove("driver-active-element")),
      // Esc, the ×, or a click on the dimmed page.
      onDestroyStarted: () => stop("closed"),
      onDestroyed: () => {
        if (outcome === "silent") return;
        closeGuide();
        notifications.show(
          outcome === "finished"
            ? { color: "teal", message: `${guide.title}: done`, autoClose: 3000 }
            : { message: "Guide closed. The book button opens it again.", autoClose: 3000 },
        );
      },
      onPopoverRender: (card, { driver: d }) =>
        decorate(guide, d.getActiveIndex() ?? 0, card, skip),
    });
    // The page under a first visit may still be loading: the first step is a
    // welcome card with nothing to light up, so the tour can start at once.
    window.addEventListener("keydown", holdShortcuts, true);
    tour.drive(0);

    // Another guide took this one's place, or its page was left.
    return () => stop("silent");
  }, [open]);

  return null;
};

/**
 * The book (the Deploy App's "review onboarding" button). Each page points it at
 * its own guide. On a desktop it sits bottom-left, over the empty foot of the views
 * panel or its rail and above the panel's hide/show button there: bottom-right it
 * covered widgets' footer buttons. Phones keep it bottom-right, clear of the text
 * that starts each card. On a view (`movable`)
 * edit mode puts a small arrow beside it that moves it into the Settings menu, out
 * of the way of the widgets. Moved, it leaves nothing in the corner; the menu holds
 * the way back.
 */
export const HelpButton = ({
  guide,
  movable = false,
  editing = false,
}: {
  guide: GuideId;
  movable?: boolean;
  editing?: boolean;
}) => {
  const [inMenu, setInMenu] = useBookInMenu();
  const isMobile = useIsMobile();
  if (movable && inMenu) return null;
  const label = `Guide: ${GUIDES[guide].title}`;
  return (
    <Affix
      position={isMobile ? { bottom: 24, right: 24 } : { bottom: 56, left: 8 }}
      className="screen-only"
      zIndex={150}
    >
      <Group gap="xs" wrap="nowrap" data-tour="book">
        {movable && editing && (
          <Tooltip label="Move the book under Settings" position="top">
            <ActionIcon
              variant="default"
              size={32}
              radius="xl"
              aria-label="Move the book under Settings"
              onClick={() => setInMenu(true)}
            >
              <IconArrowUp size={16} stroke={1.5} />
            </ActionIcon>
          </Tooltip>
        )}
        <ActionIcon
          className="guide-help-button"
          variant="filled"
          size={48}
          radius="xl"
          aria-label={label}
          title={label}
          onClick={() => openGuide(guide)}
        >
          <IconBook size={20} stroke={1.5} />
        </ActionIcon>
      </Group>
    </Affix>
  );
};
