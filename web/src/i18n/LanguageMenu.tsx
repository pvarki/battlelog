import { Button, Menu, SegmentedControl, Stack, Text } from "@mantine/core";
import { IconCheck, IconLanguage } from "@tabler/icons-react";
import {
  type Language,
  language,
  LANGUAGE_NAMES,
  LANGUAGES,
  parseLanguage,
  setLanguage,
  t,
} from "./index.ts";

const choose = (lang: Language | undefined) => {
  if (lang && lang !== language) setLanguage(lang);
};

/** Header menu for desktop screens. */
export const LanguageMenu = () => (
  <Menu position="bottom-end">
    <Menu.Target>
      <Button
        variant="subtle"
        color="gray"
        size="compact-sm"
        leftSection={<IconLanguage size={16} stroke={1.5} />}
        aria-label={`${t("language.label")}: ${LANGUAGE_NAMES[language]}`}
        title={t("language.label")}
      >
        {language.toUpperCase()}
      </Button>
    </Menu.Target>
    <Menu.Dropdown>
      {LANGUAGES.map((lang) => (
        <Menu.Item
          key={lang}
          lang={lang}
          rightSection={lang === language ? <IconCheck size={14} stroke={1.5} /> : null}
          onClick={() => choose(lang)}
        >
          {LANGUAGE_NAMES[lang]}
        </Menu.Item>
      ))}
    </Menu.Dropdown>
  </Menu>
);

/** Phone version: the phone header has no room left, so this sits on the home page. */
export const LanguagePicker = () => (
  <Stack gap={4}>
    <Text fz="sm" c="dimmed">
      {t("language.label")}
    </Text>
    <SegmentedControl
      fullWidth
      aria-label={t("language.label")}
      value={language}
      data={LANGUAGES.map((lang) => ({ value: lang, label: LANGUAGE_NAMES[lang] }))}
      onChange={(value) => choose(parseLanguage(value))}
    />
  </Stack>
);
