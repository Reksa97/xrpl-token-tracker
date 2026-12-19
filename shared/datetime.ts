const PADDED: Record<string, (date: Date) => string> = {
  yyyy: (date) => String(date.getFullYear()),
  MM: (date) => String(date.getMonth() + 1).padStart(2, "0"),
  dd: (date) => String(date.getDate()).padStart(2, "0"),
  HH: (date) => String(date.getHours()).padStart(2, "0"),
  mm: (date) => String(date.getMinutes()).padStart(2, "0"),
  ss: (date) => String(date.getSeconds()).padStart(2, "0"),
};

/** Local-time formatter for the patterns the charts already use. */
export function formatDate(date: Date, pattern: string): string {
  if (Number.isNaN(date.getTime())) return "";
  return pattern.replace(/yyyy|MM|dd|HH|mm|ss/g, (token) => {
    const format = PADDED[token];
    return format ? format(date) : token;
  });
}
