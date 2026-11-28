const fields = [
  "title",
  "firstAction",
  "capability",
  "outputAsset",
  "nextOpportunity",
  "nextInputAsset",
  "nextUsesCapability",
  "constraints",
] as const;
const scenario =
  "Fictional adults: A wants to learn data visualization and has basic spreadsheet skills. B wants to improve a fictional community food pantry's inventory planning and knows its workflow. C wants to learn to teach digital skills. They have two hours each, a laptop and fabricated inventory data. No real commitments or resources are verified.";
function valid(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  return Object.keys(v).length === fields.length &&
    fields.every((k) =>
      typeof v[k] === "string" && (v[k] as string).trim().length > 0 &&
      (v[k] as string).length <= 1200
    ) &&
    v.outputAsset === v.nextInputAsset && v.capability === v.nextUsesCapability;
}
const cors = {
  "Access-Control-Allow-Origin": "https://deckerd451.github.io",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const reply = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
export interface Dependencies {
  env: (name: string) => string | undefined;
  authenticate: (
    url: string,
    anon: string,
    token: string,
  ) => Promise<string | null>;
  reserve: (
    url: string,
    service: string,
    actor: string,
  ) => Promise<boolean | null>;
  fetch: typeof fetch;
}
export function createHandler(
  deps: Dependencies,
): (req: Request) => Promise<Response> {
  return async (req) => {
    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    if (req.method !== "POST") return reply(405, { error: "POST required" });
    try {
      const url = deps.env("SUPABASE_URL"),
        anon = deps.env("SUPABASE_ANON_KEY"),
        service = deps.env("SUPABASE_SERVICE_ROLE_KEY");
      const key = deps.env("GEMINI_API_KEY"),
        model = deps.env("HPOE_GEMINI_MODEL");
      if (
        !url || !anon || !service || !key || !model ||
        !/^gemini-[a-z0-9.-]+$/.test(model) ||
        deps.env("HPOE_SYNTHETIC_ENABLED") !== "true"
      ) return reply(503, { error: "Pilot unavailable" });
      const token = req.headers.get("Authorization")?.match(/^Bearer (\S+)$/i)
        ?.[1];
      if (!token) return reply(401, { error: "Authentication required" });
      const actor = await deps.authenticate(url, anon, token);
      if (!actor) return reply(401, { error: "Authentication required" });
      const reader = req.body?.getReader();
      if (!reader) return reply(400, { error: "Synthetic selector required" });
      let size = 0, raw = "";
      const decoder = new TextDecoder();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 256) {
          await reader.cancel();
          return reply(413, { error: "Request too large" });
        }
        raw += decoder.decode(value, { stream: true });
      }
      raw += decoder.decode();
      let body;
      try {
        body = JSON.parse(raw);
      } catch {
        return reply(400, { error: "Invalid request" });
      }
      if (
        !body || Object.keys(body).length !== 1 ||
        body.operation !== "synthetic"
      ) return reply(400, { error: "Synthetic selector required" });
      const reserved = await deps.reserve(url, service, actor);
      if (reserved === null) return reply(503, { error: "Pilot unavailable" });
      if (!reserved) {
        return reply(403, { error: "Not eligible or quota exhausted" });
      }
      const properties = Object.fromEntries(
        fields.map((k) => [k, { type: "STRING" }]),
      );
      let result: Response;
      try {
        result = await deps.fetch(
          "https://generativelanguage.googleapis.com/v1beta/models/" + model +
            ":generateContent",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "x-goog-api-key": key,
            },
            signal: AbortSignal.timeout(25000),
            body: JSON.stringify({
              contents: [{
                parts: [{
                  text: scenario +
                    " Generate one feasible collaborative developmental opportunity and a subsequent opportunity that reuses the first output asset and learned capability. Include an achievable first action and material constraints. Describe what participants would need to verify before claiming the skill or reusing the asset. All outcomes are hypothetical. Repeat outputAsset exactly in nextInputAsset and capability exactly in nextUsesCapability.",
                }],
              }],
              generationConfig: {
                responseMimeType: "application/json",
                responseSchema: {
                  type: "OBJECT",
                  properties,
                  required: fields,
                },
                maxOutputTokens: 2048,
              },
            }),
          },
        );
      } catch {
        console.warn("HPOE provider transport failure");
        return reply(502, {
          error: "Model temporarily unavailable",
          retryable: true,
        });
      }
      if (!result.ok) {
        console.warn("HPOE provider HTTP status", result.status, model);
        return reply(502, {
          error: "Model request unsuccessful",
          retryable: result.status === 503 || result.status === 429,
          providerStatus: result.status,
        });
      }
      try {
        const response = await result.json();
        const candidate = response.candidates?.[0];
        if (candidate?.finishReason !== "STOP") {
          console.warn("HPOE incomplete model response");
          return reply(502, { error: "Incomplete model response" });
        }
        const proposal = JSON.parse(
          candidate.content.parts.filter((p: { thought?: boolean }) =>
            !p.thought
          ).map((p: { text?: string }) => p.text || "").join(""),
        );
        if (!valid(proposal)) {
          console.warn("HPOE proposal validation failed");
          return reply(502, { error: "Invalid model response" });
        }
        return reply(200, { synthetic: true, verified: false, proposal });
      } catch {
        console.warn("HPOE unreadable model response");
        return reply(502, { error: "Invalid model response" });
      }
    } catch {
      return reply(503, { error: "Pilot unavailable" });
    }
  };
}
