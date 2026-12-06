// PIN hashing and verification.
//
// A PIN is short, so it must never be stored as plain text. This module uses
// PBKDF2-SHA-256 from Web Crypto, which is available in workerd, Node and the
// browser. The stored value is self-describing:
//
//   pbkdf2-sha256$120000$<salt-hex>$<hash-hex>
//
// The salt and iteration count travel with the hash, so the cost can be raised
// later without invalidating existing rows.

import { ProblemFactory, Results, type Result } from "@kerpa/backend";

export interface PinOptions {
  minLength?: number;
  maxLength?: number;
  /** Defaults to digits only. Set to `null` to allow any character. */
  pattern?: RegExp | null;
  iterations?: number;
}

export interface PinAttemptsOptions {
  /** Failures allowed before a key is locked. Defaults to 5. */
  limit?: number;
  /** Lock duration in milliseconds. Defaults to 30 seconds. */
  window?: number;
  now?: () => number;
}

const DEFAULT_ITERATIONS = 120_000;
const DEFAULT_PATTERN = /^\d+$/;

export class Pin {
  static readonly problems = ProblemFactory.standard;

  /** Check the shape of a PIN before hashing or comparing it. */
  static check(pin: unknown, options: PinOptions = {}): Result<string> {
    if (typeof pin !== "string") {
      return Results.fail(Pin.problems.problem("VALIDATION_ERROR", "A PIN is required."));
    }

    const min = options.minLength ?? 4;
    const max = options.maxLength ?? 12;
    if (pin.length < min || pin.length > max) {
      return Results.fail(
        Pin.problems.problem(
          "VALIDATION_ERROR",
          `A PIN must be between ${min} and ${max} characters.`,
        ),
      );
    }

    const pattern = options.pattern === undefined ? DEFAULT_PATTERN : options.pattern;
    if (pattern !== null && !pattern.test(pin)) {
      return Results.fail(
        Pin.problems.problem("VALIDATION_ERROR", "A PIN has an invalid format."),
      );
    }

    return Results.ok(pin);
  }

  /** Hash a PIN with a fresh random salt. */
  static async hash(pin: string, options: PinOptions = {}): Promise<string> {
    const iterations = options.iterations ?? DEFAULT_ITERATIONS;
    const salt = randomBytes(16);
    const digest = await derive(pin, salt, iterations);
    return `pbkdf2-sha256$${iterations}$${hex(salt)}$${hex(digest)}`;
  }

  /**
   * Compare a PIN with a stored hash. A malformed or unknown hash never
   * throws; it simply does not match.
   */
  static async verify(pin: string, stored: string | null | undefined): Promise<boolean> {
    if (typeof stored !== "string" || stored === "") return false;

    const parts = stored.split("$");
    if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256") return false;

    const iterations = Number(parts[1]);
    if (!Number.isInteger(iterations) || iterations <= 0) return false;

    const salt = unhex(parts[2]!);
    const expected = unhex(parts[3]!);
    if (salt === null || expected === null) return false;

    const actual = await derive(pin, salt, iterations);
    return equal(actual, expected);
  }

  /** True when a stored value looks like a PIN hash this module produced. */
  static hashed(value: string | null | undefined): boolean {
    return typeof value === "string" && value.startsWith("pbkdf2-sha256$");
  }
}

/**
 * A small fixed-window failure counter.
 *
 * PIN sign-in is a low-entropy credential, so a deployment must rate-limit it.
 * This class is deliberately local and in-memory: a multi-instance deployment
 * should back the same interface with its own store.
 */
export class PinAttempts {
  readonly #limit: number;
  readonly #window: number;
  readonly #now: () => number;
  readonly #entries = new Map<string, { count: number; resetAt: number }>();

  constructor(options: PinAttemptsOptions = {}) {
    this.#limit = options.limit ?? 5;
    this.#window = options.window ?? 30_000;
    this.#now = options.now ?? (() => Date.now());
  }

  /** True when the key is currently locked. */
  locked(key: string): boolean {
    const entry = this.#entries.get(key);
    if (entry === undefined) return false;
    if (entry.resetAt <= this.#now()) {
      this.#entries.delete(key);
      return false;
    }
    return entry.count >= this.#limit;
  }

  /** Record a failure and return the remaining attempts, or 0 when locked. */
  fail(key: string): number {
    const now = this.#now();
    const entry = this.#entries.get(key);
    if (entry === undefined || entry.resetAt <= now) {
      this.#entries.set(key, { count: 1, resetAt: now + this.#window });
      return Math.max(0, this.#limit - 1);
    }
    entry.count += 1;
    return Math.max(0, this.#limit - entry.count);
  }

  /** Clear a key after a successful sign-in. */
  clear(key: string): void {
    this.#entries.delete(key);
  }
}

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function unhex(value: string): Uint8Array | null {
  if (value.length === 0 || value.length % 2 !== 0 || !/^[0-9a-f]+$/i.test(value)) return null;
  const bytes = new Uint8Array(value.length / 2);
  for (let index = 0; index < bytes.length; index += 1) {
    bytes[index] = Number.parseInt(value.slice(index * 2, index * 2 + 2), 16);
  }
  return bytes;
}

function equal(left: Uint8Array, right: Uint8Array): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index]! ^ right[index]!;
  }
  return difference === 0;
}
