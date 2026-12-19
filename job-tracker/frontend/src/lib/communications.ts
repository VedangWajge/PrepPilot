export const CHANNELS = [
  { value: "email", label: "Email" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "phone", label: "Phone call" },
  { value: "in_person", label: "In person" },
  { value: "other", label: "Other" },
] as const;

export const DIRECTIONS = [
  { value: "outbound", label: "I sent it" },
  { value: "inbound", label: "I received it" },
  { value: "unknown", label: "Not sure" },
] as const;

const find = (list: ReadonlyArray<{ value: string; label: string }>, value: string) =>
  list.find((x) => x.value === value)?.label ?? value;

export const channelLabel = (v: string) => find(CHANNELS, v);
export const directionLabel = (v: string) => find(DIRECTIONS, v);

/** The value a datetime-local input takes for a moment, in the browser's own time zone. */
export function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
