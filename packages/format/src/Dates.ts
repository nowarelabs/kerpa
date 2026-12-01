// Date and time helpers for list rows and receipts.
//
// All values are epoch milliseconds. Day boundaries use the local calendar,
// which is the one the till operator reads.

export const DAY = 86_400_000;

export const startOfDay = (date: Date): number =>
  new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

export const fmtTime = (timestamp: number): string =>
  new Date(timestamp).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });

export const fmtDate = (timestamp: number): string =>
  new Date(timestamp).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

export const dayLabel = (timestamp: number): string => {
  const diff = Math.round((startOfDay(new Date()) - startOfDay(new Date(timestamp))) / DAY);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return new Date(timestamp).toLocaleDateString([], {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
};

export const hourLabel = (hour: number): string =>
  hour === 0 ? "12a" : hour === 12 ? "12p" : hour > 12 ? `${hour - 12}p` : `${hour}a`;

export const parseDay = (value: string): number => {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year!, month! - 1, day!).getTime();
};

/** The `YYYY-MM-DD` form used by date inputs and business dates. */
export const dateValue = (timestamp: number): string => {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(
    date.getDate(),
  ).padStart(2, "0")}`;
};

export const relative = (timestamp: number, now = Date.now()): string => {
  const seconds = Math.max(0, Math.round((now - timestamp) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};
