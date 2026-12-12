export const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8000";

/**
 * Sign-in settings, read when the app is built. Each value is written out in
 * full so Next.js can put it into the browser code.
 */
export const authSettings = {
  provider: process.env.NEXT_PUBLIC_AUTH_PROVIDER,
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  google: process.env.NEXT_PUBLIC_AUTH_GOOGLE === "true",
};
