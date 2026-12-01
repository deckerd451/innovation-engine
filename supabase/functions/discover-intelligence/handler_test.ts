import { createHandler, CONSENT_VERSION, FREE_TEXT_MODELS, minimize, PROVIDER_TIMEOUT_MS, validate, validatePlan } from "./handler.ts";
import type { Dependencies } from "./handler.ts";
import { deepStrictEqual, equal, match, ok } from "node:assert/strict";

const good = {
  reflection: "It sounds like you want to help more kids in your neighborhood read.",
  approaches: [
    { title: "Join existing reading programs", why: "Adds your time where structure exists.", firstStep: "Ask a local library how volunteers help.", searchTerms: ["Literacy", "tutoring"],
      plan: { success: "You know how volunteers help kids read nearby.", question: "Which nearby programs take new reading volunteers?", steps: ["List places kids already read nearby", "Ask one of them how volunteers help", "Try one session and note what worked"] } },
    { title: "Start a small book swap", why: "Low cost and visible quickly.", firstStep: "Collect ten books from neighbors.", searchTerms: ["community organizing", "events"] },
  ],
  searchTerms: ["education", "mentoring"],
};
const modelReply = (value: unknown, status = 200, finishReason = "STOP") =>
  new Response(JSON.stringify({ candidates: [{ finishReason, content: { parts: [{ thought: true, text: "x" }, { text: JSON.stringify(value) }] } }] }), { status });

const env: Record<string, string> = {
  SUPABASE_URL: "https://x.supabase.co", SUPABASE_ANON_KEY: "anon", SUPABASE_SERVICE_ROLE_KEY: "service",
  GEMINI_API_KEY: "secret-key", DISCOVER_GEMINI_MODEL: "gemini-3.1-flash-lite",
  DISCOVER_AI_ENABLED: "true", DISCOVER_AI_FREE_TIER_CONFIRMED: "true",
};
function setup(over: Partial<Record<string, string | undefined>> = {}, opts: { reserve?: boolean | null; reply?: Response; actor?: string | null } = {}) {
  const sent: { url: string; body: string }[] = [];
  const deps: Dependencies = {
    env: (name) => (name in over ? over[name] : env[name]),
    authenticate: () => Promise.resolve(opts.actor === undefined ? "user-1" : opts.actor),
    reserve: () => Promise.resolve(opts.reserve === undefined ? true : opts.reserve),
    fetch: ((url: string, init: RequestInit) => {
      sent.push({ url, body: String(init.body) });
      return Promise.resolve(opts.reply ?? modelReply(good));
    }) as typeof fetch,
  };
  return { handler: createHandler(deps), sent };
}
const request = (body: unknown, auth = "Bearer token") =>
  new Request("https://f.test", { method: "POST", headers: auth ? { Authorization: auth } : {}, body: JSON.stringify(body) });
const ask = { aspiration: "I want to help kids read. Email me at jo@example.com or 843 555 0100, see www.example.org/kids", consent: CONSENT_VERSION };

Deno.test("fails closed unless enabled, free tier confirmed and a free-text model", async () => {
  for (const over of [{ DISCOVER_AI_ENABLED: undefined }, { DISCOVER_AI_FREE_TIER_CONFIRMED: "false" }, { DISCOVER_GEMINI_MODEL: "gemini-3.1-pro-preview" }, { DISCOVER_GEMINI_MODEL: "gemini-2.5-flash" }, { DISCOVER_GEMINI_MODEL: "gemini-3.5-flash" }, { GEMINI_API_KEY: undefined }]) {
    const { handler, sent } = setup(over);
    equal((await handler(request(ask))).status, 503);
    equal(sent.length, 0);
  }
  deepStrictEqual([...FREE_TEXT_MODELS], ["gemini-3.5-flash-lite", "gemini-3.1-flash-lite", "gemini-2.5-flash-lite"]);
});

Deno.test("requires sign-in, exact body and consent; quota is enforced before any provider call", async () => {
  let t = setup();
  equal((await t.handler(request(ask, ""))).status, 401);
  t = setup({}, { actor: null });
  equal((await t.handler(request(ask))).status, 401);
  t = setup();
  equal((await t.handler(request({ ...ask, profile: { skills: ["x"] } }))).status, 400);
  equal((await t.handler(request({ aspiration: "hi", consent: "research" }))).status, 400);
  equal((await t.handler(request({ aspiration: "x".repeat(401), consent: CONSENT_VERSION }))).status, 400);
  t = setup({}, { reserve: false });
  equal((await t.handler(request(ask))).status, 429);
  t = setup({}, { reserve: null });
  equal((await t.handler(request(ask))).status, 503);
  equal(t.sent.length, 0);
});

Deno.test("sends only the minimized aspiration and returns validated suggestions", async () => {
  const { handler, sent } = setup();
  const response = await handler(request(ask));
  equal(response.status, 200);
  const body = await response.json();
  equal(body.verified, false);
  deepStrictEqual(body.suggestions.approaches[0].searchTerms, ["literacy", "tutoring"]);
  equal(body.suggestions.approaches[0].plan.steps.length, 3);
  equal(body.suggestions.approaches[1].plan, null);
  equal(sent.length, 1);
  ok(!sent[0].body.includes("jo@example.com") && !sent[0].body.includes("555"));
  match(sent[0].body, /see \[link removed\]/);
  ok(!/www\./.test(sent[0].body));
  ok(!sent[0].body.includes("secret-key"));
  match(sent[0].body, /I want to help kids read/);
});

Deno.test("waits up to 20 seconds for one provider request; overload is retryable", async () => {
  equal(PROVIDER_TIMEOUT_MS, 20_000);
  const { handler, sent } = setup({}, { reply: new Response("", { status: 503 }) });
  const response = await handler(request(ask));
  equal(response.status, 502);
  equal((await response.json()).retryable, true);
  equal(sent.length, 1);
});

Deno.test("provider failures and invalid output never reach the member", async () => {
  for (const reply of [new Response("", { status: 402 }), new Response("", { status: 503 }), modelReply(good, 200, "MAX_TOKENS"), modelReply({ ...good, approaches: good.approaches.slice(0, 1) })]) {
    equal((await setup({}, { reply }).handler(request(ask))).status, 502);
  }
});

Deno.test("plans carry no dates, deadlines or commitments", () => {
  const plan = { success: "Ten neighbors have shared one idea.", question: "Where do neighbors already gather?", steps: ["Walk the block and note gathering spots", "Ask three neighbors what they would join", "Meet on Saturday at 10:00", "Write up the two most common ideas", "Share the list with neighbors who replied"] };
  deepStrictEqual(validatePlan(plan)?.steps, ["Walk the block and note gathering spots", "Ask three neighbors what they would join", "Write up the two most common ideas", "Share the list with neighbors who replied"]);
  equal(validatePlan({ ...plan, success: "Finished by December 15" }), null);
  equal(validatePlan({ ...plan, steps: ["Book the hall, deposit $50", "The library has confirmed a room", "Ask a neighbor"] }), null);
});

Deno.test("validate drops links, markup and malformed terms", () => {
  equal(validate({ ...good, reflection: "See https://x.test" }), null);
  const v = validate({ ...good, searchTerms: ["ok term", "<b>", "a".repeat(41), 3] });
  deepStrictEqual(v?.searchTerms, ["ok term"]);
  equal(minimize("Call +1 (843) 555-0100 or a@b.co, see https://x.y"), "Call [number removed] or [email removed], see [link removed]");
});
