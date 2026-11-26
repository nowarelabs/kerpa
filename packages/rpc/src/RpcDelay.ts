// The delay seam for reconnects.
//
// A test replaces this with a recording subclass so retry timings are asserted
// without sleeping.

export class RpcDelay {
  wait(delay: number): Promise<void> {
    return new Promise((resolve) => {
      setTimeout(resolve, Math.max(0, delay));
    });
  }
}
