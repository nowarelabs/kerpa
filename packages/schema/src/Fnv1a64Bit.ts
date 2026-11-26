// FNV-1a, 64 bit. Stable and non-cryptographic: it only has to notice change.

export class Fnv1a64 {
  private static readonly OFFSET = 0xcbf29ce484222325n;
  private static readonly PRIME = 0x100000001b3n;
  private static readonly MASK = 0xffffffffffffffffn;

  /** The hash of a string's UTF-8 bytes as 16 lowercase hex digits. */
  static hash(input: string): string {
    let hash = Fnv1a64.OFFSET;
    for (const byte of new TextEncoder().encode(input)) {
      hash ^= BigInt(byte);
      hash = (hash * Fnv1a64.PRIME) & Fnv1a64.MASK;
    }
    return hash.toString(16).padStart(16, "0");
  }
}
