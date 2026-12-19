import {
  ActionIcon,
  Affix,
  Box,
  Button,
  Drawer,
  Group,
  Loader,
  Modal,
  Progress,
  Stack,
  Text,
  Title,
  UnstyledButton,
  VisuallyHidden,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import {
  IconBook,
  IconChevronLeft,
  IconChevronRight,
  IconPhotoOff,
  IconX,
} from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { t } from "../i18n/index.ts";
import { useIsMobile } from "../viewport.ts";
import { DisableGuidesButton } from "./DisableGuidesButton.tsx";
import { type Guide, type GuideId, GUIDES } from "./guides.ts";
import { closeGuide, openGuide, useGuideState } from "./store.ts";

/*
 * Ported from the Deploy App's onboarding guide (react-rasenmaeher-ui-v3,
 * components/OnboardingGuide.tsx): the same step dialog, picture handling,
 * Back/Next footer, progress bar and help button, on Mantine instead of
 * shadcn/Tailwind. Which guide opens when lives in store.ts.
 */

const imageUrl = (file: string) => `/guide/${file}`;

// Pictures already fetched, so stepping back and forth doesn't flash a spinner.
const imageCache = new Map<string, { loaded: boolean; error: boolean }>();

const preloadImage = (src: string): Promise<void> => {
  if (imageCache.has(src)) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      imageCache.set(src, { loaded: true, error: false });
      resolve();
    };
    img.onerror = () => {
      imageCache.set(src, { loaded: true, error: true });
      resolve();
    };
    img.src = src;
  });
};

const GuideContent = ({
  guide,
  onFinish,
  onEnlargedChange,
}: {
  guide: Guide;
  onFinish: () => void;
  /** The guide's dialog must not close on the Escape that closes the picture. */
  onEnlargedChange: (enlarged: boolean) => void;
}) => {
  const [currentStep, setCurrentStep] = useState(0);
  const [imageEnlarged, setEnlargedState] = useState(false);
  const setImageEnlarged = (enlarged: boolean) => {
    setEnlargedState(enlarged);
    onEnlargedChange(enlarged);
  };
  const step = guide.steps[currentStep];
  const src = step ? imageUrl(step.image) : "";
  const cached = imageCache.get(src);
  const [imageLoading, setImageLoading] = useState(!cached);
  const [imageError, setImageError] = useState(cached?.error ?? false);

  // Preload every picture of the guide when it opens.
  useEffect(() => {
    void Promise.all(guide.steps.map((s) => preloadImage(imageUrl(s.image))));
  }, [guide]);

  if (!step) return null;
  const last = currentStep === guide.steps.length - 1;
  const progress = ((currentStep + 1) / guide.steps.length) * 100;

  const goTo = (index: number) => {
    const next = guide.steps[index];
    if (!next) return;
    const nextCached = imageCache.get(imageUrl(next.image));
    setCurrentStep(index);
    setImageLoading(!nextCached);
    setImageError(nextCached?.error ?? false);
  };

  const handleComplete = () => (last ? onFinish() : goTo(currentStep + 1));

  // Spacing is the Deploy App's dialog in Mantine terms: 24px gaps, the step
  // scrolling inside 16px (24px from sm up) of padding, then a 16px-padded
  // footer, the progress bar and the opt-out, 16px apart. Only the step
  // scrolls, so Back and Next stay on screen at any browser zoom.
  return (
    <Stack gap={16} style={{ flex: 1, minHeight: 0 }}>
      <Stack gap={24} p={{ base: 16, sm: 24 }} style={{ overflowY: "auto", flex: 1, minHeight: 0 }}>
        <Stack gap={8}>
          <Title order={2} fz="xl">
            {step.title}
          </Title>
          <Text fz="xs" c="dimmed">
            {t("guide.stepOf", {
              guide: guide.title,
              step: currentStep + 1,
              total: guide.steps.length,
            })}
          </Text>
        </Stack>

        <UnstyledButton
          className={imageError || imageLoading ? undefined : "guide-image"}
          onClick={() => !imageError && !imageLoading && setImageEnlarged(true)}
          aria-label={imageError ? undefined : t("guides.guideHost.clickToEnlarge")}
          tabIndex={-1}
          style={{
            position: "relative",
            aspectRatio: "16 / 9",
            width: "100%",
            overflow: "hidden",
            flexShrink: 0,
            borderRadius: "var(--mantine-radius-md)",
            border: "1px solid var(--mantine-color-dark-4)",
            boxShadow: "var(--mantine-shadow-md)",
            cursor: imageError || imageLoading ? "default" : "pointer",
          }}
        >
          {imageLoading && !imageError && (
            <Stack
              align="center"
              justify="center"
              h="100%"
              bg="var(--mantine-color-dark-8)"
              pos="absolute"
              inset={0}
            >
              <Loader size="md" />
            </Stack>
          )}
          {imageError ? (
            <Stack align="center" justify="center" h="100%" gap="sm" c="dimmed" bg="dark.6">
              <IconPhotoOff size={48} stroke={1.5} />
              <Text fz="sm" fw={500}>
                {t("guides.guideHost.imageNotAvailable")}
              </Text>
            </Stack>
          ) : (
            <>
              <img
                key={src}
                src={src}
                alt={step.title}
                style={{
                  width: "100%",
                  height: "100%",
                  objectFit: "contain",
                  display: imageLoading ? "none" : "block",
                }}
                onLoad={() => {
                  setImageLoading(false);
                  imageCache.set(src, { loaded: true, error: false });
                }}
                onError={() => {
                  setImageError(true);
                  setImageLoading(false);
                  imageCache.set(src, { loaded: true, error: true });
                }}
              />
              {!imageLoading && (
                <span className="guide-enlarge-hint" aria-hidden>
                  {t("guides.guideHost.clickToEnlarge")}
                </span>
              )}
            </>
          )}
        </UnstyledButton>

        {/* Room for two lines whatever the step, so the dialog doesn't change
            height as you page through. */}
        <Text fz="xs" c="dimmed" lh={1.625} mih="3.25em">
          {step.body}
        </Text>
      </Stack>

      <Group
        grow
        gap={12}
        p={16}
        style={{ flexShrink: 0, borderTop: "1px solid var(--mantine-color-dark-4)" }}
      >
        <Button
          variant="default"
          h={48}
          leftSection={<IconChevronLeft size={16} />}
          disabled={currentStep === 0}
          onClick={() => goTo(currentStep - 1)}
        >
          {t("guides.guideHost.back")}
        </Button>
        <Button
          variant="light"
          h={48}
          rightSection={<IconChevronRight size={16} />}
          onClick={handleComplete}
          data-autofocus
        >
          {last ? t("guides.guideHost.finish") : t("guides.guideHost.next")}
        </Button>
      </Group>

      <Progress value={progress} size={8} radius="xl" style={{ flexShrink: 0 }} />

      {/* On every step, not just the first: the dialog keeps one height. */}
      <Box px={16} style={{ flexShrink: 0 }}>
        <DisableGuidesButton />
      </Box>

      {/* Fullscreen, without a header: a titled modal kept an empty bar above
          the picture and pushed its bottom off the screen. */}
      <Modal.Root opened={imageEnlarged} onClose={() => setImageEnlarged(false)} fullScreen>
        <Modal.Overlay backgroundOpacity={0.95} color="#000" />
        <Modal.Content bg="transparent" aria-label={step.title}>
          <Modal.Body p={0} h="100%">
            <ActionIcon
              variant="subtle"
              color="gray"
              size="lg"
              aria-label={t("common.close")}
              onClick={() => setImageEnlarged(false)}
              pos="fixed"
              top={16}
              right={16}
              style={{ zIndex: 1 }}
            >
              <IconX size={20} stroke={1.5} />
            </ActionIcon>
            <Box
              onClick={() => setImageEnlarged(false)}
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                height: "100dvh",
                cursor: "zoom-out",
              }}
            >
              <img
                src={src}
                alt={step.title}
                style={{
                  maxWidth: "90vw",
                  maxHeight: "90dvh",
                  objectFit: "contain",
                  borderRadius: "var(--mantine-radius-md)",
                }}
              />
            </Box>
          </Modal.Body>
        </Modal.Content>
      </Modal.Root>
    </Stack>
  );
};

/** Renders the guide on screen, if any. Mounted once, in the app shell. */
export const GuideHost = () => {
  const { open } = useGuideState();
  const isMobile = useIsMobile();
  // Every open Mantine modal closes on Escape, the guide's included.
  const [pictureOpen, setPictureOpen] = useState(false);
  const guide = open ? GUIDES[open] : null;

  const onClose = () => {
    setPictureOpen(false);
    closeGuide();
    notifications.show({
      message: t("guides.guideHost.guideClosedTheBookButton"),
      autoClose: 3000,
    });
  };
  const onFinish = () => {
    setPictureOpen(false);
    closeGuide();
    notifications.show({
      color: "teal",
      message: `${guide?.title ?? "Guide"}: done`,
      autoClose: 3000,
    });
  };

  // Keyed so each guide starts at its first step.
  const content = guide && (
    <GuideContent
      key={guide.id}
      guide={guide}
      onFinish={onFinish}
      onEnlargedChange={setPictureOpen}
    />
  );
  const label = <VisuallyHidden>{guide?.title ?? t("guides.guideHost.guide")}</VisuallyHidden>;
  // The title is for screen readers only, so the header shrinks to the close
  // button floating in the corner, as in the Deploy App's dialog.
  const header = {
    position: "absolute",
    top: 16,
    right: 16,
    minHeight: 0,
    padding: 0,
    background: "transparent",
    zIndex: 2,
  } as const;
  // The body fills the dialog and hands its height to the step, which scrolls.
  const body = {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    padding: 0,
  } as const;

  if (isMobile) {
    return (
      <Drawer
        opened={!!guide}
        onClose={onClose}
        closeOnEscape={!pictureOpen}
        position="bottom"
        size="auto"
        title={label}
        padding={0}
        styles={{
          header,
          content: { display: "flex", flexDirection: "column", maxHeight: "95dvh" },
          body: { ...body, paddingBottom: 16 },
        }}
      >
        {content}
      </Drawer>
    );
  }
  return (
    <Modal
      opened={!!guide}
      onClose={onClose}
      closeOnEscape={!pictureOpen}
      size={672}
      centered
      padding={0}
      title={label}
      styles={{
        header,
        content: {
          display: "flex",
          flexDirection: "column",
          maxHeight: "90dvh",
          overflow: "hidden",
          padding: 24,
        },
        body,
      }}
    >
      {content}
    </Modal>
  );
};

/**
 * The round help button in the bottom-right corner (the Deploy App's "review
 * onboarding" button). Each page points it at its own guide.
 */
export const HelpButton = ({ guide }: { guide: GuideId }) => {
  const label = `Guide: ${GUIDES[guide].title}`;
  return (
    <Affix position={{ bottom: 24, right: 24 }} className="screen-only" zIndex={150}>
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
    </Affix>
  );
};
