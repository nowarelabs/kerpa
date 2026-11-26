/** The backend answered with something that is not a Kerpa envelope. */
export class RpcProtocolError extends Error {
  readonly value: unknown;

  constructor(value: unknown) {
    super("The backend returned a value that is not an envelope.");
    this.name = "RpcProtocolError";
    this.value = value;
  }
}
