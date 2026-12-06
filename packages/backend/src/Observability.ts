// First-class logging, metrics and audit records.
//
// These are interfaces, not a vendor client. A Worker can bind a logger to
// `console`, a queue, or an HTTP sink without the framework knowing. Metrics
// and audit events are plain data so they cross a transport and serialise.

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogRecord {
  level: LogLevel;
  message: string;
  time: number;
  fields?: Record<string, unknown>;
}

export interface Logger {
  log(record: LogRecord): void;
  debug(message: string, fields?: Record<string, unknown>): void;
  info(message: string, fields?: Record<string, unknown>): void;
  warn(message: string, fields?: Record<string, unknown>): void;
  error(message: string, fields?: Record<string, unknown>): void;
}

export interface MetricPoint {
  name: string;
  value: number;
  time: number;
  tags?: Record<string, string>;
}

export interface Metrics {
  record(point: MetricPoint): void;
  increment(name: string, tags?: Record<string, string>, by?: number): void;
  timing(name: string, milliseconds: number, tags?: Record<string, string>): void;
}

export interface AuditEvent {
  action: string;
  actor: string | null;
  scope: string | null;
  target?: string;
  outcome: "allowed" | "denied" | "failed";
  time: number;
  detail?: Record<string, unknown>;
}

export interface AuditSink {
  write(event: AuditEvent): void | Promise<void>;
}

export class ConsoleLogger implements Logger {
  constructor(
    private readonly sink: Pick<Console, "debug" | "info" | "warn" | "error"> = console,
    private readonly now: () => number = () => Date.now(),
  ) {}

  log(record: LogRecord): void {
    this.sink[record.level](record.message, record.fields ?? {});
  }

  debug(message: string, fields?: Record<string, unknown>): void {
    this.log({ level: "debug", message, time: this.now(), fields });
  }

  info(message: string, fields?: Record<string, unknown>): void {
    this.log({ level: "info", message, time: this.now(), fields });
  }

  warn(message: string, fields?: Record<string, unknown>): void {
    this.log({ level: "warn", message, time: this.now(), fields });
  }

  error(message: string, fields?: Record<string, unknown>): void {
    this.log({ level: "error", message, time: this.now(), fields });
  }
}

export class MemoryLogger implements Logger {
  readonly records: LogRecord[] = [];

  constructor(private readonly now: () => number = () => Date.now()) {}

  log(record: LogRecord): void {
    this.records.push(record);
  }

  debug(message: string, fields?: Record<string, unknown>): void {
    this.log({ level: "debug", message, time: this.now(), fields });
  }

  info(message: string, fields?: Record<string, unknown>): void {
    this.log({ level: "info", message, time: this.now(), fields });
  }

  warn(message: string, fields?: Record<string, unknown>): void {
    this.log({ level: "warn", message, time: this.now(), fields });
  }

  error(message: string, fields?: Record<string, unknown>): void {
    this.log({ level: "error", message, time: this.now(), fields });
  }

  clear(): void {
    this.records.length = 0;
  }
}

export class MemoryMetrics implements Metrics {
  readonly points: MetricPoint[] = [];

  constructor(private readonly now: () => number = () => Date.now()) {}

  record(point: MetricPoint): void {
    this.points.push(point);
  }

  increment(name: string, tags?: Record<string, string>, by = 1): void {
    this.record({ name, value: by, time: this.now(), tags });
  }

  timing(name: string, milliseconds: number, tags?: Record<string, string>): void {
    this.record({ name, value: milliseconds, time: this.now(), tags });
  }

  /** The sum of every point with this name. */
  sum(name: string): number {
    return this.points
      .filter((point) => point.name === name)
      .reduce((total, point) => total + point.value, 0);
  }

  clear(): void {
    this.points.length = 0;
  }
}

export class MemoryAudit implements AuditSink {
  readonly events: AuditEvent[] = [];

  constructor(private readonly now: () => number = () => Date.now()) {}

  write(event: AuditEvent): void {
    this.events.push(event);
  }

  /** A ready-to-write event with the current timestamp. */
  event(event: Omit<AuditEvent, "time">): AuditEvent {
    const record = { ...event, time: this.now() };
    this.events.push(record);
    return record;
  }

  clear(): void {
    this.events.length = 0;
  }
}

/** Runs an operation and records its duration, outcome and audit record. */
export class Observed {
  constructor(
    private readonly metrics: Metrics,
    private readonly audit?: AuditSink,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async run<T>(
    name: string,
    context: Omit<AuditEvent, "time" | "outcome" | "action">,
    operation: () => Promise<T>,
  ): Promise<T> {
    const started = this.now();
    try {
      const value = await operation();
      this.metrics.timing(name, this.now() - started);
      await this.audit?.write({
        ...context,
        action: name,
        outcome: "allowed",
        time: this.now(),
      });
      return value;
    } catch (error) {
      this.metrics.timing(name, this.now() - started);
      this.metrics.increment(`${name}.failed`);
      await this.audit?.write({
        ...context,
        action: name,
        outcome: "failed",
        time: this.now(),
        detail: { error: error instanceof Error ? error.message : String(error) },
      });
      throw error;
    }
  }
}
