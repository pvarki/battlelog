import { ActionIcon, Badge, Button, Text, TextInput, UnstyledButton } from "@mantine/core";
import {
  IconChevronDown,
  IconChevronRight,
  IconHash,
  IconLasso,
  IconPlus,
  IconX,
} from "@tabler/icons-react";
import { type ReactNode, useState } from "react";
import { SectionHeading } from "../../components/SectionHeading.tsx";
import type { TakItem } from "../cot.ts";
import { type Eye, eyeOfAll } from "../overlays.ts";
import { LabelledSwitch } from "./FilterControls.tsx";
import { tagGroups, tagKey, validateTag } from "./hashtags.ts";
import { EyeIcon } from "./MapOverlaysSection.tsx";
import { useStickyTags } from "./tagging.ts";

const EyeButton = ({ label, eye, onClick }: { label: string; eye: Eye; onClick: () => void }) => (
  <ActionIcon
    variant="subtle"
    color="gray"
    size="sm"
    className="tak-om-eye"
    data-eye={eye}
    aria-label={`Show ${label} on the map`}
    aria-pressed={eye === "partial" ? "mixed" : eye === "on"}
    onClick={onClick}
  >
    <EyeIcon eye={eye} />
  </ActionIcon>
);

/**
 * ATAK's Hashtags overlay: every tag in the items' remarks with its count, an
 * eye and its items, and the sticky tags this browser adds to what it creates.
 */
export const HashtagsSection = ({
  items,
  hidden,
  setHidden,
  open,
  onOpen,
  renderItem,
  onSelect,
  onTagOnMap,
}: {
  items: TakItem[];
  /** The Overlay Manager's hidden set; a tag's eye keeps its lower-case tag there. */
  hidden: ReadonlySet<string>;
  setHidden: (hidden: Set<string>) => void;
  open: boolean;
  onOpen: (open: boolean) => void;
  renderItem: (item: TakItem) => ReactNode;
  /** Picks the items together, to send, tag or delete them in one go. */
  onSelect?: (uids: string[]) => void;
  /** Starts the lasso; the selection bar then adds a tag. */
  onTagOnMap?: () => void;
}) => {
  const [sticky, setSticky] = useStickyTags();
  const [tagOpen, setTagOpen] = useState<Record<string, boolean>>({});
  const [draft, setDraft] = useState("");
  const tags = tagGroups(items);
  const stickyKeys = new Set(sticky.filter((s) => s.on).map((s) => tagKey(s.tag)));
  const shownOf = (key: string) => !hidden.has(key);
  const setShown = (keys: string[], shown: boolean) => {
    const next = new Set(hidden);
    for (const key of keys) {
      if (shown) next.delete(key);
      else next.add(key);
    }
    setHidden(next);
  };
  const sectionEye = eyeOfAll(tags.map((t) => shownOf(t.key)));
  const addSticky = () => {
    const tag = validateTag(draft);
    if (!tag) return;
    setSticky((current) => [
      ...current.filter((s) => tagKey(s.tag) !== tagKey(tag)),
      { tag, on: true },
    ]);
    setDraft("");
  };

  return (
    <div className="tak-om-section">
      <div className="tak-group-header">
        <UnstyledButton
          className="tak-group-toggle"
          aria-expanded={open}
          onClick={() => onOpen(!open)}
        >
          {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          <IconHash size={16} />
          <span className="tak-om-section-label">
            Hashtags
            <span className="tak-om-section-detail">
              {tags.length === 1 ? "1 tag" : `${tags.length} tags`} in remarks
            </span>
          </span>
        </UnstyledButton>
        {tags.length > 0 && (
          <EyeButton
            label="Hashtags"
            eye={sectionEye}
            onClick={() =>
              setShown(
                tags.map((t) => t.key),
                sectionEye === "off",
              )
            }
          />
        )}
      </div>
      {open && (
        <div className="tak-hashtags">
          {tags.map((tag) => {
            const tagIsOpen = tagOpen[tag.key] ?? false;
            const shown = shownOf(tag.key);
            return (
              <div key={tag.key} className="tak-hashtag" data-hidden={!shown || undefined}>
                <div className="tak-group-header">
                  <UnstyledButton
                    className="tak-group-toggle"
                    aria-expanded={tagIsOpen}
                    onClick={() => setTagOpen((c) => ({ ...c, [tag.key]: !tagIsOpen }))}
                  >
                    {tagIsOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                    <span className="tak-hashtag-label">{tag.label}</span>
                    <span className="tak-group-count">{tag.items.length}</span>
                  </UnstyledButton>
                  {stickyKeys.has(tag.key) && (
                    <Badge size="xs" variant="light" tt="none" title="Added to what you create">
                      Sticky
                    </Badge>
                  )}
                  {onSelect && (
                    <Button
                      size="compact-xs"
                      variant="subtle"
                      title={`Select the items tagged ${tag.label} to send, tag or delete them together`}
                      onClick={() => onSelect(tag.items.map((i) => i.uid))}
                    >
                      Select
                    </Button>
                  )}
                  <EyeButton
                    label={tag.label}
                    eye={shown ? "on" : "off"}
                    onClick={() => setShown([tag.key], !shown)}
                  />
                </div>
                {tagIsOpen && (
                  <div className="tak-hashtag-items">
                    {tag.items.map((item) => (
                      <div key={item.uid}>{renderItem(item)}</div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          {tags.length === 0 && (
            <Text fz="xs" c="dimmed" px={4}>
              No item has a #tag in its remarks yet.
            </Text>
          )}
          <Button
            size="xs"
            variant="default"
            leftSection={<IconLasso size={14} />}
            disabled={!onTagOnMap}
            title="Lasso items on the map, then Tag in the selection bar"
            onClick={onTagOnMap}
            className="tak-hashtags-lasso"
          >
            Tag items on the map
          </Button>
          <SectionHeading>Sticky tags · this browser</SectionHeading>
          <Text fz="xs" c="dimmed">
            Added to the remarks of everything you create while on.
          </Text>
          {sticky.map((s) => (
            <div key={tagKey(s.tag)} className="tak-sticky-tag">
              <LabelledSwitch
                label={s.tag}
                checked={s.on}
                onChange={(on) =>
                  setSticky((current) =>
                    current.map((c) => (tagKey(c.tag) === tagKey(s.tag) ? { ...c, on } : c)),
                  )
                }
              />
              <ActionIcon
                variant="subtle"
                color="gray"
                size="sm"
                aria-label={`Remove sticky tag ${s.tag}`}
                onClick={() =>
                  setSticky((current) => current.filter((c) => tagKey(c.tag) !== tagKey(s.tag)))
                }
              >
                <IconX size={16} />
              </ActionIcon>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              addSticky();
            }}
          >
            <TextInput
              size="xs"
              placeholder="Add a sticky tag"
              aria-label="Add a sticky tag"
              value={draft}
              onChange={(e) => setDraft(e.currentTarget.value)}
              rightSection={
                <ActionIcon
                  type="submit"
                  variant="subtle"
                  color="gray"
                  size="sm"
                  aria-label="Add sticky tag"
                  disabled={!validateTag(draft)}
                >
                  <IconPlus size={16} />
                </ActionIcon>
              }
            />
          </form>
        </div>
      )}
    </div>
  );
};
