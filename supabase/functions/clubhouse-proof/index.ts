import { verifier } from "./verifier.mjs";

Deno.serve(verifier({
  ie: Deno.env.get("SUPABASE_URL"),
  service: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  anon: Deno.env.get("SUPABASE_ANON_KEY"),
  nearPublic: Deno.env.get("NEARIFY_PUBLISHABLE_KEY"),
}));
