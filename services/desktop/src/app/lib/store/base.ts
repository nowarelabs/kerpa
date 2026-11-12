import {
  Dataset,
  IStore,
  type Auth,
  type Session,
} from "../../../shared/types.ts";
import { emptyDataset } from "../data/index.ts";
import { ChangeEvent, ToastEvent } from "../events/index.ts";
import { AuthQuery, DatasetQuery } from "../queries/index.ts";

let nid = 0;
const newId = (prefix: string): string =>
  `${prefix}_${Date.now().toString(36)}${(nid++).toString(36)}`;

/**
 * Base for a per-store read-model cache.
 *
 * Both the session and the dataset come from the backend API:
 * `authenticate()` reads `auth().session`, and `hydrate()` loads the dataset
 * for that session's store. The store only caches the results and notifies
 * listeners; it owns no authentication or transport state of its own.
 *
 * Routers and pages read the session through `signedIn`, `session` and
 * `can()`, so authorization decisions never need to reach into `Auth` directly.
 */
export class BaseStore extends EventTarget implements IStore {
  private readonly authQuery = new AuthQuery();
  private readonly datasetQuery = new DatasetQuery();
  private authState: Auth | null = null;
  private datasets = new Map<string, Dataset>();
  private hydrated = new Set<string>();
  private hydrating = new Set<string>();

  /**
   * Synchronous view of the cached session, so mutations can read it without
   * awaiting. `authenticate()` (and therefore `hydrate()`) populates it first;
   * it is "" until then and when signed out.
   */
  get storeId(): string {
    return this.authState?.session?.storeId ?? "";
  }

  /** The cached session, or null while signed out / not yet loaded. */
  get session(): Session | null {
    return this.authState?.session ?? null;
  }

  /** True once a session has been loaded. */
  get signedIn(): boolean {
    return this.session !== null;
  }

  /**
   * True when the session grants `action`. A session may grant `"*"` to allow
   * every action; signed-out sessions never can.
   */
  can(action: string): boolean {
    const permissions = this.session?.permissions;
    if (!permissions?.length) return false;
    return permissions.includes("*") || permissions.includes(action);
  }

  /**
   * Read the current authentication state from the backend API and cache it.
   * Cached per-store data is cleared when the session's store changes.
   *
   * @param force - Re-read auth even when it is already cached.
   * @returns true when auth was loaded, false when the backend was unreachable.
   */
  async authenticate(force = false): Promise<boolean> {
    if (this.authState && !force) return true;

    try {
      const auth = await this.authQuery.load();
      if (!auth) return false;

      const previousStoreId = this.storeId;
      this.authState = auth;
      if (this.storeId !== previousStoreId) this.reset();
      return true;
    } catch {
      this.toast("Failed to load authentication state.");
      return false;
    }
  }

  get dataset(): Dataset {
    const sid = this.storeId;
    if (!this.datasets.has(sid)) this.datasets.set(sid, emptyDataset(sid));
    return this.datasets.get(sid)!;
  }

  /** Replace or update a store's read model immutably. */
  applyDataset(dataset: Dataset): void {
    this.datasets.set(dataset.storeId, dataset);
    this.hydrated.add(dataset.storeId);
    this.emit();
  }

  async hydrate(force = false): Promise<boolean> {
    if (!this.authState && !(await this.authenticate())) return false;

    const sid = this.storeId;
    if (!sid) return false;
    if (!force && (this.hydrated.has(sid) || this.hydrating.has(sid))) {
      return this.hydrated.has(sid);
    }

    this.hydrating.add(sid);
    try {
      const dataset = await this.datasetQuery.load(sid);
      if (!dataset) return false;
      if (sid !== this.storeId) return false;
      this.applyDataset(dataset);
      return true;
    } catch {
      this.toast(`Failed to load dataset for store ${sid}.`);
      return false;
    } finally {
      this.hydrating.delete(sid);
    }
  }

  emit(): void {
    this.dispatchEvent(new ChangeEvent());
  }

  toast(message: string): void {
    this.dispatchEvent(new ToastEvent(message));
  }

  nextId(prefix: string): string {
    return newId(prefix);
  }

  /** Clear per-store state when session or store context changes. */
  reset(): void {
    this.datasets.clear();
    this.hydrated.clear();
    this.hydrating.clear();
    this.emit();
  }
}
