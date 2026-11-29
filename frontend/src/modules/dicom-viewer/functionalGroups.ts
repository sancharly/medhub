/** An object as the loader's metadata provider gives it (attribute name to value). */
export type Group = Record<string, unknown>;

/** The first item of a sequence, which the loader gives as an array (or, for one item, the item itself). */
export function firstItem(value: unknown): Group | undefined {
  const item = Array.isArray(value) ? value[0] : value;
  return item && typeof item === "object" ? (item as Group) : undefined;
}

/**
 * The functional groups of an enhanced object that can hold an attribute for the displayed frame
 * (zero-based), in the order they are read: the Shared Functional Groups, then the Per-frame
 * Functional Groups of that frame.
 */
export function groupsFor(dataSet: Group, frameIndex: number): Group[] {
  const perFrame = dataSet.PerFrameFunctionalGroupsSequence;
  const frame = Array.isArray(perFrame)
    ? perFrame[frameIndex]
    : frameIndex === 0
      ? perFrame
      : undefined;
  return [firstItem(dataSet.SharedFunctionalGroupsSequence), firstItem(frame)].filter(
    (group): group is Group => group !== undefined
  );
}
