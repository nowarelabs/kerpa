// ULID generation for columns the planner fills in for the caller.
//
// Timestamp (48 bits, Crockford base32, 10 characters) followed by 80 random
// bits (16 characters). ULIDs sort by creation time and are safe to expose.

export class Ulid {
  private static readonly CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

  static generate(now: number = Date.now()): string {
    return Ulid.encodeTime(now) + Ulid.encodeRandom();
  }

  private static encodeTime(milliseconds: number): string {
    let remaining = Math.max(0, Math.trunc(milliseconds));
    let encoded = "";
    for (let i = 0; i < 10; i++) {
      encoded = Ulid.CROCKFORD[remaining % 32]! + encoded;
      remaining = Math.floor(remaining / 32);
    }
    return encoded;
  }

  private static encodeRandom(): string {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    let encoded = "";
    for (const byte of bytes) encoded += Ulid.CROCKFORD[byte % 32]!;
    return encoded;
  }
}
