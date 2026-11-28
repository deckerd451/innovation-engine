import { createClient } from "npm:@supabase/supabase-js@2.49.4";
import { createHandler } from "./handler.ts";

const auth = { persistSession: false, autoRefreshToken: false };
Deno.serve(createHandler({
  env: (name) => Deno.env.get(name),
  async authenticate(url, anon, token) {
    const { data, error } = await createClient(url, anon, { auth }).auth
      .getUser(token);
    return error ? null : data.user?.id ?? null;
  },
  async reserve(url, service, actor) {
    const { data, error } = await createClient(url, service, { auth })
      .rpc("hpoe_reserve_generation", { p_actor: actor });
    return error ? null : data === true;
  },
  fetch,
}));
