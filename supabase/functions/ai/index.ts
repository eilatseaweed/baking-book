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

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const strip = (h: string) => h
  .replace(/<!--[\s\S]*?-->/g, " ")
  .replace(/<(script|style|noscript|svg|nav|footer|aside|form|iframe)[\s\S]*?<\/\1>/gi, " ")
  .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr|section)>/gi, "\n")
  .replace(/<[^>]+>/g, " ")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")
  .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
  .replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();

// קורא את עמוד המתכון. מחזיר טקסט, או blocked אם האתר חוסם קריאה אוטומטית.
async function readPage(url: string): Promise<{ text: string; blocked: boolean }> {
  if (!/^https?:\/\//i.test(url)) return { text: "", blocked: false };
  const r = await fetch(url, {
    headers: { "user-agent": UA, "accept": "text/html,application/xhtml+xml", "accept-language": "he,en;q=0.8" },
    redirect: "follow",
  });
  const html = (await r.text()).slice(0, 4_000_000);
  const pageTitle = (html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
  console.log("readPage", JSON.stringify({ url, status: r.status, bytes: html.length, title: pageTitle.slice(0, 80) }));
  const head = html.slice(0, 30000);
  if (!r.ok || (/cf-chl|challenge-platform|Just a moment|Attention Required|captcha/i.test(head) && html.length < 80000)) {
    return { text: "", blocked: true };
  }
  // רוב בלוגי האפייה מטמיעים את המתכון כ-JSON-LD מסודר: שולפים אותו קודם
  const ld = [...html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)]
    .map((m) => m[1]).filter((t) => /Recipe/i.test(t)).join("\n").slice(0, 20000);
  // קוראים את כל העמוד (בלי תפריטים, פוטר וסקריפטים), ומחפשים איפה מתחיל המתכון.
  // לא מסתמכים על <article>: בבלוגים רבים יש כמה כאלה, גם מקוננים (פוסטים קשורים, תגובות).
  const text = strip(html);
  const ingr = text.search(/מצרכים|החומרים|חומרים:|רכיבים|Ingredients/i);
  const steps = text.search(/אופן ההכנה|אופן הכנה|דרך ההכנה|הוראות הכנה|Instructions|Directions|Method/i);
  // מתחילים קצת לפני המצרכים. אם אין כותרת מצרכים, מתחילים הרבה לפני "אופן ההכנה" (המצרכים לפניו).
  // עמוד שנכנס כולו: שולחים את כולו. אחרת מתחילים לפני הכותרת המוקדמת מבין השתיים
  // (המילה "מצרכים" יכולה להופיע גם בתגובות, אחרי המתכון).
  let from = 0;
  if (text.length > 60000) {
    const hits = [ingr, steps].filter((i) => i >= 0);
    if (hits.length) from = Math.max(0, Math.min(...hits) - (ingr >= 0 && ingr <= (steps < 0 ? ingr : steps) ? 8000 : 20000));
  }
  const part = text.slice(from, from + 60000);
  console.log("readPage text", JSON.stringify({ textLen: text.length, ingr, steps, from, start: part.slice(0, 200) }));
  return { text: (ld ? "נתוני מתכון מובנים:\n" + ld + "\n\n" : "") + "טקסט העמוד:\n" + part, blocked: false };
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
    if (body.url) {
      const page = await readPage(String(body.url));
      if (page.blocked) return json({ error: "blocked" }, 422);
      last.content += "\n\n" + page.text +
        "\n\n---\nתזכורת: בטקסט שלמעלה יש מתכון (מצרכים ואופן ההכנה), גם אם הוא באמצע הקדמה ארוכה או מחולק לחלקים כמו \"לקלתית:\" ו\"למלית:\". " +
        "חלץ אותו והחזר JSON לפי המבנה שהוגדר בתחילת ההודעה, עם found:true. החזר {\"found\":false} רק אם אין בטקסט רשימת מצרכים בכלל.";
    }
    const images = (body.images ?? []).slice(0, 4);
    if (images.length) {
      last.content = [
        ...images.map((i: { type: string; data: string }) => ({
          type: "image", source: { type: "base64", media_type: i.type || "image/jpeg", data: i.data },
        })),
        { type: "text", text: last.content },
      ];
    }

    const base = Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5";
    const ask = async (model: string) => {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model, max_tokens: 8000, messages }),
      });
      return { r, j: await r.json() };
    };
    let { r, j } = await ask(base);
    if (!r.ok) return json({ error: j?.error?.message ?? "api_error" }, r.status === 429 ? 429 : 502);
    let text = (j.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
    if (body.url) console.log("ai answer", JSON.stringify({ model: base, stop: j.stop_reason, start: text.slice(0, 300) }));
    // ייבוא שלא מצא מתכון: ניסיון נוסף אחד עם מודל חזק יותר (עולה מעט יותר, רק במקרים כאלה)
    const strong = Deno.env.get("ANTHROPIC_MODEL_STRONG") ?? "claude-sonnet-5-5";
    if ((body.url || images.length) && /"found"\s*:\s*false/.test(text) && strong !== base) {
      const second = await ask(strong);
      if (second.r.ok) {
        r = second.r; j = second.j;
        text = (j.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
        console.log("ai answer (retry)", JSON.stringify({ model: strong, stop: j.stop_reason, start: text.slice(0, 300) }));
      }
    }
    return json({ text, truncated: j.stop_reason === "max_tokens" });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
