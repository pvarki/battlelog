import { createElement, Fragment, type ReactNode } from "react";
import { en, type Messages } from "./en.ts";
import { fi } from "./fi.ts";
import { sv } from "./sv.ts";

export const LANGUAGES = ["en", "fi", "sv"] as const;
export type Language = (typeof LANGUAGES)[number];
export type MessageKey = keyof Messages;
export type MessageParams = Record<string, string | number>;

export const CATALOGS: Record<Language, Messages> = { en, fi, sv };

/** Each language in its own name, so anyone can find theirs. */
export const LANGUAGE_NAMES: Record<Language, string> = {
  en: "English",
  fi: "Suomi",
  sv: "Svenska",
};

// Dates and numbers for Finnish deployments: day-first English, Finland Swedish.
const INTL_LOCALES: Record<Language, string> = { en: "en-GB", fi: "fi-FI", sv: "sv-FI" };

/** Query parameter the Deploy App's BattleLog link carries its language in. */
export const LANGUAGE_PARAM = "lang";
const COOKIE = "battlelog.lang";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

/** The supported language of a tag such as `fi`, `fi-FI` or `sv_SE`. */
export const parseLanguage = (tag: string | null | undefined): Language | undefined => {
  const primary = tag?.trim().toLowerCase().split(/[-_]/)[0];
  return LANGUAGES.find((lang) => lang === primary);
};

/** Deploy App link first, then the saved choice, then the browser's languages. */
export const pickLanguage = (sources: {
  param?: string | null;
  cookie?: string;
  browser?: readonly string[];
}): Language =>
  parseLanguage(sources.param) ??
  parseLanguage(sources.cookie) ??
  sources.browser?.map(parseLanguage).find((lang) => lang !== undefined) ??
  "en";

const readCookie = (): string | undefined => {
  const prefix = `${COOKIE}=`;
  return document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length);
};

const writeCookie = (lang: Language) => {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${COOKIE}=${lang}; Path=/; Max-Age=${COOKIE_MAX_AGE}; SameSite=Lax${secure}`;
};

// Runs at import, before the router reads the URL and before any string is built.
const detect = (): Language => {
  if (typeof document === "undefined") return "en";
  const url = new URL(location.href);
  const param = url.searchParams.get(LANGUAGE_PARAM);
  const lang = pickLanguage({ param, cookie: readCookie(), browser: navigator.languages });
  if (param !== null) {
    if (parseLanguage(param)) writeCookie(lang);
    url.searchParams.delete(LANGUAGE_PARAM);
    history.replaceState(history.state, "", url);
  }
  document.documentElement.lang = lang;
  return lang;
};

/** The UI language. Fixed for the page's life: switching reloads the page. */
export const language: Language = detect();

/** Locale for `Intl` date and number formats in the UI language. */
export const intlLocale = INTL_LOCALES[language];

/** Saves the choice for later visits, then reloads so every string is rebuilt. */
export const setLanguage = (lang: Language) => {
  writeCookie(lang);
  location.reload();
};

const pluralRules = new Map<Language, Intl.PluralRules>();
const pluralOf = (lang: Language, count: unknown): "one" | "other" => {
  let rules = pluralRules.get(lang);
  if (!rules) pluralRules.set(lang, (rules = new Intl.PluralRules(INTL_LOCALES[lang])));
  return rules.select(Number(count)) === "one" ? "one" : "other";
};

/** A message in `lang`; `{name}` takes `params.name`, plural messages pick by `params.count`. */
export const translate = (lang: Language, key: MessageKey, params?: MessageParams): string => {
  const entry = CATALOGS[lang][key];
  const text = typeof entry === "string" ? entry : entry[pluralOf(lang, params?.count)];
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in params ? String(params[name]) : match,
  );
};

/** A message in the UI language. */
export const t = (key: MessageKey, params?: MessageParams): string =>
  translate(language, key, params);

/** Like `t`, but placeholders may hold markup, such as a link or `<code>`. */
export const tx = (key: MessageKey, parts: Record<string, ReactNode>): ReactNode[] =>
  t(key)
    .split(/\{(\w+)\}/)
    .map((chunk, i) => (i % 2 === 1 ? createElement(Fragment, { key: i }, parts[chunk]) : chunk));
