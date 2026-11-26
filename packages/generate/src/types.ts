/** A file the generator proposes. Paths are project-relative and POSIX. */
export interface GeneratedFile {
  path: string;
  content: string;
  /**
   * `write` replaces the file on every run. `create` writes only when the file
   * is absent, so application-owned code survives regeneration.
   */
  mode?: "write" | "create";
}
