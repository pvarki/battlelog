/** The Data Sync feed the drone plugins use. */
export const DRONE_FEED = "UAV";

/**
 * Which of these feed names is the drone feed: the one named exactly `UAV`, else the single one that
 * reads `UAV` in both its lower-case and its upper-case form (Data Sync lower-cases a name typed in its
 * Create dialog); none when no feed does, or when two could be it.
 */
export const droneFeed = (names: readonly string[]): string | undefined => {
  if (names.includes(DRONE_FEED)) return DRONE_FEED;
  const twins = [...new Set(names)].filter(
    (name) =>
      name.toLowerCase() === DRONE_FEED.toLowerCase() &&
      name.toUpperCase() === DRONE_FEED.toUpperCase(),
  );
  return twins.length === 1 ? twins[0] : undefined;
};
