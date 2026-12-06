import {
  IconChevronLeft,
  IconChevronRight,
  IconExternalLink,
  IconEyeOff,
  IconX,
} from "@tabler/icons-react";
import { useEffect, useRef, useState } from "react";
import type { Labels } from "./labels";

type Step = { title: string; caption: string; alt?: string; image?: string };
export type Chapter = { title: string; intro: string; steps: Step[] };

export function LaunchLink({ url, words }: { url: string | null; words: Labels }) {
  return url ? (
    <a className="bl-open" href={url} target="_blank" rel="noopener noreferrer">
      {words.open}
      <IconExternalLink size={16} aria-hidden="true" />
    </a>
  ) : (
    <span role="status">{words.unavailable}</span>
  );
}

// Captions from the screenshot guides use Markdown emphasis for controls and guide titles.
function caption(text: string) {
  return text.split(/(\*\*[^*]+\*\*|\*[^*]+\*)/).map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**"))
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>;
    return part;
  });
}

interface GuideProps {
  chapter: Chapter;
  words: Labels;
  onboarding: boolean;
  url: string | null;
  startAt: number;
  onStep: (index: number) => void;
  onClose: () => void;
  onFinish: () => void;
  onDisable?: () => void;
}

export function GuideDialog({
  chapter,
  words,
  onboarding,
  url,
  startAt,
  onStep,
  onClose,
  onFinish,
  onDisable,
}: GuideProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const lightbox = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const steps: Step[] = onboarding
    ? [{ title: words.open, caption: words.start }, ...chapter.steps]
    : chapter.steps;
  const [index, setIndex] = useState(Math.min(startAt, steps.length - 1));
  const step = steps[index];
  const last = index === steps.length - 1;

  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
  }, []);

  function move(to: number) {
    setIndex(to);
    onStep(to);
    body.current?.scrollTo(0, 0);
  }

  return (
    <dialog ref={dialog} className="bl-dialog" aria-labelledby="bl-guide-title" onClose={onClose}>
      <div className="bl-dialog-layout">
        <header>
          <div>
            <h2 id="bl-guide-title">{onboarding ? words.help : chapter.title}</h2>
            <p aria-live="polite">
              {words.step} {index + 1} / {steps.length}
            </p>
          </div>
          <button
            type="button"
            className="bl-icon"
            aria-label={words.close}
            onClick={() => dialog.current?.close()}
          >
            <IconX aria-hidden="true" />
          </button>
        </header>
        <div className="bl-dialog-body" ref={body}>
          {step.image && (
            <button
              className="bl-screenshot"
              type="button"
              aria-label={words.enlarge}
              onClick={() => lightbox.current?.showModal()}
            >
              <img src={step.image} alt={step.alt} />
            </button>
          )}
          <h3>{step.title}</h3>
          {index === 0 && !onboarding && <p>{caption(chapter.intro)}</p>}
          <p>{caption(step.caption)}</p>
          {onboarding && index === 0 && <LaunchLink url={url} words={words} />}
        </div>
        <footer>
          <button
            type="button"
            className="bl-back"
            disabled={index === 0}
            onClick={() => move(index - 1)}
          >
            <IconChevronLeft size={16} aria-hidden="true" />
            {words.back}
          </button>
          <button
            type="button"
            className="bl-next"
            onClick={() => (last ? onFinish() : move(index + 1))}
          >
            {last ? words.finish : words.next}
            <IconChevronRight size={16} aria-hidden="true" />
          </button>
        </footer>
        {onboarding && index === 0 && onDisable && (
          <button type="button" className="bl-disable" onClick={onDisable}>
            <IconEyeOff size={16} aria-hidden="true" />
            {words.disable}
          </button>
        )}
        <div className="bl-progress" aria-hidden="true">
          <span style={{ width: `${((index + 1) / steps.length) * 100}%` }} />
        </div>
      </div>
      {step.image && (
        <dialog
          className="bl-lightbox"
          ref={lightbox}
          aria-label={words.enlarge}
          onClose={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            className="bl-icon"
            aria-label={words.close}
            onClick={() => lightbox.current?.close()}
          >
            <IconX aria-hidden="true" />
          </button>
          <img src={step.image} alt={step.alt} />
        </dialog>
      )}
    </dialog>
  );
}
