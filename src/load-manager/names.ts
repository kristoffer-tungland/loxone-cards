/**
 * Loads are often named with a shared prefix ("Load lock car", "Load lock
 * water heater"). Dropping the words all names share keeps the rows short.
 */
export function stripCommonPrefix(names: string[]): string[] {
  if (names.length < 2) return names;
  const split = names.map((name) => name.split(/\s+/));
  let common = 0;
  while (
    split.every((words) => words.length > common + 1) &&
    split.every((words) => words[common].toLowerCase() === split[0][common].toLowerCase())
  ) {
    common += 1;
  }
  if (common === 0) return names;
  return split.map((words) => {
    const rest = words.slice(common).join(" ");
    return rest.charAt(0).toUpperCase() + rest.slice(1);
  });
}
