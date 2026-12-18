// Workspace-scoped Durable Object identities.
//
// A browser-generated workspace token is isolation, not authentication. Every
// object name is `<workspace>:<logical-id>` so two browsers do not share a
// dataset, while the logical id stored inside the object stays clean.

export class Workspace {
  static readonly fallback = "demo";

  /** Keeps `[A-Za-z0-9_-]`, bounded to 64 characters. */
  static sanitize(raw: string | null | undefined, fallback = Workspace.fallback): string {
    let cleaned = "";
    for (const character of String(raw ?? "")) {
      const code = character.charCodeAt(0);
      const allowed =
        (code >= 48 && code <= 57) ||
        (code >= 65 && code <= 90) ||
        (code >= 97 && code <= 122) ||
        character === "-" ||
        character === "_";
      if (allowed) cleaned += character;
      if (cleaned.length >= 64) break;
    }
    return cleaned || fallback;
  }

  /** Reads the workspace token from a request URL. */
  static fromUrl(url: URL | string, parameter = "workspace"): string {
    const parsed = typeof url === "string" ? new URL(url) : url;
    return Workspace.sanitize(parsed.searchParams.get(parameter));
  }

  /** The Durable Object name for a logical identity inside a workspace. */
  static key(workspace: string, identity: string): string {
    return `${workspace}:${identity}`;
  }

  /** The logical identity stored inside an object, after the final colon. */
  static logicalName(idName: string | null | undefined): string {
    const name = idName ?? "";
    const separator = name.lastIndexOf(":");
    return separator >= 0 ? name.slice(separator + 1) : name;
  }
}
