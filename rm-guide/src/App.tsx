import "./guide.css";
import { IconHistory, IconInfoCircle, IconListDetails } from "@tabler/icons-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import content from "./content.json";
import { GuideDialog, LaunchLink } from "./GuideDialog";
import { labels } from "./labels";

type Topic = keyof typeof content.en;
type Props = {
  data?: Record<string, unknown>;
  meta?: {
    callsign?: string | null;
    /** The Deploy App's UI language ("en", "fi", "sv"). */
    language?: string;
    autoOpenGuides?: boolean;
    onDisableGuides?: () => void;
  };
};

const features = [
  { topic: "build-an-event-feed", Icon: IconListDetails },
  { topic: "check-an-events-history", Icon: IconHistory },
] as const;

function gettingStarted(): Topic {
  // Match BattleLog's mobile view (web/src/dashboard/mobile.ts), including landscape phones.
  return window.matchMedia("screen and (max-width: 1023px), screen and (max-height: 479px)").matches
    ? "read-a-view-on-a-phone"
    : "getting-started";
}

type Language = "en" | "fi" | "sv";

/** "fi", "fi-FI" or "sv_SE" → a language the guide and BattleLog have; undefined otherwise. */
function supportedLanguage(tag: string | null | undefined): Language | undefined {
  const primary = tag?.split(/[-_]/)[0]?.toLowerCase();
  return primary === "en" || primary === "fi" || primary === "sv" ? primary : undefined;
}

/** BattleLog's address, carrying the language so it opens in the Deploy App's language. */
function launchUrl(value: unknown, language?: Language): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (language) url.searchParams.set("lang", language);
    return url.href;
  } catch {
    return null;
  }
}

function progress(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function saveProgress(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* The guide also works when storage is disabled. */
  }
}

function Instructions({ data, meta }: Props) {
  const { i18n } = useTranslation();
  // The Deploy App passes its language in meta; older hosts only share their i18n instance.
  const language =
    supportedLanguage(meta?.language) ??
    supportedLanguage(i18n.resolvedLanguage ?? i18n.language) ??
    "en";
  const words = labels[language];
  const chapters = content[language];
  const url = launchUrl(data?.url, language);
  const storageKey = (topic: Topic) => `bl-onboarding:${meta?.callsign ?? "guest"}:${topic}`;
  const [active, setActive] = useState<Topic | null>(() => {
    const initial = gettingStarted();
    return meta?.callsign &&
      meta.autoOpenGuides !== false &&
      progress(storageKey(initial)) !== "done"
      ? initial
      : null;
  });
  const onboarding = active === "getting-started" || active === "read-a-view-on-a-phone";
  const key = active && storageKey(active);
  const saved = key && onboarding ? Number(progress(key)) : 0;

  return (
    <section className="bl-instructions" aria-labelledby="bl-address-title">
      <div className="bl-inner">
        <h1 id="bl-address-title">{words.address}</h1>
        <p>{words.intro}</p>
        <div className="bl-address-row">
          {url && <input readOnly aria-labelledby="bl-address-title" value={url} />}
          <LaunchLink url={url} words={words} />
        </div>
        <h2 className="bl-feature-heading">{words.features}</h2>
        <div className="bl-features">
          {features.map(({ topic, Icon }) => (
            <button key={topic} type="button" onClick={() => setActive(topic)}>
              <Icon size={20} aria-hidden="true" />
              {chapters[topic].title}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        aria-label={words.help}
        title={words.help}
        className="bl-help"
        onClick={() => setActive(gettingStarted())}
      >
        <IconInfoCircle aria-hidden="true" />
      </button>
      {active && (
        <GuideDialog
          key={active}
          chapter={chapters[active]}
          words={words}
          url={url}
          onboarding={onboarding}
          startAt={Number.isSafeInteger(saved) && saved > 0 ? saved : 0}
          onStep={(index) => {
            if (onboarding && key && progress(key) !== "done") saveProgress(key, String(index));
          }}
          onFinish={() => {
            if (onboarding && key) saveProgress(key, "done");
            setActive(null);
          }}
          onClose={() => setActive(null)}
          onDisable={
            meta?.onDisableGuides &&
            (() => {
              meta.onDisableGuides?.();
              setActive(null);
            })
          }
        />
      )}
    </section>
  );
}

export default function BattlelogGuide(props: Props) {
  return <Instructions key={props.meta?.callsign} {...props} />;
}
