// Relative module specifiers for generated imports.
//
// Paths are handled as POSIX strings so generation is identical on every
// platform; only `applyGenerated` converts them to a filesystem path.

export function directoryOf(file: string): string {
  const slash = file.lastIndexOf("/");
  return slash === -1 ? "" : file.slice(0, slash);
}

export function joinPath(...parts: string[]): string {
  return parts
    .filter((part) => part !== "")
    .join("/")
    .replaceAll(/\/+/g, "/");
}

/**
 * The import specifier that reaches `toFile` from `fromFile`.
 * `src/services/products/create.service.ts` -> `src/db/planner.generated.ts`
 * becomes `../../../db/planner.generated.ts`.
 */
export function relativeSpecifier(fromFile: string, toFile: string): string {
  const from = directoryOf(fromFile).split("/").filter(Boolean);
  const to = toFile.split("/").filter(Boolean);

  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common++;

  const parts = [...Array.from({ length: from.length - common }, () => ".."), ...to.slice(common)];
  const relative = parts.join("/") || ".";
  return relative.startsWith(".") ? relative : `./${relative}`;
}
