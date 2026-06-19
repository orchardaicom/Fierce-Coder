import { Router } from "express";

const router = Router();

router.post("/api/ai", async (req, res) => {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) {
    res.status(500).json({ error: { message: "OPENROUTER_API_KEY not configured on server." } });
    return;
  }

  const { messages, model, max_tokens } = req.body;
  if (!messages || !Array.isArray(messages)) {
    res.status(400).json({ error: { message: "messages array required." } });
    return;
  }

  try {
    const upstream = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${key}`,
        "Content-Type": "application/json",
        "HTTP-Referer": req.headers.referer || "https://fiercecode.replit.app",
        "X-Title": "Fierce Code",
      },
      body: JSON.stringify({
        model: model || "cohere/north-mini-code:free",
        messages,
        stream: false,
        max_tokens: max_tokens || 4096,
      }),
    });

    const data = await upstream.json();
    res.json(data);
  } catch (err: any) {
    req.log.error({ err }, "OpenRouter proxy error");
    res.status(502).json({ error: { message: `Upstream error: ${err.message}` } });
  }
});

export default router;
