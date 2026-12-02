/**
 * Text prepared for speaking aloud. Bob's replies show money as "£1,250", but
 * some voices (notably ElevenLabs, which isn't told the language) can read a
 * currency amount as dollars. So amounts are spelt out in pounds before any
 * voice — Bob's voice or the device's own — speaks them. The text on screen
 * is unchanged.
 *
 * Bob only ever works in pounds, so a stray "$", "USD" or "dollars" (which
 * could only come from an AI slip) is also spoken as pounds — Bob never says
 * "dollars".
 */
const MONEY = /(?:£|\$|US\$|GBP\s?|USD\s?)\s?(\d[\d,]*)(?:\.(\d{1,2}))?(?:\s?([km])(?![a-z]))?/gi;

export function speakableText(text: string): string {
  return text
    .replace(/\b(\d[\d,.]*)\s?(?:USD|GBP)\b/gi, "£$1")
    .replace(/\bdollars\b/gi, "pounds")
    .replace(/\bdollar\b/gi, "pound")
    .replace(MONEY, (_m, whole: string, pence: string | undefined, scale: string | undefined) => {
    const n = whole.replace(/,/g, "");
    if (scale) {
      const amount = pence ? `${whole}.${pence}` : whole;
      return `${amount} ${scale.toLowerCase() === "k" ? "thousand" : "million"} pounds`;
    }
    const p = pence ? pence.padEnd(2, "0") : "";
    if (Number(n) === 0 && p) return `${Number(p)}p`;
    const pounds = `${whole} ${n === "1" ? "pound" : "pounds"}`;
    return p && p !== "00" ? `${pounds} ${p.startsWith("0") ? Number(p) : p}` : pounds;
  });
}
