// @kerpa/session
//
// Session lifecycle for a Kerpa client: persisted sign-in, one gateway, an
// optional normalized directory, and expiry that is checked from data rather
// than trusted from a timer.
//
// Every behaviour is a class, one per file. A session is plain data, because it
// crosses the RPC boundary and is persisted as an opaque token.

export { Directory } from "./Directory.js";
export { LocalStorageVault } from "./LocalStorageVault.js";
export { CookieVault } from "./CookieVault.js";
export { MemoryVault } from "./MemoryVault.js";
export { SessionClock } from "./SessionClock.js";
export { SessionError } from "./SessionError.js";
export { SessionExpiry } from "./SessionExpiry.js";
export { SessionManager, type SessionManagerOptions } from "./SessionManager.js";
export type {
  DirectoryOptions,
  EntityKey,
  SessionData,
  SessionGateway,
  SessionVault,
  SignInResult,
} from "./types.js";
