// The auth directory: users, roles, stores and role permissions.
//
// A directory is a read model over the application's own tables. `@kerpa/auth`
// does not assume a schema; it accepts a `DirectorySource` and maps whatever
// the application has into the stable shape the RPC and the client use. Two
// sources ship here: an in-memory one for development and tests, and a SQL one
// with configurable table and column names.

import { Results, SqlIdentifier, type Database, type Result } from "@kerpa/backend";

export interface DirectoryUser {
  id: string;
  name: string;
  email: string;
  roleId: string;
  storeId: string;
  active: boolean;
  /** A PBKDF2 hash from `Pin.hash`, or null when the user has no PIN. */
  pinHash: string | null;
}

export interface DirectoryRole {
  id: string;
  name: string;
  rank: number;
}

export interface DirectoryStore {
  id: string;
  name: string;
  type: string;
  currency: string;
}

export interface DirectoryPermission {
  roleId: string;
  action: string;
}

export interface DirectorySnapshot {
  users: DirectoryUser[];
  roles: DirectoryRole[];
  stores: DirectoryStore[];
  permissions: DirectoryPermission[];
}

export interface DirectorySource {
  load(): Promise<Result<DirectorySnapshot>>;
}

export const emptyDirectory: DirectorySnapshot = {
  users: [],
  roles: [],
  stores: [],
  permissions: [],
};

/** A directory held in memory. Useful for development, tests and bootstrapping. */
export class MemoryDirectory implements DirectorySource {
  readonly #snapshot: DirectorySnapshot;

  constructor(snapshot: Partial<DirectorySnapshot> = {}) {
    this.#snapshot = {
      users: snapshot.users ?? [],
      roles: snapshot.roles ?? [],
      stores: snapshot.stores ?? [],
      permissions: snapshot.permissions ?? [],
    };
  }

  load(): Promise<Result<DirectorySnapshot>> {
    return Promise.resolve(Results.ok(this.#snapshot));
  }

  /** A copy with one user added or replaced by id. */
  withUser(user: DirectoryUser): MemoryDirectory {
    return new MemoryDirectory({
      ...this.#snapshot,
      users: [...this.#snapshot.users.filter((entry) => entry.id !== user.id), user],
    });
  }
}

export interface SqlDirectoryTables {
  users?: string;
  roles?: string;
  stores?: string;
  permissions?: string;
}

export interface SqlDirectoryColumns {
  userId?: string;
  userName?: string;
  userEmail?: string;
  userRoleId?: string;
  userStoreId?: string;
  userActive?: string;
  userPinHash?: string;
  roleId?: string;
  roleName?: string;
  roleRank?: string;
  storeId?: string;
  storeName?: string;
  storeType?: string;
  storeCurrency?: string;
  permissionRoleId?: string;
  permissionAction?: string;
}

export interface SqlDirectoryOptions {
  tables?: SqlDirectoryTables;
  columns?: SqlDirectoryColumns;
}

interface UserRow {
  id: string;
  name: string | null;
  email: string | null;
  role_id: string | null;
  store_id: string | null;
  active: number | string | null;
  pin_hash: string | null;
}

interface RoleRow {
  id: string;
  name: string;
  rank: number | string | null;
}

interface StoreRow {
  id: string;
  name: string;
  type: string | null;
  currency: string | null;
}

interface PermissionRow {
  role_id: string;
  action: string;
}

/**
 * Reads the directory from four tables.
 *
 * Every identifier is validated before it is quoted. Missing tables fail the
 * load with the database's error rather than silently returning an empty
 * directory, because an empty directory is a security-relevant state.
 */
export class SqlDirectory implements DirectorySource {
  readonly #db: Database;
  readonly #tables: Required<SqlDirectoryTables>;
  readonly #columns: Required<SqlDirectoryColumns>;

  constructor(db: Database, options: SqlDirectoryOptions = {}) {
    this.#db = db;
    this.#tables = {
      users: identifier(options.tables?.users ?? "users", "tables.users"),
      roles: identifier(options.tables?.roles ?? "roles", "tables.roles"),
      stores: identifier(options.tables?.stores ?? "stores", "tables.stores"),
      permissions: identifier(options.tables?.permissions ?? "role_permissions", "tables.permissions"),
    };
    this.#columns = {
      userId: identifier(options.columns?.userId ?? "id", "columns.userId"),
      userName: identifier(options.columns?.userName ?? "name", "columns.userName"),
      userEmail: identifier(options.columns?.userEmail ?? "email", "columns.userEmail"),
      userRoleId: identifier(options.columns?.userRoleId ?? "role_id", "columns.userRoleId"),
      userStoreId: identifier(options.columns?.userStoreId ?? "store_id", "columns.userStoreId"),
      userActive: identifier(options.columns?.userActive ?? "active", "columns.userActive"),
      userPinHash: identifier(options.columns?.userPinHash ?? "pin_hash", "columns.userPinHash"),
      roleId: identifier(options.columns?.roleId ?? "id", "columns.roleId"),
      roleName: identifier(options.columns?.roleName ?? "name", "columns.roleName"),
      roleRank: identifier(options.columns?.roleRank ?? "rank", "columns.roleRank"),
      storeId: identifier(options.columns?.storeId ?? "id", "columns.storeId"),
      storeName: identifier(options.columns?.storeName ?? "name", "columns.storeName"),
      storeType: identifier(options.columns?.storeType ?? "type", "columns.storeType"),
      storeCurrency: identifier(options.columns?.storeCurrency ?? "currency", "columns.storeCurrency"),
      permissionRoleId: identifier(options.columns?.permissionRoleId ?? "role_id", "columns.permissionRoleId"),
      permissionAction: identifier(options.columns?.permissionAction ?? "action", "columns.permissionAction"),
    };
  }

  async load(): Promise<Result<DirectorySnapshot>> {
    const columns = this.#columns;

    const users = await this.#db.all<UserRow>(
      `SELECT ${quote(columns.userId)} AS "id", ${quote(columns.userName)} AS "name",
              ${quote(columns.userEmail)} AS "email", ${quote(columns.userRoleId)} AS "role_id",
              ${quote(columns.userStoreId)} AS "store_id", ${quote(columns.userActive)} AS "active",
              ${quote(columns.userPinHash)} AS "pin_hash"
         FROM ${quote(this.#tables.users)}`,
    );
    if (!users.ok) return users;

    const roles = await this.#db.all<RoleRow>(
      `SELECT ${quote(columns.roleId)} AS "id", ${quote(columns.roleName)} AS "name",
              ${quote(columns.roleRank)} AS "rank"
         FROM ${quote(this.#tables.roles)}`,
    );
    if (!roles.ok) return roles;

    const stores = await this.#db.all<StoreRow>(
      `SELECT ${quote(columns.storeId)} AS "id", ${quote(columns.storeName)} AS "name",
              ${quote(columns.storeType)} AS "type", ${quote(columns.storeCurrency)} AS "currency"
         FROM ${quote(this.#tables.stores)}`,
    );
    if (!stores.ok) return stores;

    const permissions = await this.#db.all<PermissionRow>(
      `SELECT ${quote(columns.permissionRoleId)} AS "role_id",
              ${quote(columns.permissionAction)} AS "action"
         FROM ${quote(this.#tables.permissions)}`,
    );
    if (!permissions.ok) return permissions;

    return Results.ok({
      users: users.value.map((row) => ({
        id: String(row.id),
        name: row.name ?? "",
        email: row.email ?? "",
        roleId: row.role_id ?? "",
        storeId: row.store_id ?? "",
        active: row.active === null ? true : Boolean(Number(row.active) || row.active === "true"),
        pinHash: row.pin_hash ?? null,
      })),
      roles: roles.value.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        rank: Number(row.rank ?? 0),
      })),
      stores: stores.value.map((row) => ({
        id: String(row.id),
        name: String(row.name),
        type: row.type ?? "store",
        currency: row.currency ?? "USD",
      })),
      permissions: permissions.value.map((row) => ({
        roleId: String(row.role_id),
        action: String(row.action),
      })),
    });
  }
}

/** The public directory shape: hashes never leave the server. */
export interface PublicDirectoryUser {
  id: string;
  name: string;
  email: string;
  roleId: string;
  storeId: string;
  active: boolean;
  hasPin: boolean;
}

export interface PublicDirectory {
  users: PublicDirectoryUser[];
  roles: DirectoryRole[];
  stores: DirectoryStore[];
  permissions: DirectoryPermission[];
}

export function publicDirectory(snapshot: DirectorySnapshot): PublicDirectory {
  return {
    users: snapshot.users.map((user) => ({
      id: user.id,
      name: user.name,
      email: user.email,
      roleId: user.roleId,
      storeId: user.storeId,
      active: user.active,
      hasPin: hasPin(user.pinHash),
    })),
    roles: snapshot.roles,
    stores: snapshot.stores,
    permissions: snapshot.permissions,
  };
}

function identifier(value: string, label: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    throw new Error(`${label} "${value}" is not a valid SQL identifier.`);
  }
  return value;
}

function quote(value: string): string {
  return SqlIdentifier.quote(value);
}

function hasPin(value: string | null | undefined): boolean {
  return typeof value === "string" && value !== "";
}
