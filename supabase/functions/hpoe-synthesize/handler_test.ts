import { createHandler } from "./handler.ts";
import type { Dependencies } from "./handler.ts";
import { deepStrictEqual, equal, match } from "node:assert/strict";

const proposal = {
  title: "Fictional inventory workshop",
  firstAction: "Make one chart",
  capability: "Charting",
  outputAsset: "Guide",
  nextOpportunity: "Teach charting",
  nextInputAsset: "Guide",
  nextUsesCapability: "Charting",
  constraints: "Two hours",
};
const proposalResponse = (value: unknown = proposal) =>
  Response.json({
    candidates: [{
      finishReason: "STOP",
      content: {
        parts: [
          { thought: true, text: "ignored" },
          { text: JSON.stringify(value) },
        ],
      },
    }],
  });

for (
  const test of [
    { name: "disabled", status: 503, disabled: true },
    { name: "preflight", status: 204, method: "OPTIONS" },
    { name: "invalid method", status: 405, method: "GET" },
    { name: "missing token", status: 401, missingToken: true },
    { name: "invalid account", status: 401, invalidAccount: true },
    {
      name: "private data rejected",
      status: 400,
      body: '{"operation":"synthetic","member":"private"}',
    },
    { name: "size capped", status: 413, body: "x".repeat(257) },
    { name: "quota denied", status: 403, denied: true, reserve: true },
    { name: "upstream overloaded", status: 502, upstream: 503, reserve: true },
    {
      name: "upstream rate limited",
      status: 502,
      upstream: 429,
      reserve: true,
    },
    { name: "model unavailable", status: 502, upstream: 404, reserve: true },
    { name: "transport error", status: 502, transport: true, reserve: true },
    {
      name: "invalid provider body",
      status: 502,
      malformed: true,
      reserve: true,
    },
    { name: "broken chain", status: 502, invalidChain: true, reserve: true },
    { name: "valid", status: 200, reserve: true },
  ]
) {
  Deno.test(test.name, async () => {
    let reservations = 0;
    let providerCalls = 0;
    const env: Record<string, string> = {
      SUPABASE_URL: "https://project.example",
      SUPABASE_ANON_KEY: "anon",
      SUPABASE_SERVICE_ROLE_KEY: "service",
      GEMINI_API_KEY: "fictional-secret",
      HPOE_GEMINI_MODEL: "gemini-3.1-flash-lite",
      HPOE_SYNTHETIC_ENABLED: String(!test.disabled),
    };
    const dependencies: Dependencies = {
      env: (name) => env[name],
      authenticate: async (_url, _key, token) => {
        equal(token, "fictional-session");
        return test.invalidAccount ? null : "private-account-id";
      },
      reserve: async (_url, _key, actor) => {
        equal(actor, "private-account-id");
        reservations++;
        return !test.denied;
      },
      fetch: async (url, options) => {
        providerCalls++;
        match(String(url), /gemini-3\.1-flash-lite:generateContent$/);
        const payload = JSON.parse(String(options?.body));
        match(payload.contents[0].parts[0].text, /Fictional adults/);
        equal(payload.generationConfig.responseMimeType, "application/json");
        equal(JSON.stringify(payload).includes("private-account-id"), false);
        if (test.transport) throw new TypeError("network unavailable");
        if (test.upstream) {
          return new Response("untrusted provider text", {
            status: test.upstream,
          });
        }
        if (test.malformed) return new Response("unreadable");
        return proposalResponse(
          test.invalidChain
            ? { ...proposal, nextInputAsset: "Other" }
            : proposal,
        );
      },
    };
    const method = test.method ?? "POST";
    const response = await createHandler(dependencies)(
      new Request("https://project.example", {
        method,
        headers: test.missingToken
          ? {}
          : { Authorization: "Bearer fictional-session" },
        body: method === "POST"
          ? test.body ?? '{"operation":"synthetic"}'
          : undefined,
      }),
    );
    equal(response.status, test.status);
    equal(
      response.headers.get("Access-Control-Allow-Origin"),
      "https://deckerd451.github.io",
    );
    equal(reservations, test.reserve ? 1 : 0);
    equal(providerCalls, test.reserve && !test.denied ? 1 : 0);
    if (test.upstream) {
      deepStrictEqual(await response.json(), {
        error: "Model request unsuccessful",
        retryable: [429, 503].includes(test.upstream),
        providerStatus: test.upstream,
      });
    }
    if (test.status === 200) {
      deepStrictEqual(await response.json(), {
        synthetic: true,
        verified: false,
        proposal,
      });
    }
  });
}
