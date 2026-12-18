import { useLocalStorage, type UseStorageOptions } from "@mantine/hooks";

const kind = (value: unknown) =>
  value === null ? "null" : Array.isArray(value) ? "array" : typeof value;

/**
 * A stored value that isn't JSON, or is of another kind than the default (an
 * object where a list belongs, from a bad settings file or an old version),
 * reads as the default instead of breaking whatever reads it.
 * ponytail: checks the top-level kind only; a per-setting schema if nested shapes start breaking.
 */
export const readLike = <T>(raw: string | undefined, fallback: T): T => {
  if (raw === undefined) return fallback;
  try {
    const value: unknown = JSON.parse(raw);
    return fallback == null || kind(value) === kind(fallback) ? (value as T) : fallback;
  } catch {
    return fallback;
  }
};

/**
 * `useLocalStorage` for a setting, falling back to its default when the stored value doesn't fit.
 * Read on the first render: Mantine's default (read in an effect, for SSR) renders the default
 * first, so a component that keeps it in state or writes it back loses the stored value.
 */
export const useStoredSetting = <T>(options: UseStorageOptions<T> & { defaultValue: T }) =>
  useLocalStorage<T>({
    getInitialValueInEffect: false,
    ...options,
    deserialize: (raw) => readLike(raw, options.defaultValue),
  });
