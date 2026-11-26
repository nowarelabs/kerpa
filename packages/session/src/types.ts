// Plain data for the session layer.
//
// A session is a server-issued fact, so it is inert and JSON-shaped. The
// manager owns persistence, expiry and directory hydration; the gateway owns
// the actual authentication exchange.

export type EntityKey = string | number;

/** The signed-in principal, as the backend describes it. */
export interface SessionData<TUser = unknown> {
  readonly token: string;
  readonly user: TUser;
  readonly roles: readonly string[];
  readonly permissions?: readonly string[];
  readonly issuedAt: number;
  readonly expiresAt: number;
}

/** What a sign-in or restore returns. */
export interface SignInResult<TUser = unknown> {
  readonly session: SessionData<TUser>;
  /** Rows to hydrate into the optional directory. */
  readonly directory?: readonly TUser[];
}

/** The authentication exchange, implemented by the application or RPC client. */
export interface SessionGateway<TUser = unknown> {
  signIn(credentials: unknown): Promise<SignInResult<TUser>>;
  authenticate(token: string): Promise<SignInResult<TUser>>;
  signOut(session: SessionData<TUser>): Promise<void>;
}

/** Persisted sign-in storage. Async so IndexedDB can implement it. */
export interface SessionVault {
  read(): Promise<string | null>;
  write(token: string): Promise<void>;
  clear(): Promise<void>;
}

export interface DirectoryOptions<T> {
  /** The stable key for one directory row. */
  key: (row: T) => EntityKey;
}
