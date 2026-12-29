import { GoogleGenAI } from "@google/genai";

const CATEGORIES = ["Roads", "Water", "Waste", "Streetlights", "Other"];
const MODEL = "gemini-3.5-flash-lite";
const MIN_LENGTH = 5;
const MAX_LENGTH = 1000;

export default async function handler(req, res) {
  // Method guard: only POST may spend API tokens.
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST"); // Tells clients which method is valid.
    return res.status(405).json({ error: "Method not allowed" });
  }

  // Safe parsing: req.body may be an object or a JSON string, and Vercel's
  // getter itself can throw on malformed JSON, so the access stays inside try.
  let body;
  try {
    body = typeof req.body === "string" ? JSON.parse(req.body) : req.body;
  } catch {
    body = null; // Bad JSON is treated the same as empty input.
  }

  // Type check: a number, array or missing value must not crash .trim().
  const description =
    typeof body?.description === "string" ? body.description.trim() : "";

  // Length guard: don't pay for empty or meaningless reports.
  if (description.length < MIN_LENGTH) {
    return res
      .status(400)
      .json({ error: "Please enter a problem description first." });
  }

  // Cost guard: cap giant pastes. Also flatten quotes and newlines so the text
  // can't easily break out of the quoted "Report" section of the prompt.
  const safeDescription = description
    .slice(0, MAX_LENGTH)
    .replace(/"/g, "'")
    .replace(/\s+/g, " ");

  // Secret guard: fail clearly if unconfigured, without ever exposing the key.
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error("GEMINI_API_KEY is not set");
    return res.status(500).json({ error: "Server AI key is not configured." });
  }

  // Error guard: SDK, network, quota and model errors all end up in catch.
  try {
    const ai = new GoogleGenAI({ apiKey });

    // No temperature/top_p/top_k: deprecated for this model.
    const interaction = await ai.interactions.create({
      model: MODEL,
      input: `You classify local civic problems. Choose exactly one category from: Roads, Water, Waste, Streetlights, Other. Reply with only the category name. Report: "${safeDescription}"`,
      store: false, // Don't retain citizens' reports as stored interactions.
    });

    // Verify `output_text` against the AI Studio JS quickstart if your installed @google/genai version differs.
    const rawText =
      typeof interaction?.output_text === "string" ? interaction.output_text : "";

    // Normalize harmless variations such as " roads.\n" before matching.
    const cleaned = rawText
      .trim()
      .replace(/[.!?,;:]+$/, "")
      .trim()
      .toLowerCase();

    // Whitelist: only an exact (case-insensitive) match ever reaches the UI.
    const match = CATEGORIES.find((c) => c.toLowerCase() === cleaned);

    // Honesty flag: separates a real "Other" from a forced one.
    if (!match) {
      console.warn("Unexpected model reply:", JSON.stringify(rawText.slice(0, 100)));
    }

    return res
      .status(200)
      .json({ category: match ?? "Other", fallback: !match });
  } catch (error) {
    // Real details stay in server logs; the browser gets a clean message.
    console.error("Gemini category suggestion failed:", error);
    return res.status(502).json({
      error:
        "AI suggestion is temporarily unavailable. Please pick a category manually.",
    });
  }
}