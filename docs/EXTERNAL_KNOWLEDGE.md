# External knowledge: past hackathon projects and upcoming events

**Status:** offline module, synthetic tests only. Nothing here is wired into Discover, Home, Supabase or any production path. Supersedes the matcher in PR #469 (reusing its canonical Devpost URL rules, credited). Claim: PR #468.

## Goal

Make Charleston's past innovations and upcoming events useful when a member describes what they want to change. They are a **complementary source inside Innovation Engine**, not a separate directory. A member who writes *"Older neighbors can't get to their doctor appointments"* should be able to learn that a past CharlestonHacks team built a volunteer-driver app, and that a build weekend is coming up. Native projects and members are still shown first.

## Sources

| Source | Kind | Status |
|---|---|---|
| CharlestonHacks Devpost gallery export (owner-provided CSV) | `historical-project` | Import implemented. Only gallery-visible rows are imported; hidden, blank or unknown visibility is excluded (fail closed). The export is never committed. |
| Upcoming CharlestonHacks events | `upcoming-event` | Record shape and rules implemented. **No authorized source exists in this repository.** |
| Nearify events | `upcoming-event` | Same as above. PR #437 covers event *presence*, not event listings. Nearify's tables here hold presence and peers, not events. |

## Record shape (`scripts/external-knowledge/records.js`)

Each record holds:
- `id`, `kind` and `label`. The label is "Past hackathon project" or "Upcoming event". It never claims a project is active.
- `title`, `summary`, `detail` and `builtWith`, all bounded plain text.
- `source { name, url }`, where `url` is the canonical original page.
- `facts`: only what the source states, plus `activity`, `makersAvailable` and `localEligibility`. These three are always `'unknown'` unless a source verifies them.
- `concepts`: `null`, or `{ terms, generatedBy, model, generatedAt, verified: false }`.

**Import safety:**
- Only an allowlist of columns is ever read: title, URL, tagline, about, built with, visibility and created-at. Names, emails, schools and team fields are ignored and never copied.
- Descriptions are untrusted text. Markup, markdown link targets, control characters, emails and phone numbers are stripped, and the text is bounded. Instructions inside them stay inert data.
- Devpost URLs must be `devpost.com/software/<slug>` or `innovation-engine.devpost.com/submissions/<n>-<slug>`, from #469. They are lowercased, with query and hash dropped, and duplicates collapse to one record.
- Events must be https, on a host the source may use, with a valid start and end. An event that has ended is never imported or offered.
- Nothing creates a member profile or infers who made what.

## Retrieval (`retrieve.js`)

Evidence, strongest first:
1. **The member's own specific words** in the title (×3) or the summary and tools (×2). Light stemming handles flood/flooding and groceries/grocery.
2. **Gemini concepts for this query** matching the record's text or its cached concepts (×2). These are the `searchTerms` Discover already gets from its single `discover-intelligence` request, so **retrieval adds no Gemini requests**.
3. **The member's specific words** matching the record's cached concepts (×1.5).

**Rules:**
- **Broad words don't count alone.** These include community, app, help, local, Charleston, and time words such as weekend or summer. A single broad concept never matches.
- **Abstain without specific evidence.** A score below 3 returns nothing.
- **Native first.** A historical record that duplicates a native project is suppressed, never shown beside it. A duplicate is one with the same normalized title, or whose page the native project names.
- **Limits.** At most 2 past projects and 1 upcoming event are shown.
- **Explained reasons.** Each result carries its reasons. AI-derived reasons say *"suggested by Gemini, not verified"*.

## Gemini enrichment (`enrich.js`)

This reuses the existing `discover-intelligence` setup:
- **Same model list and timeout.** The free-tier model list and the timeout are read from its handler, so there's one source of truth.
- **Same validation.** Output is validated with the same rules as the handler.
- **Same request policy.** One request, no retry, no paid fallback.

**How it works:**
- **At ingestion: one request per batch** of up to 25 records. The 5 gallery records need **one request in total**. Results are cached with model, time, input digest and `verified: false`, and the cache stores concepts, not descriptions.
- **What's sent:** each approved record's title, summary and tools, under a short key. No URL and no person is ever sent.
- **What comes back:** 4–8 short concept phrases per record, about the problem, beneficiaries, skills and domain. No names, and no claims about status or locality.
- **Who runs it:** the owner only, with `--approved`. Tests use a mocked provider and never call Gemini.

**Free-tier data use:** Google may use free-tier inputs to improve its products. Only public gallery descriptions the owner approves for this are sent.

**Embeddings:** the free-tier embedding models aren't part of the existing configuration. Adding one means a new model and endpoint (`embedContent`), and free-tier inputs are also used to improve Google's products. At this scale (5 records, a handful of events), cached concept phrases plus the query's existing concepts are simpler. If the corpus grows past what concept tags handle, embeddings are the next step, as a separate decision.

## Evaluation (`evaluate.js`)

The evaluation compares five setups on the same queries and gold labels:
- **native-only:** Discover's own `projectMatches`, loaded from `assets/js/discover.js`;
- **lexical-469:** the #469 matcher, ported unchanged as a baseline;
- **lexical:** `retrieve.js` without concepts;
- **enriched:** `retrieve.js` with cached record concepts and the query's concepts;
- **native+enriched:** both together.

It measures:
- precision@1, precision and recall;
- false positives and false negatives;
- abstention on irrelevant queries;
- duplicates of native projects shown;
- attribution accuracy;
- historical and upcoming labelling;
- the share of queries with at least one relevant result;
- Gemini requests per query.

### Synthetic fixture (CI)

The fixture is fictional: 10 past projects (one duplicating a native project), 2 upcoming events and 1 past event, 4 native projects, and 20 queries (10 development, 10 held out, including irrelevant ones). **Its concepts are hand-written stand-ins in the shape Gemini returns.** They test the mechanics, not Gemini's quality.

Held-out results, measured before any change prompted by them:

| setup | P@1 | precision | recall | false pos. | abstention | queries helped | duplicates shown |
|---|---|---|---|---|---|---|---|
| native-only | 0 | 0 | 0 | 5 | 1 | 0 | 0 |
| lexical-469 | 0.375 | 0.6 | 0.3 | 2 | 0.5 | 0.375 | 1 |
| lexical | 0.25 | 0.667 | 0.2 | 1 | 1 | 0.25 | 0 |
| enriched | **1** | **1** | **0.9** | **0** | **1** | **1** | 0 |
| native+enriched | 0.625 | 0.643 | 0.9 | 5 | 1 | 1 | 0 |

**Findings:**
- **Time words counted as topics.** The held-out set showed the `lexical` setup matching "Repair things together on a **weekend**" to "Spring Build **Weekend**". Time words are now broad. After that fix, `lexical` has 0 false positives on the same set, but **that set is no longer held out** for this setup. The real export is the next independent test.
- **Native false positives.** Discover's native `projectMatches` offers unrelated projects on shared generic words: "kids" matched the coding club and the mural for a language-access query. This is outside this module's scope and worth a separate look.
- **#469's weaknesses.** Its matcher misses direct topics without stemming ("flood sensors" against "flooding"), drops "AI", matches generic words ("community app"), returns results for "Help people in Charleston", and shows a past project that duplicates a native one.

**Every setup here:** attribution 1.0, labelling 1.0, and **0 Gemini requests per query.**

### Real export (local, owner-run)

1. Put the export somewhere outside the repository.
2. Write `eval.json` (`[{ id, text, relevant: [record ids], split }]`). Write it **before** looking at results, and keep some queries as held out.
3. Optionally, after approval, generate concepts with exactly two requests:
   ```
   node scripts/external-knowledge/enrich.js --records records.json --out concepts.json --approved
   node scripts/external-knowledge/enrich.js --queries eval.json --out query-concepts.json --approved
   ```
4. Run `node scripts/external-knowledge/evaluate.js --csv export.csv --queries eval.json --concepts concepts.json --query-concepts query-concepts.json --split heldout`. It prints aggregates only.

## Not done, and why

- **Wiring into Discover.** This is a sensitive release. It would change what members see, and it needs a reviewed place to store records (a static reviewed file like `data/hpe-published-opportunities.json`, or a table), an independent human review, and owner release authorization.
- **Using the query-time Gemini call to suggest building on or combining past projects.** This changes the production `discover-intelligence` prompt, so it's a separate sensitive change. It would add the top candidate titles to the existing single request, not a new one.
- **Event ingestion.** This waits for an authorized source for CharlestonHacks and Nearify event listings.
- **Rights.** The export's reuse rights, and the makers' consent to being shown and sent to Gemini, are the owner's call.
