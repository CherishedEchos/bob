/** Money is spoken in pounds, never left to the voice to guess (which can say "dollars"). */
import { describe, expect, it, vi } from "vitest";
import { speakableText } from "@/lib/voice/speakable";
import { synthesize } from "@/server/tts/elevenlabs";

describe("speakableText", () => {
  it.each([
    ["The Patels owe £1,250.", "The Patels owe 1,250 pounds."],
    ["That's £1.", "That's 1 pound."],
    ["Total £12.50 inc VAT", "Total 12 pounds 50 inc VAT"],
    ["£1,250.05 left", "1,250 pounds 5 left"],
    ["£450.00 deposit", "450 pounds deposit"],
    ["Just £0.75", "Just 75p"],
    ["About £12k of work", "About 12 thousand pounds of work"],
    ["£1.5m turnover", "1.5 million pounds turnover"],
    ["Invoice £1,250 and deposit £300 paid", "Invoice 1,250 pounds and deposit 300 pounds paid"],
    ["£450 more for the shelving", "450 pounds more for the shelving"],
    // Bob only works in pounds: a stray dollar from an AI slip is still spoken as pounds.
    ["That's $1,250 owed", "That's 1,250 pounds owed"],
    ["US$300 deposit", "300 pounds deposit"],
    ["About 500 USD", "About 500 pounds"],
    ["GBP 75 paid", "75 pounds paid"],
    ["Twenty dollars and one dollar", "Twenty pounds and one pound"],
    ["No money here, 3 jobs on Monday", "No money here, 3 jobs on Monday"],
  ])("%s", (input, spoken) => {
    expect(speakableText(input)).toBe(spoken);
  });

  it("Bob's voice (ElevenLabs) is sent pounds, not a £ sign", async () => {
    const sent: string[] = [];
    const fetchImpl = vi.fn(async (_u: string, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)).text);
      return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "Content-Type": "audio/mpeg" } });
    }) as unknown as typeof fetch;
    const r = await synthesize("You're owed £2,340.50 this week.", { env: { ELEVENLABS_API_KEY: "k", ELEVENLABS_VOICE_ID: "v" }, fetchImpl });
    expect(r.ok).toBe(true);
    expect(sent[0]).toBe("You're owed 2,340 pounds 50 this week.");
  });
});
