// עוזר ה-AI של ספר האפייה (Supabase Edge Function).
// האפליקציה שולחת לכאן בקשות, והפונקציה מעבירה אותן ל-Claude עם מפתח ה-API שנשמר כסוד בשרת,
// כך שהמפתח אף פעם לא מגיע לדפדפן. רק משתמשים שברשימת members יכולים להשתמש בה.
// אופציונלי: אם מגדירים URL, הפונקציה קוראת את עמוד המתכון בעצמה ומצרפת את התוכן.
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

async function readPage(url: string): Promise<string> {
  if (!/^https?:\/\//i.test(url)) return "";
  const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (recipe-reader)" }, redirect: "follow" });
  const html = (await r.text()).slice(0, 3_000_000);
  // רוב בלוגי האפייה מטמיעים את המתכון כ-JSON-LD מסודר: שולפים אותו קודם
  const ld = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((m) => m[1]).filter((t) => /Recipe/i.test(t)).join("\n").slice(0, 20000);
  const text = html
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside|form)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").slice(0, 40000);
  return (ld ? "נתוני מתכון מובנים:\n" + ld + "\n\n" : "") + "טקסט העמוד:\n" + text;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: ok } = await sb.rpc("is_member");
    if (!ok) return json({ error: "not_member" }, 403);

    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return json({ error: "AI לא מוגדר: חסר ANTHROPIC_API_KEY" }, 503);

    const body = await req.json();
    const messages = (body.messages ?? []).slice(-20).map((m: { role: string; content: string }) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: String(m.content ?? "").slice(0, 100000),
    }));
    if (!messages.length || messages[messages.length - 1].role !== "user") return json({ error: "bad_request" }, 400);

    const last = messages[messages.length - 1];
    if (body.url) last.content += "\n\n" + (await readPage(String(body.url)));
    const images = (body.images ?? []).slice(0, 4);
    if (images.length) {
      last.content = [
        ...images.map((i: { type: string; data: string }) => ({
          type: "image", source: { type: "base64", media_type: i.type || "image/jpeg", data: i.data },
        })),
        { type: "text", text: last.content },
      ];
    }

    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5",
        max_tokens: 4000,
        messages,
      }),
    });
    const j = await r.json();
    if (!r.ok) return json({ error: j?.error?.message ?? "api_error" }, r.status === 429 ? 429 : 502);
    const text = (j.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
    return json({ text });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
