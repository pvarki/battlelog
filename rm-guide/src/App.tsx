import "./guide.css";
import { type ReactNode, useEffect, useRef, useState } from "react";
import content from "./content.json";

type Language = "en" | "fi" | "sv";
type Step = { title: string; caption: string; alt: string; image: string };
type Chapter = { slug: string; title: string; intro: string; steps: Step[] };
type Meta = {
  callsign?: string | null;
  autoOpenGuides?: boolean;
  onDisableGuides?: () => void;
};
type Props = { data?: Record<string, unknown>; meta?: Meta };

const labels: Record<
  Language,
  {
    intro: string;
    guides: string;
    open: string;
    unavailable: string;
    step: string;
    of: string;
    back: string;
    next: string;
    finish: string;
    close: string;
    enlarge: string;
    disableAutoOpen: string;
  }
> = {
  en: {
    intro: "Open the event log, or choose a short guide to learn the main tasks.",
    guides: "Guides",
    open: "Open BattleLog",
    unavailable: "BattleLog link unavailable",
    step: "Step",
    of: "of",
    back: "Back",
    next: "Next",
    finish: "Finish",
    close: "Close",
    enlarge: "Enlarge screenshot",
    disableAutoOpen: "Do not open guides automatically",
  },
  fi: {
    intro: "Avaa tapahtumaloki tai valitse lyhyt ohje keskeisten toimintojen oppimiseen.",
    guides: "Ohjeet",
    open: "Avaa BattleLog",
    unavailable: "BattleLogin linkki ei ole saatavilla",
    step: "Vaihe",
    of: "/",
    back: "Edellinen",
    next: "Seuraava",
    finish: "Valmis",
    close: "Sulje",
    enlarge: "Suurenna kuvakaappaus",
    disableAutoOpen: "Älä avaa ohjeita automaattisesti",
  },
  sv: {
    intro: "Öppna händelseloggen eller välj en kort guide för de viktigaste uppgifterna.",
    guides: "Guider",
    open: "Öppna BattleLog",
    unavailable: "Länken till BattleLog är inte tillgänglig",
    step: "Steg",
    of: "av",
    back: "Tillbaka",
    next: "Nästa",
    finish: "Klar",
    close: "Stäng",
    enlarge: "Förstora skärmbilden",
    disableAutoOpen: "Öppna inte guider automatiskt",
  },
};

function supportedLanguage(value: string | null): Language | null {
  const code = value?.slice(0, 2).toLowerCase();
  return code === "en" || code === "fi" || code === "sv" ? code : null;
}

function languageFromPage(): Language {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem("language");
  } catch {
    // The host language can still come from the document or browser.
  }
  return (
    supportedLanguage(saved) ??
    supportedLanguage(document.documentElement.lang) ??
    supportedLanguage(navigator.language) ??
    "en"
  );
}

function launchUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

function formatted(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("*") && part.endsWith("*")) {
      return <em key={index}>{part.slice(1, -1)}</em>;
    }
    return part;
  });
}

function hasSeenGuide(key: string): boolean {
  try {
    return localStorage.getItem(key) === "yes";
  } catch {
    return false;
  }
}

export default function BattlelogGuide({ data, meta }: Props) {
  const [language, setLanguage] = useState<Language>(languageFromPage);
  const [activeChapter, setActiveChapter] = useState<number | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [imageEnlarged, setImageEnlarged] = useState(false);
  const guideDialog = useRef<HTMLDialogElement>(null);
  const imageDialog = useRef<HTMLDialogElement>(null);
  const chapters = content[language] as Chapter[];
  const chapter = activeChapter === null ? null : chapters[activeChapter];
  const step = chapter?.steps[stepIndex];
  const words = labels[language];
  const url = launchUrl(data?.url);
  const seenKey = `battlelog-guide-seen:${meta?.callsign ?? "user"}`;

  useEffect(() => {
    if (meta?.autoOpenGuides !== false && !hasSeenGuide(seenKey)) {
      setActiveChapter(0);
    }
  }, [meta?.autoOpenGuides, seenKey]);

  useEffect(() => {
    const dialog = guideDialog.current;
    if (!dialog) return;
    if (activeChapter !== null && !dialog.open) dialog.showModal();
    if (activeChapter === null && dialog.open) dialog.close();
  }, [activeChapter]);

  useEffect(() => {
    const dialog = imageDialog.current;
    if (!dialog) return;
    if (imageEnlarged && !dialog.open) dialog.showModal();
    if (!imageEnlarged && dialog.open) dialog.close();
  }, [imageEnlarged]);

  const closeGuide = () => {
    try {
      localStorage.setItem(seenKey, "yes");
    } catch {
      // Storage is optional; the guide remains available from its card.
    }
    setImageEnlarged(false);
    setActiveChapter(null);
    setStepIndex(0);
  };

  const openGuide = (index: number) => {
    setStepIndex(0);
    setActiveChapter(index);
  };

  const next = () => {
    if (!chapter) return;
    if (stepIndex + 1 === chapter.steps.length) closeGuide();
    else setStepIndex(stepIndex + 1);
  };

  return (
    <div className="bl-guide">
      <header className="bl-guide-header">
        <img src="/ui/bl/battlelog.svg" alt="" className="bl-guide-logo" />
        <div className="bl-guide-heading">
          <h1>BattleLog</h1>
          <p>{words.intro}</p>
        </div>
        {url ? (
          <a className="bl-guide-open" href={url} target="_blank" rel="noopener noreferrer">
            {words.open} ↗
          </a>
        ) : (
          <span className="bl-guide-unavailable">{words.unavailable}</span>
        )}
      </header>

      <div className="bl-guide-toolbar">
        <h2>{words.guides}</h2>
        <select
          aria-label="Language / Kieli / Språk"
          value={language}
          onChange={(event) => setLanguage(event.target.value as Language)}
        >
          <option value="en">English</option>
          <option value="fi">Suomi</option>
          <option value="sv">Svenska</option>
        </select>
      </div>
      <div className="bl-guide-grid">
        {chapters.map((item, index) => (
          <button
            className="bl-guide-card"
            key={item.slug}
            type="button"
            onClick={() => openGuide(index)}
          >
            <span className="bl-guide-card-number">{String(index + 1).padStart(2, "0")}</span>
            <strong>{item.title}</strong>
            <span>{formatted(item.intro)}</span>
            <span className="bl-guide-card-action">
              {words.step} 1 {words.of} {item.steps.length} →
            </span>
          </button>
        ))}
      </div>

      <dialog
        ref={guideDialog}
        className="bl-guide-modal"
        aria-labelledby="bl-guide-modal-title"
        onClose={closeGuide}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeGuide();
        }}
      >
        {chapter && step && (
          <div className="bl-guide-modal-inner">
            <div className="bl-guide-modal-top">
              <div>
                <h2 id="bl-guide-modal-title">{chapter.title}</h2>
                <p>
                  {words.step} {stepIndex + 1} {words.of} {chapter.steps.length}
                </p>
              </div>
              <button
                type="button"
                className="bl-guide-close"
                onClick={closeGuide}
                aria-label={words.close}
              >
                ×
              </button>
            </div>
            <div className="bl-guide-modal-content">
              <button
                type="button"
                className="bl-guide-image-button"
                onClick={() => setImageEnlarged(true)}
                aria-label={words.enlarge}
              >
                <img src={step.image} alt={step.alt} />
              </button>
              <div className="bl-guide-step-copy">
                <h3>{step.title}</h3>
                <p>{formatted(step.caption)}</p>
              </div>
            </div>
            <div className="bl-guide-modal-footer">
              <button
                type="button"
                className="bl-guide-secondary"
                disabled={stepIndex === 0}
                onClick={() => setStepIndex(stepIndex - 1)}
              >
                ← {words.back}
              </button>
              {meta?.onDisableGuides && (
                <button
                  type="button"
                  className="bl-guide-disable"
                  onClick={() => {
                    meta.onDisableGuides?.();
                    closeGuide();
                  }}
                >
                  {words.disableAutoOpen}
                </button>
              )}
              <button type="button" className="bl-guide-primary" onClick={next}>
                {stepIndex + 1 === chapter.steps.length ? words.finish : words.next} →
              </button>
            </div>
            <div className="bl-guide-progress" aria-hidden="true">
              <span style={{ width: `${((stepIndex + 1) / chapter.steps.length) * 100}%` }} />
            </div>
          </div>
        )}
      </dialog>

      <dialog
        ref={imageDialog}
        className="bl-guide-lightbox"
        aria-label={step?.alt ?? words.enlarge}
        onClose={() => setImageEnlarged(false)}
        onClick={(event) => {
          if (event.target === event.currentTarget) setImageEnlarged(false);
        }}
      >
        <button type="button" onClick={() => setImageEnlarged(false)} aria-label={words.close}>
          ×
        </button>
        {step && <img src={step.image} alt={step.alt} />}
      </dialog>
    </div>
  );
}
