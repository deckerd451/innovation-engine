# External knowledge: past hackathon projects and upcoming events

> **Superseded for CharlestonHacks projects (2026-12-08).** Discover now reads
> projects from the database: `published_hackathon_projects()` (migration
> `20261208_hackathon_projects`), showing only projects a team member claimed
> with the owner's claim link and chose to publish, with names and messaging
> opt-in per person. The `DiscoverExternalKnowledge` flag and
> `data/external-knowledge.json` are removed. Admin → Community →
> CharlestonHacks projects makes claim links; the claim flow is
> `assets/js/hackathon-claim.js`. The matching module
> (`assets/js/external-knowledge.js`) and the offline tools below are
> unchanged; the sections below describe the earlier pilot.

**Status:** controlled production pilot candidate. Past CharlestonHacks projects appear in Discover **only for the members listed in the `DiscoverExternalKnowledge` flag** (initially one owner account), from a reviewed file that only an owner-signed production authorization can produce. Everything else stays offline: the evaluation, audit and enrichment tools.

## Pilot

**What a pilot member sees.** After Discover's native results, a section titled **"From past CharlestonHacks projects"** shows at most 2 past projects. Each has:
- the label "Past hackathon project" and a short summary;
- why it fits; reasons from Gemini concepts are marked "not verified";
- its source and a **View on Devpost** link;
- **Useful / Not relevant** buttons.

Nothing is shown when nothing specific matches. The platform-named *Innovation Engine* submission is never shown (context only). Native matching is unchanged and comes first.

**How it works:**
- `assets/js/external-knowledge.js` holds the matching, shared with the offline tools so both run the same code.
- It reads `data/external-knowledge.json`, cached for 5 minutes. A missing file shows nothing, and the next search retries.
- It **adds no Gemini request**: it reuses the concepts this Discover search already received from `discover-intelligence`, when the member opted in.
- Cached record concepts, generated once offline, are optional.

**Publishing the file** (owner):
1. Sign an authorization with `scope: "production"`, listing the gallery-visible projects and fields you authorize for publication in this public repository and use in Discover.
2. Optionally run the 2 enrichment requests with a development key (below).
3. Run `node scripts/external-knowledge/publish.js --csv export.csv [--csv another.csv …] --authorization authorization.json [--concepts concepts.json] --out data/external-knowledge.json`. Give one `--csv` per hackathon; each project keeps its own hackathon as its source.

The file holds only authorized records and fields, plus the authorization's who, when and why. The exports themselves are never committed; the signed authorization is kept in `data/external-knowledge-authorizations/`.

**Hackathon galleries.** Only CharlestonHacks' own galleries are accepted, listed one by one in `HACKATHON_GALLERIES` (`assets/js/external-knowledge.js`) with the name shown as the source: `innovation-engine.devpost.com` (Innovation Engine hackathon 2025) and `harborhack-2026.devpost.com` (HarborHack 2026). A new hackathon is added there deliberately; any other Devpost subdomain is rejected.

**Summaries say what the project does.** A summary is the project's "What it does" (or overview, or problem) section. Inspiration and impact stories, where teammates' names and personal stories tend to appear, are only in the longer `detail`, which is published only when that field is authorized.

**Published 2026-12-03** (authorized by Doug Hamilton; basis: public Devpost gallery submissions to CharlestonHacks-run hackathons, shown with a link back to each project page):
- **15 projects:** 5 from Innovation Engine 2025 and 10 from HarborHack 2026, all gallery-visible. The 4 and 11 hidden or draft submissions were excluded.
- **Fields:** title, summary and tech only.
- **No AI processing:** no Gemini concepts.
- **Review:** the file was checked against every submitter and team-member name, email and school in both exports, and none appear. Submitter, team and email columns are never read.
- **"Innovation Engine" (2025):** context only, because it shares the platform's name.
- **Matching:** "ai" and "agent" now count as broad words. Nearly every HarborHack project uses them, so on their own they match nothing. Summary-only records without concepts lean toward showing nothing rather than a weak match. A search's own Gemini concepts, when the member has opted in, widen what can match.

**Monitoring:**
- **On the pilot member's device**, `DiscoverExternalPilot.report()` in the browser console shows searches, what was shown and on what basis, abstentions, latency (median and maximum), and Useful / Not relevant feedback. It records 0 added Gemini requests. Nothing leaves the device, and `DiscoverExternalPilot.clear()` resets it. The log keeps the last 100 searches, including their text, in this browser's storage, so clear it on a shared browser. `searches` counts each time the results screen is drawn (Back and "show Gemini ideas" redraw it), not distinct searches.
- **Gemini quota on the server:** the existing `discover_reserve_ai` reservations and `discover-intelligence` function logs. The pilot doesn't change them.

**Rollback** (either is enough; no data to clean up):
- set `window.DiscoverExternalKnowledge = { members: [] }` in `index.html`, or delete that line;
- or delete `data/external-knowledge.json`.

Either takes effect after GitHub Pages redeploys. An open tab keeps a successfully read file for up to 5 minutes, so reload the page (or run `DiscoverExternalPilot.refresh()`) to confirm.

**Public data:** once published, `data/external-knowledge.json` can be fetched by anyone, like the rest of the site. The flag decides who sees the section, not who can read the file. So publish only what you'd show publicly, and review the generated file before adding it.

## Goal

Make Charleston's past innovations and upcoming events useful when a member describes what they want to change. They are a **complementary source inside Innovation Engine**, not a separate directory. A member who writes *"Older neighbors can't get to their doctor appointments"* should be able to learn that a past CharlestonHacks team built a volunteer-driver app, and that a build weekend is coming up. Native projects and members are still shown first.

## Sources

| Source | Kind | Status |
|---|---|---|
| CharlestonHacks Devpost gallery export (owner-provided CSV) | `historical-project` | Import implemented and checked on the official export (9 rows: 5 `Submitted (Gallery/Visible)` imported, 4 `Submitted (Hidden)` excluded). Hidden and blank statuses are excluded (fail closed). A status containing `(Gallery/Visible)`, or an explicit public value (`yes`, `true`, `public`, `gallery`) in a Visibility, Published or Gallery column, counts as visible. The export is never committed. |
| Upcoming CharlestonHacks events | `upcoming-event` | Record shape and rules implemented. **No authorized source exists in this repository.** |
| Nearify events | `upcoming-event` | Same as above. PR #437 covers event *presence*, not event listings. Nearify's tables here hold presence and peers, not events. |

## Authorization (`authorization.js`): public visibility is not permission

A record is reused (shown, or used as context) or sent to Gemini **only** when an owner-signed authorization lists it for that purpose, with its allowed fields.

**The signed file:**
- **Signature:** `authorizedBy`, `authorizedAt`, `basis` and `scope` (`offline-evaluation` or `production`). An unsigned or invalid authorization authorizes nothing. "Signed" means these fields are filled in by the owner; it is a record of the decision, not a cryptographic signature.
- **Per record:** `reuse`, `aiProcessing` and `fields`, a subset of `title`, `summary` and `builtWith`. Optionally `recommend: false` with a `contextReason`.
- **Default:** deny.

`draftAuthorization()` lists every imported record with all rights off, for the owner to review and sign. Every result carries its source, original URL, who authorized it and in which scope.

## Context only

A record can be **context-only**. It's still found and attributed for HPE/HPOE context, never offered as a recommendation:
- **Built in:** a past project with the platform's own name, *Innovation Engine*, is context-only. It's prior work worth knowing about, but not something to recommend against the native platform. The match is on that exact name; variants such as "Innovation Engine 2.0" need the owner's flag below.
- **By the owner:** the authorization can mark any record context-only, with a reason.

### Where authorization is enforced

| Entry point | Enforcement |
|---|---|
| `knowledge.createKnowledge()`: `recommend`, `context`, `payloadForGemini` | Only records an authorization grants. An invalid or unsigned one grants nothing. |
| `retrieve()`, and so `evaluate()` and every comparison setup | Skips any record without granted reuse rights (`rights.reuse`). |
| `aiPayload()` | Only records with reuse **and** AI-processing rights, only their authorized fields. It registers each entry it issues. |
| `enrich.buildRequest('records', …)` | Refuses any entry `aiPayload()` didn't issue, so hand-built or copied entries can't be sent. |
| `enrich.js` command (`--csv`, `--records`) | Requires `--authorization` and a valid signature. Sends only `aiPayload()`. |
| `evaluate.js` and `audit-concepts.js` commands | Require `--authorization` and a valid signature. |
| `enrich.js --queries` | Not applicable: it sends evaluation sentences written for the test, never project records or member data. |
| `importDevpostCsv()`, `fromEvent()` | Ingestion only. They read and normalize data and attach no rights, so their output can't be reused or sent until it's authorized. |

The synthetic test fixture is authorized the same way, by a signed synthetic authorization. There's no bypass flag.

## Shared interface (`knowledge.js`): Discover and HPE/HPOE

`createKnowledge({ records, authorization, concepts, nativeProjects })` returns:
- **`recommend(aspiration, { queryConcepts })`:** for Discover. At most 2 past projects and 1 upcoming event, never a context-only record or a duplicate of a native project.
- **`context(aspiration, { queryConcepts })`:** for HPE/HPOE. Relevant records, each marked `use: 'recommendation'` or `use: 'context'`, with attribution and its reason. These can inform an HPE pathway explanation ("a past team tried this"), an HPOE plan's prerequisites or prior art, or an upcoming event as a place to start.
- **`payloadForGemini()`:** exactly the authorized records and fields.

Wiring any of these into a production path is a separate sensitive release.

## Record shape (`scripts/external-knowledge/records.js`)

Each record holds:
- `id`, `kind` and `label`. The label is "Past hackathon project" or "Upcoming event". It never claims a project is active.
- `title`, `summary`, `detail` and `builtWith`, all bounded plain text.
- `source { name, url }`, where `url` is the canonical original page.
- `facts`: only what the source states, plus `activity`, `makersAvailable` and `localEligibility`. These three are always `'unknown'` unless a source verifies them.
- `concepts`: `null`, or `{ terms, generatedBy, model, generatedAt, verified: false }`.

**Import safety:**
- Only an allowlist of columns is ever read: title, URL, tagline, about, built with, project status and created-at. Names, emails, schools and team fields are ignored and never copied.
- **"About the project" is free text, and can hold personal details even in an export described as without PII.** The official one includes a contact email and phone number in one visible project, and team members' names in another. Only its describing sections are used: what it does, overview, the problem, inspiration and impact. Without headings, only the first paragraph is used, which can still name people. Emails, phone numbers, common bare links and @handles are removed from titles and descriptions, and tools that look like links or numbers are dropped, but names in prose are not, so **review the generated file before publishing it**. Team, contact, build, deployment, cost and roadmap sections are never read. On the official export, none of its emails, phone number, team names, other people's names or colleges reach a record, and neither do any hidden project's details.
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

**Free-tier data use:** Google may use free-tier inputs to improve its products. Only records whose authorization grants `aiProcessing`, and only their authorized fields, are sent. `--authorization` is required, and `--dry-run` writes the exact request without sending it or needing a key.

**Model check (2026-12-01, no production change).** `discover-intelligence`'s list includes `gemini-3.5-flash-lite`. Google documents it as a current stable model, and the pricing page lists it. Production function logs for the past 24 hours show successful responses (HTTP 200) and only overload (503), transport and daily-limit (429) failures, with no model-not-found (404). The configured model's identity is in a secret and wasn't read. These evaluation commands use `gemini-3.1-flash-lite`, whose free tier is confirmed on the pricing page.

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

### Concept quality (`audit-concepts.js`)

Recall alone can reward concepts that are wrong. Every Gemini concept is checked against the record's own text:

| Flag | Meaning |
|---|---|
| grounded / partly-grounded / inferred | How many of its specific words appear in the record's own text. *Inferred* is plausible but unverified. |
| `unsupported-claim` | Asserts status, funding, users, awards, partners, a place or an institution that the text never mentions (e.g. "award-winning", "charleston startup"). |
| `generic` | No specific word ("community platform"). |
| `low-discrimination` | Fits most records, so it can't tell them apart. |
| `drift` | Nothing in this record's text supports it, while another record's text does, or another record carries it (e.g. "food rescue" on a flood project). Related records sharing a grounded concept isn't drift. |

Query concepts are checked for `generic` and `unsupported-claim` against the member's own words, so a place they named isn't a claim. Every false positive is attributed to the member's words or to an AI concept alone, noting whether a flagged concept was involved. Concepts are never shown to members as facts, and flagged ones are review material for deciding whether enrichment is good enough to use.

### Real export (local, owner-run)

1. Put the export somewhere outside the repository.
2. Write `eval.json` (`[{ id, text, relevant: [record ids], split }]`). Write it **before** looking at results, and keep some queries as held out.
**Use a separate development key.** Don't use the production credential:
- **Create a new key in a new project.** In Google AI Studio, choose **Get API key**, then **Create API key in new project**. Keep billing off, so the project stays on the free tier, and confirm the free tier in AI Studio.
- **Data use:** free-tier inputs may be used by Google to improve its products, so only authorized public fields are sent.
- **Nothing else changes:** the commands read the model list and timeout from `discover-intelligence` and take the key from `GEMINI_API_KEY`. Production settings aren't touched.

3. Sign `authorization.json`. Start from `draftAuthorization()`, then fill in `authorizedBy`, `authorizedAt` and `basis`, and set the rights.
4. After approval, generate concepts with exactly two requests:
   ```
   node scripts/external-knowledge/enrich.js --csv export.csv --authorization authorization.json --out concepts.json --approved
   node scripts/external-knowledge/enrich.js --queries eval.json --out query-concepts.json --approved
   ```
5. Audit the concepts: `node scripts/external-knowledge/audit-concepts.js --csv export.csv --authorization authorization.json --concepts concepts.json --queries eval.json --query-concepts query-concepts.json`.
6. Run `node scripts/external-knowledge/evaluate.js --csv export.csv --authorization authorization.json --queries eval.json --native native.json --concepts concepts.json --query-concepts query-concepts.json --split heldout`. It prints aggregates only, including `contextRecall` and `contextRecommended`.

### Official export (run locally on 2026-12-01; aggregates only)

**Setup:**
- The 5 gallery-visible submissions.
- The 4 live native projects, read from production and used locally only.
- 18 queries written **before** any run, with no access to ChatGPT's queries:
  - development: 4 direct-topic, 4 natural-language and 2 irrelevant;
  - held out: 5 natural-language and 3 irrelevant.
- **No Gemini concepts yet**, so `enriched` here equals `lexical`.

| split | setup | P@1 | precision | recall | false pos. | abstention |
|---|---|---|---|---|---|---|
| dev | native-only | 0 | 0 | 0 | 1 | 1 |
| dev | lexical-469 | 0.75 | 0.857 | 0.75 | 1 | 1 |
| dev | lexical | 0.75 | 0.857 | 0.75 | 1 | 1 |
| held out | native-only | 0 | 0 | 0 | 3 | 1 |
| held out | lexical-469 | 0.6 | 0.5 | 0.6 | 3 | 0.667 |
| held out | lexical | 0 | — | 0 | 0 | 1 |

**Findings:**
- **Direct topics work for both matchers.** All 4 direct-topic queries return the intended project first. This confirms #469's report.
- **Natural language is weak for both.** Both miss 2 of 4 development-set natural-language queries. This confirms the conceptual gap #469 reported.
- **#469's held-out recall partly rests on coincidence.** One correct match came only from the words "their" and "way". The same rule returns two unrelated projects for "Help people in Charleston".
- **`lexical` here abstains when only one specific word lands in the description.** It returned no false positives, but also nothing. That's the intended conservative fallback, so recall on natural language has to come from concepts, not a looser keyword threshold.
- **Native projects don't cover these needs.** Native-only found nothing relevant. Its false positives come from generic words.
- **Not run: the semantic layer.** It needs 2 Gemini requests (records about 720 tokens, plus the 18 queries), run by the owner after approval. A dry run of the records request confirmed it contains no URLs, emails or phone numbers.
- **Corpus caveat.** All 5 visible submissions are connection or directory platforms, close to Innovation Engine's own purpose, and one shares its name. This limits how much new ground the current corpus can open for members.

## Toward combinations in HPE/HPOE

The aim is wider than finding a past project. It's helping HPE/HPOE **combine** a member's aspiration and capabilities with community needs, other members' capabilities and what has been tried before, to propose possibilities nobody listed. `context()` provides the historical side in a combinable form:
- **Attributed records**, each marked recommendation or context, with the reason.
- **Concepts**, each tied to its grounding: what the record said, and what Gemini read into it, flagged and unverified.

A combination step, not built yet, would join these with HPOE's capability and need structures. For example: *this past project built X, a member lists Y, a current need is Z*, so a possibility is to extend X with Y for Z. It would keep each part's provenance, never assert that a past team is available, and go through the existing HPOE evaluation and release gates. External records stay **inputs to** combinations, never outputs claimed as facts.

## Event adapters

`fromEvent(row, 'charlestonhacks' | 'nearify')` is ready for an authorized structured source:
- **Links:** https only, on hosts the source may use.
- **Dates:** a valid start and end are required, and past events are dropped.
- **No other path:** there's no scraping and no event record outside the fictional test fixture. Real events wait for an authorized feed and an authorization entry like any other record.

## Not done, and why

- **Wiring into Discover.** This is a sensitive release. It would change what members see, and it needs a reviewed place to store records (a static reviewed file like `data/hpe-published-opportunities.json`, or a table), an independent human review, and owner release authorization.
- **Using the query-time Gemini call to suggest building on or combining past projects.** This changes the production `discover-intelligence` prompt, so it's a separate sensitive change. It would add the top candidate titles to the existing single request, not a new one.
- **Event ingestion.** This waits for an authorized source for CharlestonHacks and Nearify event listings.
- **Rights.** The export's reuse rights, and the makers' consent to being shown and sent to Gemini, are the owner's call.
