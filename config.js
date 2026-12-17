// הגדרות החיבור ל-Supabase. מעתיקים את שני הערכים מ-Supabase:
// Project Settings → API (או Connect) → Project URL ו-anon public key.
// המפתח הציבורי (anon) מיועד להיות גלוי בדפדפן; ההגנה על הנתונים היא בהרשאות שבקובץ schema.sql.
window.BAKE_CONFIG = {
  SUPABASE_URL: "https://rmjzsvkfivtzgnaxmext.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJtanpzdmtmaXZ0emduYXhtZXh0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTc0ODE2MDQsImV4cCI6MjExMzA1NzYwNH0.tdsHMNrNwFWVSmS-iLq9rQqu9uYwl7o8r-av64eacxI",
  // עוזר ה-AI: פועל דרך הפונקציה ב-Supabase (Edge Functions).
  AI_ENABLED: true,
  AI_FUNCTION: "smooth-worker"
};
