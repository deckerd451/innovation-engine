# Innovation Engine: Human Potential Architecture

**Status:** canonical product and architecture synthesis, proposed for owner review. It describes what exists, what does not, and what to build next. It changes no code, schema, data, flag or setting.

**Reconciled against** (all on 2026-11-30):
- `deckerd451/innovation-engine` main at `a142f4e` (#446 merged at 19:10 UTC; GitHub Pages deployed 19:11 UTC).
- `deckerd451/nearify-ios` main at `ef5e267`.
- The live Supabase project `mqbsjlgnsirqsmfnreqd`, read-only.

**Updated 2026-12-07** against main at `02ab5413` and the live project. Discover (#449–#467, #483) now implements Listen → Reflect → Reframe → Discover → Act for every member. Its optional Gemini step sends only the member's sentence, and only after that member says yes. #435, #437, #438 and #439 are merged, with their migrations applied. Sections 1, 4, 15 and 16 mark what changed; the rest still describes the state on 2026-11-30.

**Supersedes:** nothing. It links the existing charters, protocols and PRs in the [source map](#19-source-map) and is the place to resolve conflicts between them.

---

## Contents

1. [Summary](#1-summary)
2. [Product thesis, mission and non-goals](#2-product-thesis-mission-and-non-goals)
3. [The human potential model](#3-the-human-potential-model)
4. [The intelligence lifecycle](#4-the-intelligence-lifecycle)
5. [The six architectural layers](#5-the-six-architectural-layers)
6. [The three product experiences](#6-the-three-product-experiences)
7. [Mobile-first experience strategy](#7-mobile-first-experience-strategy)
8. [How existing capabilities contribute](#8-how-existing-capabilities-contribute)
9. [Data and evidence model](#9-data-and-evidence-model)
10. [Consent, authorization, visibility, provenance, expiration, correction and revocation](#10-consent-authorization-visibility-provenance-expiration-correction-and-revocation)
11. [Discovering combinations without unsupported assumptions](#11-discovering-combinations-without-unsupported-assumptions)
12. [From possibility to reusable community knowledge](#12-from-possibility-to-reusable-community-knowledge)
13. [Measurement](#13-measurement)
14. [The first demonstrable experience](#14-the-first-demonstrable-experience)
15. [Implementation reality register](#15-implementation-reality-register)
16. [Recommended sequence of work](#16-recommended-sequence-of-work)
17. [Open owner decisions and technical risks](#17-open-owner-decisions-and-technical-risks)
18. [Production snapshot](#18-production-snapshot)
19. [Source map](#19-source-map)

---

## 1. Summary

**What exists.** Innovation Engine is a static web app on GitHub Pages with a shared Supabase database. It has working, tested pieces:

- people, skills, connections, projects, tasks and opportunities;
- a deterministic Daily Brief that turns the member's own records into labelled evidence (#427–#431);
- a single-column Home with an attention list and labelled activity (#442–#446);
- a pair-private, consent-checked collaboration workflow with jointly confirmed outcomes (HPOE, #443/#444), live for a 3-account audience;
- a reviewed, public list of 27 Charleston volunteer pathways (#370);
- a deterministic assistance engine with 7 playbooks;
- an evidence model that never promotes one level to another.

**What did not exist on 2026-11-30, and has since shipped.** On Nov 30 no component listened to what a person wants to change, reflected it back, offered other ways to see it and connected it to real, authorized possibilities. Since then, **Discover** does this (`assets/js/discover.js`; #449, #451, #453, #455, #456, #467, #483). It is deterministic by default. The member can opt in to the `discover-intelligence` Edge Function, which sends only their sentence to Gemini; the consent asks once per member, can be switched off, and is stored on the device. Gemini's suggestions are labelled and tied to real listings. The Daily Brief still matches listed terms. Outside Discover, the AI parts remain fictional (the Gemini synthetic pilot) or offline simulations. The HPOE capability-generation confirmation (#419) was **not confirmed**: plan-and-hold remains the offline baseline. Nearify's passive proximity is paused. Since #437 (applied 2026-12-03), its presence path requires authorization.

**Use is very small, and nothing is proven yet.** In the last 30 days, 4 distinct members recorded activity. There are 2 HPOE collaborations, 1 with a jointly confirmed first action, and 0 reusable outcomes. That is activity, not evidence of impact.

**Recommendation.** The first milestone is one real person moving from "I want to change something" to one chosen, supported action, with a real Charleston possibility behind it ([section 14](#14-the-first-demonstrable-experience)). It reuses what exists and adds no tables. Test it first with a facilitator in the loop, before any model provider is approved for member-authored text.

---

## 2. Product thesis, mission and non-goals

**Thesis.** Every community contains more capability than it knows how to mobilize. Innovation Engine helps people discover, combine and apply that capability to improve the world around them.

**Mission.** An intelligence layer that helps people and communities discover what they could accomplish, understand what makes it possible, and mobilize capabilities and relationships to make it happen. It preserves each person's agency and privacy. This extends the HPE charter's mission: "Expand voluntary opportunities to belong, grow, exercise agency and contribute."

**The distinctive value** is helping a person see a possibility they could not readily see alone, then making the next real step easy. It is not more information about the person or the network.

**Non-goals.** Each is enforced by an existing decision or safeguard.

| Not this | Why, and where it is already decided |
| --- | --- |
| A social network or follower graph | Relationships are means to action. Proximity is not consent ([evidence adapter](../assets/js/intelligence/evidence-adapter.js)). |
| A professional directory | A listed skill is a declaration, not a demonstrated capability ([section 9](#9-data-and-evidence-model)). |
| A volunteer marketplace | Published pathways send people to providers; providers confirm eligibility and placement ([HPE provider evidence](HPE_PROVIDER_EVIDENCE_2026-11-26.md)). |
| Project-management software | Tasks exist to support action, not to manage teams. |
| A chatbot added to the interface | The AI asks, reflects and explains; it does not replace the experience ([section 7](#7-mobile-first-experience-strategy)). |
| Scoring people | No psychological profiling, risk prediction, sensitive-trait inference or public individual scores ([HPE charter](HUMAN_POTENTIAL_ENGINE.md)). XP is never evidence ([XP](XP_UNTRUSTED_DISPLAY_DATA.md)). |
| Engagement optimization | No streaks, pressure or notifications by default; clicks and time on site are never outcomes ([HPE experience contract](HPE_EXPERIENCE_CONTRACT.md)). |
| Replacing paid work or required services | No substitution of unpaid labor for paid work. Access to support never depends on participation ([HPE charter](HUMAN_POTENTIAL_ENGINE.md)). |

---

## 3. The human potential model

These are the eight things the system reasons about. Each has one rule about where it may come from. Most already have a home in the database. Making the model real is mainly a matter of **using these sources honestly, not adding fields**.

| Element | Meaning | May come from | Must never come from | Where it lives today | State |
| --- | --- | --- | --- | --- | --- |
| **Aspiration** | Something the person wants to change or make possible | The person, in their own words, when they choose | Behavior, browsing, demographics, other people | Nowhere durable. Home's search keeps it in the tab. `community_intent_statements` (1 row) could hold a private, expiring "seeking" statement. | Designed; storage is an owner decision |
| **Need** | What would have to be true for the aspiration to move | The person; a project owner (required skills); a reviewed provider | Inference about the person's circumstances | `projects.required_skills`, `opportunities.skills`, intent "seeking" | Implemented for projects and opportunities |
| **Capability** | What a person can do | Declared (listed skills); attempted, completed or verified evidence | XP, endorsements, attendance, AI inference | `community.skills`, `skills` (274), `capability_attempts` (3, all self-reported) | Declared: implemented. Verified: blocked |
| **Interest** | What a person is curious about | The person | Clicks or views | `community.interests` (8 of 86 profiles) | Implemented, sparse |
| **Relationship** | Who a person can reasonably ask | Accepted connections; project membership; accepted collaborations | Proximity alone; a pending request; scanning | `connections` (35), `project_members` (27), `hpoe_collaboration` (2) | Implemented |
| **Resource** | Something available to use | A reviewed source with an expiry; a confirmed reusable outcome; a capability package (method) | Unverified listings; a URL alone | Published pathways (27), `opportunities` (9), `capability_packages` (1), `hpoe_reusable_outcome` (0) | Implemented, sparse |
| **Constraint** | What limits a path (time, eligibility, location, cost, safety) | The person, explicitly; a provider's stated eligibility | Inferred age, location, income or health | Published pathway eligibility (`adult_public`, `charleston-sc`); HPE adult self-attestation | Partly implemented |
| **Opportunity** | A real, current way to act | An owner or reviewed provider, with status and expiry | Generated or speculative listings | `opportunities`, `projects` (open, recruiting, active), the published file | Implemented |

**Rules that apply to every element.**
- The person can see, correct and remove anything about themselves.
- Nothing is inferred about sensitive traits.
- An element from a weaker source is never presented as a stronger one ([section 9](#9-data-and-evidence-model)).
- Matching explains itself in the person's own terms ("You list Python"), as #446 now does.

---

## 4. The intelligence lifecycle

**Listen → Reflect → Reframe → Imagine → Connect → Act → Learn.** The person is in control at every step. The column "today" is from source, not from PR descriptions.

| Stage | What it means | What exists today | Gap |
| --- | --- | --- | --- |
| **Listen** | The person says what they want to change, in their own words, and can skip | **Since 2026-12-01: Discover** (any sentence, from Home's idea box). Before: Home search (keyword match; `learningQuery` for "I want to learn X"); assistance engine objective entry (`MobileGoalDiscovery`). **That form's mount point is absent from `index.html`, so it does not appear to be reachable.** | Natural sentences fail ("I want to help" returns an error message). There is no conversational intake. |
| **Reflect** | Show back, in plain words, what was understood, as editable pieces | Assistance engine classifies against 7 playbooks; otherwise asks **one** clarifying question about the obstacle | **Since 2026-12-01:** Discover's Reflect, "here's what I heard", editable, with an optional Gemini reading. |
| **Reframe** | Offer 2–3 different ways to see the situation | Assistance engine's obstacle interventions (start, people, decide, waiting); HPOE templates (3 recipes) | Discover's Reframe offers ways in, plus Gemini's angles when the member said yes, each tied to real listings. |
| **Imagine** | Possible paths, including combinations the person couldn't see | HPOE compositional planner (gated off, offline-tested); Gemini synthetic generation (fictional only, 3-account audience, server switch) | Nothing reaches members with real inputs. #419's capability generation was not confirmed. |
| **Connect** | Tie a path to people, resources, projects or opportunities that are genuinely available and authorized | Daily Brief `projects_for_you` and `opportunities_for_you` with reasons and `needs` (#446); published pathways (pilot-gated); HPOE candidates (accepted connections with opt-in) | Results are not tied to an expressed aspiration. Published pathways are hidden from non-pilot members (owner decision 6 is not yet implemented). |
| **Act** | One chosen action, supported | Ask to join (`joinProjectFromPanel`), I'm interested (opportunity interest), message, HPOE invite, assistance work product | Actions are reachable only after "View details". Home doesn't show "request sent, waiting". |
| **Learn** | Learn from confirmed outcomes, never from clicks | HPOE outcome confirmation and reuse; capability attempts; offline experiential learning (#407, #412, #418, #419), synthetic only | 0 real outcomes. The real-outcome protocol is draft and unfrozen. Capability verification is blocked. |

The Daily Brief is **one input to Connect**. It is not the intelligence engine.

---

## 5. The six architectural layers

| Layer | Responsibility | Existing components | State |
| --- | --- | --- | --- |
| **1. Human experience** | What a person sees and does; one primary action at a time | `home-view.js` (Home, #442–#446), Explore (`app-nav.js` destinations: home, explore, inbox, you), `node-panel.js` (project and opportunity details and actions), `hpoe-collaboration.js`, `mobile-task-assistance.js`; Nearify iOS (separate app and login) | Implemented; Home's first experience fails newcomers ([usability review, Nov 30]) |
| **2. Intelligence and discovery** | Listen, reflect, reframe, imagine; match with explanations; abstain when unsure | `daily-brief-engine.js` (deterministic, client-side), `assistance-interventions.js` (deterministic, 7 playbooks), `matchIdea` in `home-view.js`, HPOE planner modules (gated), `supabase/functions/hpoe-synthesize` (fictional) | Partial. No aspiration-aware intelligence. |
| **3. Human potential model** | The eight elements of [section 3](#3-the-human-potential-model) and their sources | `community`, `skills`, `connections`, `projects`, `project_members`, `project_tasks`, `opportunities`, `community_intent_statements`, `capability_packages` / `capability_attempts`, published pathways | Implemented as separate tables. No single "model"; the brief reads them per request under the member's own permissions. |
| **4. Mobilization and action** | Turning a chosen path into a real request, invitation or first move | Project join requests (`project_members` role `pending`), opportunity interest, messaging, HPOE invite → accept → start → confirm, assistance work products | Implemented, not connected to aspirations |
| **5. Learning and development** | Attempts, outcomes, reuse; offline strategy evaluation | `capability_attempts` (verification blocked), `hpoe_reusable_outcome` and `hpoe_outcome_transfer` (0 rows), `scripts/hpoe-learning/` (synthetic), the real-outcome protocol (draft) | Synthetic or unused |
| **6. Community intelligence** | What the community collectively can do and has done, aggregated and privacy-preserving | `community_intelligence_events` (1 row; correction RPC), `brief.community` (open items), HPE outcome protocol (aggregate, small-cell suppression; research off) | Mostly designed |

**Cross-cutting**, in every layer: the consent, authorization, visibility, provenance, expiry, correction and revocation rules of [section 10](#10-consent-authorization-visibility-provenance-expiration-correction-and-revocation).

---

## 6. The three product experiences

These are **modes of the existing destinations, not new navigation**. This keeps the HPE experience contract's rule of no new top-level destination, and the Home decisions of Nov 29–30.

| Experience | Question it answers | Where | Content |
| --- | --- | --- | --- |
| **Discover** | "What could I do or change, and what would make it possible?" | Home, leading for newcomers and contributors; the signed-out page for visitors | The possibility flow ([section 14](#14-the-first-demonstrable-experience)), then **Ways you could help**: actionable projects, requests, offers and opportunities, including the 27 published pathways. No person suggestions here (decision 8). |
| **My work** | "Is anyone waiting on me? What am I doing? What came of it?" | Home, leading for returning members | **Needs your attention** (only genuine obligations; #444), **Your work** (projects with next task, collaborations, requests sent), **What came of it** (own records with evidence labels) |
| **Explore** | "What and who is out there?" | Explore (existing) | Browse and search people, projects, themes, organizations and opportunities; the network map; **Someone to meet** (moved here, decision 8). Since 2026-12-03 (the hybrid decision below), Explore is also **the direct way to people**: each person says why they matter to you, and contacting them is one tap. |

### The hybrid decision (owner, 2026-12-03)

Owner feedback after using the pilot: the experience "makes more layers between conventional ways of connecting". Three options were weighed:
- keeping the idea-first design and making it lighter;
- putting people and direct contact first, which would reverse decision 8 and the consent rules;
- a hybrid.

The owner chose the **hybrid**:

- **Home stays idea-first.** Decision 8 holds: there are no person suggestions on Home. The possibility flow gets shorter: fewer steps from an idea to its action, and any possibility that involves a person offers contact with that person directly.
- **Explore becomes the direct way to people.** Browsing people is fast. Each person card says, in evidence-labelled terms, why they matter to you: "You both list …", "Your project needs …, which they list". Contact is one tap: **Message** if you're connected, otherwise **Connect** with an optional note.
- **Consent is unchanged.** A first message still follows a connection request. Proximity and shared listing are still not consent. The AI never assumes someone wants to collaborate.
- **AI works alongside the direct path, never in front of it.** The test for every AI feature: does it get two people talking, or building something, sooner? If it adds a step, it doesn't ship. Its roles:
  - explaining why a person or possibility fits;
  - helping write a first message, with the member editing and sending it, once a provider is approved for member-authored text (owner decision 1);
  - pointing out past work to build on;
  - learning only from confirmed outcomes.

**Shipped under the hybrid decision (2026-12-03 to 12-07).**
- **Explore's direct path** (#481, #482): why-this-person, then Message or Connect from the row.
- **A lighter idea flow on Home** (#483): it goes straight to results, and "Change what I heard" stays one tap away. Gemini is still asked for consent first.
- **Notes on connection requests** (#486, migration `20261207_connection_request_note` applied): optional, up to 280 characters, readable only by the two members, and fixed once sent.
- **The Experience Presentation for every signed-in member** (#489): Nearify branding stays with the one pilot member.

Inbox and You stay as they are. The Home redesign sequence agreed on Nov 30 (A–G) maps directly:

| Step | Description | Status | Experience |
| --- | --- | --- | --- |
| A | Fix the disappearing best match | Merged (#446) | Discover |
| B | Ways you could help | Not started | Discover |
| C | Consent moved into context, plus a lighter Home start | Not started | Discover |
| D | Your work | Not started | My work |
| E | Plain wording for "What came of it" | Not started | My work |
| F | Signed-out published opportunities | Not started | Discover |
| G | Public projects and opportunities, owner opt-in | Not started; needs a migration | Discover |

The ledger in #432 still records A as not started; it predates #446's merge.

---

## 7. Mobile-first experience strategy

Most people will meet Innovation Engine on a phone, often for a minute between other things. Mobile is the primary design target, not a narrow version of desktop Home and not a chat window added to it.

1. **One thing per screen, one primary action per card.** The phone's first screen answers one question. For a newcomer that is "What could you do?"; for a returning member it is "Who's waiting on you?". Measured targets already agreed: the first actionable card fully visible at 390×844, without scrolling.
2. **Conversation as a step, not a mode.** The Listen and Reflect steps are a short guided exchange of 3 to 5 turns. The answers are editable chips the person can correct. It ends in concrete cards. It never becomes an open-ended chat, because a chat hides what the system knows and makes people do the work of asking.
3. **Thumb-reachable actions, real outcomes.** Each card's action is the real thing: **Ask to join**, **I'm interested**, **Message**, or **Start the first move**. Never "View details" as the only step.
4. **Resumable.** Close the app mid-flow and the same step is waiting; nothing is lost. Drafts stay on the device until the person saves; the assistance engine already stores drafts locally.
5. **Notifications are opt-in and only for obligations**: a collaborator waiting, a reply. Never for engagement.
6. **Nearify is the in-person companion**, not a second Innovation Engine. Event context and saved people may inform Discover only through active, revocable authorization ([section 8](#8-how-existing-capabilities-contribute)). Passive proximity stays paused until its redesign ships.
7. **Accessible by default.** Keep the existing standards: 44 px touch targets, screen-reader names, safe areas, reduced motion, and axe checks in the browser suites.

---

## 8. How existing capabilities contribute

| Capability | What it contributes | Rules that stay | State |
| --- | --- | --- | --- |
| **Projects and tasks** | Concrete needs (`required_skills`), places to act (join), next tasks for My work | Project team-only task visibility (RLS) | Implemented |
| **Skills** | The person's declared capabilities; the basis of "You list Python" | Declared, not verified; limited profiles show the first 3 skills to non-connections | Implemented |
| **Requests and offers** | `community_intent_statements` ("seeking" or "offering"; private, Nearify or public; expiry). The brief matches them to listed skills (#428). | Own rows only via `get_my_community_intents`; matches are "listed skills, not verified" | Read path implemented; the web has no author UI (begin/confirm/end RPCs exist, uncalled) |
| **HPOE collaborations** | The only path today from a suggestion to a two-person, consented, jointly confirmed action | Pair-private; independent confirmations; the proposer can't confirm their own outcome; withdrawal cascades | Implemented; production audience 3 accounts |
| **Reusable outcomes** | What a collaboration produced, confirmed by both, reusable within the pair, then transferable with source consent | Exact-proposal confirmation; reuse reports are attestations, not verification | Implemented and live for the audience; 0 rows. Transfer is gated off (`HPOEOutcomeTransfer` unset). |
| **Capability Memory** | Methods (packages) and attempts that show what someone tried and how it went | An attempt is self-reported until the method's author verifies it | Implemented. **Verification is blocked** (the guard requires the author; RLS lets only the attempt's own member update). |
| **Daily Brief** | Deterministic, explained matches and the member's own records as labelled evidence | Reads under the member's own permissions; owns no data | Implemented; an input to Connect, not the engine |
| **Assistance engine** | Playbooks that turn an objective into a first work product; one clarifying question otherwise | Deterministic; reads nothing the caller doesn't pass in | Implemented. Task assistance is reachable from project tasks on phones; the objective entry appears unmounted. |
| **Published pathways** | 27 real Charleston pathways from 8 providers, each with source, eligibility and expiry | Human-reviewed; 7-day review ceiling; CI checks the published file reproduces from evidence | Implemented; shown only to pilot participants. Owner decided Nov 30 to show to all (not built). **The current review expires Dec 3** unless renewed. |
| **Opportunities** | Owner-posted opportunities with deadlines | `is_public` flag; interest shares the profile privately with the poster | Implemented; 2 open and public |
| **Nearify** | Event context and saved people; a reconfirmable authorization (`community_experience_authorizations`, 2 active); live presence | **Authorization does not yet gate presence ingestion** (#437 unmerged). Passive BLE is paused (`AmbientProximity.isEnabled = false`). Presence is not consent; attendance is not capability. | Partially integrated ([section 15](#15-implementation-reality-register)) |
| **HPOE planner and simulations** | Candidate composition logic, abstention rules and an offline evaluation harness | Offline only; production promotion disabled; synthetic results never count as evidence about people | Synthetic. #419 was not confirmed; plan-and-hold remains the baseline. |

**Nearify tension to resolve.** Nearify's thesis calls the person-to-person interaction graph its moat ([Nearify thesis](https://github.com/deckerd451/nearify-ios/blob/main/docs/NEARIFY_THESIS.md)). Since Nov 18, however:
- passive proximity is paused;
- stored proximity records were deleted at the owner's request;
- a product decision says Nearify doesn't show other people's attendance or plans.

For this architecture, Nearify contributes **only what a member explicitly saves or authorizes**: saved people, notes, event context. It contributes nothing from automatic encounter capture until the redesign is reviewed ([AMBIENT_PROXIMITY_PAUSE](https://github.com/deckerd451/nearify-ios/blob/main/docs/AMBIENT_PROXIMITY_PAUSE.md)).

---

## 9. Data and evidence model

Every fact the intelligence uses carries **what kind of evidence it is**. A weaker kind is never shown as a stronger one. The code already enforces this in `evidence-adapter.js`, whose levels are listed weakest first: `declared` < `observed_participation` < `attempted` < `completed` < `verified_contribution` < `demonstrated`. `ai_hypothesis` ranks below all of them, and an AI hypothesis never raises a level.

| Kind | Meaning | Examples here | Member-facing words (agreed Nov 30) | Can it be used to… |
| --- | --- | --- | --- | --- |
| **Declared** | Someone says so | Listed skills, interests, a "seeking" intent, a project's required skills | "You list …", "You said …" | match and explain, never to claim ability |
| **Observed** | The system saw presence or participation | Joined a project, Nearify event presence (when authorized) | "You joined …", "You were at …" | context only; **attendance is not capability, proximity is not consent** |
| **Attempted** | Tried something specific | `capability_attempts` (in progress) | "You said you're trying this" | suggest support, never to rank |
| **Completed** | Reported finished | A task marked done by the project team; an attempt's own result | "Your project team marked it done", "You said it worked" | progress, not verification |
| **Verified** | Confirmed by someone other than the person | A method author's verification (blocked today); both collaborators confirming an outcome | "Checked by the person who wrote the method", "You both confirmed what it produced" | credible evidence of contribution, for that context only |
| **AI-generated hypothesis** | A model or scoring suggestion | The synthetic Gemini proposal (`synthetic: true`, `verified: false`) | "A possibility to consider" | prompting a human choice, **never** evidence about a person |

Every record keeps:
- `source`, `sourceTable` and `sourceId`;
- `kind` and `level`;
- `subject`;
- `provenance`;
- `permissionBasis` and `visibility`;
- `expiresAt`.

`evidenceRecord()` throws if permission basis or visibility is missing, so a record can't silently lose them.

**No new store is proposed.** Each source system stays the source of truth for its rows and access rules. A future "potential model" is a read-time projection under the member's own permissions, not a copy.

---

## 10. Consent, authorization, visibility, provenance, expiration, correction and revocation

These are requirements on every layer, not features.

| Requirement | Rule | Existing mechanisms | Known gaps |
| --- | --- | --- | --- |
| **Consent** | Separate, specific, revocable, never a condition of access. Research consent is separate from participation. | `hpe_participation_consent` (2), `hpe_research_consent` (0; research off), `hpoe_opt_in` (3) + `hpoe_audience` (3), opportunity interest ("share your profile privately") | Pilot consent text appears in Home discovery (decision 2: move to context; not built). `hpoe_learning_consent` (#412) is not applied. |
| **Authorization** | The server decides who can read or write; the client only narrows | RLS throughout; security-definer RPCs with grant checks (#433–#435 work); `community_experience_authorizations` for Nearify | #435 (resolve the member by account id) unmerged. **Nearify presence ingestion checks identity but not authorization** (#437 unmerged). `get_nearify_event_recommendations` is not executable by signed-in members, yet iOS calls it. |
| **Visibility** | Default private; explicit audiences; limited profiles for non-connections | `visibility` on intents (private, Nearify, public); `is_public` on opportunities; limited-profile rules in search; pair-private HPOE | Projects have no public flag. Decision 7: per-project owner setting, private by default (step G, migration). |
| **Provenance** | Every fact says where it came from | Evidence records; intent `provenance` (authored or imported); published pathway `sourceUrl` and review record; HPOE source outcome references | Nearify evidence v2 provenance is server-only. Legacy `ingest_nearify_interaction` remains in production (not executable by members). |
| **Expiration** | Time-bound facts expire on their own | Intent `expires_at`; published pathways' 7-day review ceiling; HPOE discovery inputs (applied, dormant: flag off); transfer expiry | Published inventory review expires **2026-12-03**. One Nearify presence row is still `is_live` although last seen 2026-11-15. |
| **Correction** | The person can fix what's about them; corrections are recorded, not overwritten | Profile edits; `correct_community_intelligence_event` (append-only correction); HPOE exact-revision approval | No correction path for derived matches (none are stored, which is intended) |
| **Revocation** | Withdrawal stops future use and, where promised, deletes | HPOE withdrawal cascades shared records; HPE withdrawal cascades research; Nearify `unlink_nearify_account` revokes the authorization | Nearify unlink leaves stored presence (#437 addresses new writes only) |

**Rule for the AI step.** No member-authored text may be sent to any model provider until the owner approves:
- a provider;
- its terms (no training, retention period, region);
- per-use consent wording.

The only current approval is the Gemini synthetic pilot, which sends **no personal data** ([HPOE Gemini validation](HPOE_GEMINI_VALIDATION.md)).

---

## 11. Discovering combinations without unsupported assumptions

The aim is to find combinations a person couldn't see. For example:
- my skill plus your project's need;
- my aspiration plus a published pathway plus a method someone documented;
- two people's complementary skills plus a confirmed reusable outcome.

The rules come from the HPOE planner, the brief and #446:

1. **Combine only authorized facts.** Each input arrives through a permission-checked read (RLS, `hpoe_candidates`, `get_my_community_intents`) or a public reviewed source. The planner has no production data connector of its own.
2. **Explain each part in the person's own terms.** "You list Python; the project needs Python." Use the item's own listed needs and the member's listed skills, never a parsed sentence (#446 review fix).
3. **Abstain rather than invent.** When there's no real match, show nothing, as the HPE contract requires. The HPOE templates already abstain on unsupported, ambiguous or negated requests.
4. **Never infer about the person.** No beginner eligibility from keywords ([learning opportunities](HPE_LEARNING_OPPORTUNITIES.md)); no age, location or circumstance from behavior; no "you'd be good at"; a skilled member is not a willing mentor.
5. **Availability is evidence, not assumption.** A resource needs a reviewed source and a current expiry; a reusable outcome needs both confirmations and the exact scope.
6. **People are invited, never assigned.** Every combination involving another person goes through their own consent (HPOE invite, join request, interest). Declining has no consequence.
7. **Guard against misleading proxies.** In #418's adversarial tests, previously connected pairs inflated reuse reports without improving development. Composition must not quietly prefer existing friends.
8. **A generated idea is a hypothesis.** A model-generated path is labelled as one, needs a human choice, and is never recorded as evidence.

---

## 12. From possibility to reusable community knowledge

There are six stages, each recorded at its own evidence level and never collapsed into another.

| # | Stage | Recorded as | Mechanism today | State |
| --- | --- | --- | --- | --- |
| 1 | **Possibility** | Shown in the tab; optionally saved as a private, expiring "seeking" intent | Discover flow (proposed); `begin_community_intent` (exists, unused by the web) | Designed |
| 2 | **Chosen action** | A join request, an interest, an invitation, or a first-move work product | `project_members` (pending), `opportunity_interests` (1), `hpoe_invite`, assistance drafts | Implemented |
| 3 | **Real collaboration** | Accepted by every person involved | HPOE accept; project acceptance by the owner | Implemented (HPOE: 2) |
| 4 | **Mutually confirmed action and outcome** | Each participant confirms independently, then proposes and confirms the exact outcome | `hpoe_advance` confirm; `hpoe_change_reusable_outcome` propose → confirm (#443/#444) | Implemented; 1 joint first-action confirmation, 0 outcomes |
| 5 | **Reuse** | Each participant reports reuse; both reports are shown as such | `report_reuse` | Implemented; 0 |
| 6 | **Community knowledge** | A confirmed outcome becomes usable by a named later collaboration, with source consent and no source identities | `hpoe_propose_outcome_transfer`, `hpoe_invite_follow_on` (applied); the client flag is off. Capability packages for methods. | Gated off; 0 transfers |

**Community-level knowledge** means aggregate, small-cell-suppressed views, for example "Charleston has 3 confirmed garden outcomes reused in 2 later projects". These are only produced under the HPE outcome protocol's reporting rules and a research steward. Per-query suppression alone does not prevent differencing, so a fixed query set is required.

---

## 13. Measurement

Five levels, kept separate. A lower level never stands in for a higher one.

| Level | Examples | Source | Current (30 days unless stated) | Use |
| --- | --- | --- | --- | --- |
| **Engagement** | Sessions, events, page views | `product_sessions`, `product_events` | 155 sessions, 462 events, 4 members | Product health only; **never** an outcome |
| **Activity** | Join requests, interests, invitations, tasks marked done | `project_members` pending, `opportunity_interests`, `hpoe_collaboration`, `project_tasks.completed_at` | 0 tasks completed; 1 opportunity interest (all time) | Funnel diagnosis; actions taken, not contributions |
| **Capability development** | Attempts started, completed, verified | `capability_attempts` | 3 in progress, 0 verified (all time) | Requires the verification fix before it means anything |
| **Successful collaboration** | Jointly confirmed first action; jointly confirmed outcome; joint reuse | `hpoe_collaboration`, `hpoe_reusable_outcome` | 1 joint first action; 0 outcomes (all time) | The first credible signal the product works |
| **Social impact** | A change that matters to people outside the collaboration | Not collected. The HPE outcome protocol's self-confirmed meaningful contribution is the nearest instrument (research off). | Not measured | Requires research consent, a fixed cohort, a steward and external or beneficiary evidence. **No claims until then.** |

The agreed usability benchmark (15 participants, 4 of 5 per group) measures **whether people can use the product**. It is not impact.

---

## 14. The first demonstrable experience

**Promise to prove.** A person can go from "something I want to change" to one real, chosen step, with a genuinely available Charleston possibility behind it. They come away understanding why it fits and what happens next.

### 14.1 The experience ("What would you like to change?")

It takes six short steps on a phone, each with one action, and can be paused at any step.

1. **Listen.** "What's something you'd like to change or make happen around you?" It accepts any sentence. It offers 3 tappable starting points drawn from real current needs, such as "Help with food access" or "Teach or mentor", plus **Skip**.
2. **Reflect.** "Here's what I heard." Editable chips:
   - **what** ("food access for families");
   - **where or who**, optional;
   - **what's in the way**, chosen from the assistance engine's obstacles: not sure where to start, need people, need to decide, waiting on someone;
   - **what you bring**, the member's listed skills, editable.

   Nothing is saved yet.
3. **Reframe.** Two or three different ways in, each a sentence:
   - "Join people already doing this";
   - "Start one small thing yourself this week";
   - "Find someone whose skills complement yours".

   These come from playbooks and obstacle types. A model may phrase them only after owner approval.
4. **Possibilities.** Up to 3 **real** cards, each with why it fits, where it comes from, and a current-until date. They are drawn from:
   - projects and opportunities matching the stated need (brief builders, `needs`);
   - the 27 published pathways (provider-confirmed eligibility);
   - a method someone documented (capability package);
   - and, for HPOE participants only, a complementary connection.

   If nothing fits, it says so and offers Explore. It never invents a card.
5. **Act.** The person picks one card and takes its real action: **Ask to join**, **I'm interested**, **Learn more on the provider's site**, **Invite** (HPOE), or **Start the first move** (assistance work product). It confirms in plain words what happens next and who will see what.
6. **Follow through.** The action appears in **My work** ("Request sent · waiting for the project lead"). After about a week: "Did it happen?" The answer is recorded at the right evidence level: self-reported; a confirmed collaboration; an outcome confirmed by both. Learning uses only confirmed outcomes, in aggregate.

### 14.2 Journeys

| | First-time participant (signed out) | Returning participant | Potential contributor (lists skills, no projects) |
| --- | --- | --- | --- |
| Arrives | Sees real Charleston pathways and one sentence of purpose (step F) | Home opens on **My work**: anyone waiting, then their work | Home opens on **Discover** |
| Listens | Can try the "What would you like to change?" prompt before signing in; nothing is stored | Optional; "Start something new" sits below My work | Starts from "I want to help" or a starting point; never an error |
| Reflects and reframes | Chips and ways in | Same, seeded with their skills | Same, seeded with their skills |
| Connects | Real pathways (public); IE projects only where owners opted in (step G) | Possibilities exclude what they already joined; their matches never disappear (#446) | Their best match first, "You list Python" |
| Acts | Signs in to act; the chosen card is waiting after sign-in | Acts; it appears in My work | Asks to join or says they're interested; it appears in My work |
| Success | Has taken one real step with a named organization or project, and can say why it fits | Has resolved what's waiting and either continued their work or chosen one new step | Has offered a skill to something that needs it |

### 14.3 Minimum information at each step

| Step | Needed | Not needed |
| --- | --- | --- |
| Listen | One sentence or a tapped starting point | An account; a profile; age; location |
| Reflect | What, and optionally what's in the way and what they bring | Interests, history, demographics |
| Possibilities | Listed skills (if signed in); the stated need | Connections (except HPOE participants); browsing behavior |
| Act | Sign-in, plus explicit consent for any sharing (profile to a poster, invitation to a person) | Anything beyond what that action discloses |
| Follow-through | A yes, no or not yet | Free-text reporting; ratings of other people |

### 14.4 The AI's conduct

| The AI may ask | The AI may infer | The AI must disclose | The AI must never assume |
| --- | --- | --- | --- |
| What they want to change; what's in the way; what they bring; whether a reframing fits | Which listed items match a stated need, and why; which obstacle type a sentence resembles (shown as an editable chip) | That a suggestion is a possibility, not a fact; where each card comes from and until when; who will see what after an action; that a model phrased a reframing (when one does) | Ability from a listed skill; willingness to mentor; eligibility, age, location, income, health or circumstances; that a connection wants to collaborate; that an action happened without the person saying so |

### 14.5 What counts as a successful first experience

- **For the person:** within one sitting, unaided, they choose a real possibility, take its action, and can say in their own words why it fits and what happens next.
- **For the product:** at least one such action per participant group in the test reaches the other side (a project lead or provider responds) within 14 days. That is recorded as **activity**, not impact.

### 14.6 Testing with Charleston participants

This keeps the decision of Nov 30: 15 participants (5 newcomers, 5 returning members, 5 potential contributors), with the benchmark that 4 of 5 complete each task, per group.

1. **Round 1, facilitator in the loop.** A facilitator plays the Reflect and Reframe steps from a written script, on a clickable prototype that uses real pathways and projects. This tests whether the experience is worth building before any model provider is approved.
2. **Round 2, built.** The same tasks on the shipped Discover flow, deterministic only.

| Group | Task | Pass | Benchmark |
| --- | --- | --- | --- |
| Newcomers (start signed out) | "Find something in Charleston you'd want to help with, and take the first step." | Takes a real action (interest, join request or provider page) unaided, within 5 minutes including sign-in; explains why it fits | 4 of 5 |
| Potential contributors | "Use what you're good at on something that needs it." | Picks an item matching their skill and acts within 3 minutes; works with a pending request on Home | 4 of 5 |
| Returning members | "Is anyone waiting on you? Then start one new thing." | Answers from the first screen within 15 seconds; completes the new-thing task in 5 minutes | 4 of 5 |
| All, after the task | "What is this for?" | Mentions helping or changing something locally with others | 4 of 5 |
| All | Term questions | Zero questions about "outcome", "pilot", "playbook" or "self-reported" | Observed |

**Also recorded:**
- each participant's own judgment: "Would you have found this without it?";
- privacy discomfort;
- where they hesitated.

**Ground rules:**
- Sessions are voluntary, with a deletion date set in advance.
- Results are aggregate only, with no identities in reports.
- Research consent stays off; this is usability testing, not the HPE research pilot.

---

## 15. Implementation reality register

The register uses seven classes:

| Class | Meaning |
| --- | --- |
| **Verified** | Implemented, merged and verified in production |
| **Merged** | Merged but not independently verified in production |
| **Gated** | Implemented but disabled or gated |
| **Synthetic** | Synthetic or experimental only |
| **Designed** | Designed or proposed, not implemented |
| **Blocked** | Blocked by an owner decision |
| **Unknown** | Requires investigation |

| Capability | Class | Basis |
| --- | --- | --- |
| Home single column; Needs your attention with collaboration steps; best matches never disappear (#444–#446) | **Verified** (deployed files checked; signed-in view verified in the harness, not with real accounts) | Pages deploys of `7595d7c`, `bbbf7e8`, `a142f4e`; browser suites |
| Home "Your activity" with evidence labels (#442) | **Verified** (owner confirmed visible) | #442 |
| Collaboration outcome workflow on Home (#443) | **Merged**; functions match production; no real outcome yet | 0 `hpoe_reusable_outcome` rows |
| Daily Brief evidence integrations (#427–#430) | **Merged**; read paths exist in production | `get_my_community_intents`, capability functions, HPOE functions present |
| Nearify presence in the brief only while authorized (#431) | **Merged** (read side) | Client gate; write side #437 merged and applied 2026-12-03 |
| HPE participation pilot and published pathways (#369, #370) | **Gated** (pilot flags on; members must enroll; 2 consents) | `index.html` flags; `hpe_participation_consent` |
| Published pathways shown to all (decision 6) | **Designed** (step F) | Owner decision Nov 30 |
| HPE research pilot | **Blocked** (research off; cohort, retention and steward not approved) | `HPEResearchPilot` unset; 0 research rows |
| HPOE collaboration (invite → confirm) | **Verified** for a 3-account audience (operator smoke; 2 real collaborations) | `hpoe_audience` 3; AI backlog P0 closed |
| HPOE reusable outcomes | **Gated** to the audience; live, unused | `HPOEReusableOutcomes = true`; 0 rows |
| HPOE outcome transfer and follow-on (#406, #409) | **Gated** (functions applied, client flag unset) | `hpoe_propose_outcome_transfer`, `hpoe_invite_follow_on` present; `HPOEOutcomeTransfer` unset |
| HPOE structured aspirations and discovery inputs (#413, #417) | **Gated** (#413 client flag unset); #417 migration **applied 2026-12-08, dormant** (`HPOESharedDiscovery` unset, so nothing calls it) | Flags; `hpoe_discovery_input` 0 rows; its 4 functions match the repository |
| HPOE experience foundation and learning consent (#412 migration) | **Designed** in production (not applied) | No `hpoe_learning_consent` |
| HPOE offline learning (#407, #412, #418) | **Synthetic** | Docs state synthetic-only |
| HPOE capability generation (#419) | **Synthetic**, **not confirmed**; PR open | Preregistered confirmation NOT CONFIRMED; plan-and-hold remains the baseline |
| Real-outcome protocol | **Designed** (draft, unfrozen; 619 proposals per arm needed) | `HPOE_REAL_OUTCOME_PROTOCOL.md` |
| Gemini synthetic generation | **Gated** + **Synthetic** (fictional only; server switch; last use 2026-11-28) | `hpoe-synthesize` deployed; `hpoe_generation_usage` |
| Model-assisted listening or reframing of member text | **Gated** per member (Discover asks once, then sends only the sentence; free tier, disclosed; switchable off) | `discover-intelligence` (#451); `DiscoverIntelligence = true` |
| Assistance engine (7 playbooks) | **Merged** (deterministic); task assistance reachable on phones from project tasks | `assistance-interventions.js`, `node-panel.js` |
| Assistance objective entry ("What are you trying to accomplish?") | **Unknown** (mount point `#mgd-goal-discovery` not found in source) | `mobile-goal-discovery.js` |
| Requests and offers authoring on the web | **Designed** (RPCs exist; no web caller) | `begin_community_intent` and friends present; 1 row |
| Capability verification by method author | **Blocked** (guard vs RLS mismatch; needs a migration and authorization) | Journey 3 |
| Account-id identity resolution (#435) | **Merged**; migration `20261129f` applied 2026-12-03 | #435 |
| `product_events` privilege tightening (#438), outcome telemetry (#439) | **Merged**; migrations `20261129h`, `20261129i` applied 2026-12-03 | #438, #439 |
| Reflection watermark 400 (#441) | Fix open: #490 removes the client read (owner decision 2026-12-07) | #490 |
| Nearify presence requires authorization (#437) | **Merged**; migration `20261129g` applied 2026-12-03 (live body checked before) | #437 |
| Nearify passive proximity (BLE, encounters, UWB) | **Gated off** (paused 2026-11-18; server writes revoked; data deleted) | `AmbientProximity.isEnabled = false` |
| Nearify event recommendations via Innovation Engine | **Unknown**, likely failing (`get_nearify_event_recommendations` not executable by `authenticated`; iOS calls it) | Production grants; `InnovationEngineBridgeService.swift:559` |
| Nearify relationship memory and follow-up (Nearify database) | **Merged** in Nearify; not part of Innovation Engine intelligence | nearify-ios ActionLayer |
| Public projects with owner opt-in (decision 7) | **Designed** (step G; migration) | Owner decision Nov 30 |
| Community intelligence aggregates | **Designed** | 1 `community_intelligence_events` row |
| The Discover flow of section 14 | **Merged**, for every member (Listen → Reflect → Reframe → Discover → Act); lighter path from Home (#483) | `discover.js`; #449–#467, #483 |
| CharlestonHacks projects in Discover (#472; claims #498–#501) | **Merged**: shown to every signed-in member once a team member claims and publishes; names and messaging opt-in per person | `published_hackathon_projects()` (20261208); `discover.js`, `hackathon-claim.js`, `admin-hackathon-projects.js` |
| Explore: why-this-person and direct contact; request notes (#481, #482, #486) | **Merged**, for every member; notes migration applied 2026-12-07 | `command-dashboard.js`, `connection-notes.js` |

---

## 16. Recommended sequence of work

**Status 2026-12-07:**
- **Done:** item 5 (the Discover flow), items 8 and 9 (#437; #435, #438, #439).
- **Partly done:** item 14. Gemini reads only the member's sentence, with per-member consent and a deterministic fallback. Helping write a first message is not built.
- The other items stand as written.

The work is prioritized by contribution to the promise, user value, privacy and dependencies. No new tables are proposed for milestone 1. Each item is its own PR with its own authorization.

**Milestone 1: one real person, one real step** (client only unless noted).

1. **Renew the published pathways** before 2026-12-03 through the existing review workflow (operational; no code). Without them, Discover has little real content.
2. **Step F: show the 27 pathways to everyone, signed in or not** (decision 6). This is client-only; the file is already public.
3. **Step B: Ways you could help.** Merge the next step and community lists; every card's button is the real action; no person card (decision 8).
4. **Step C: consent in context and a lighter start.** Move the pilot consent out of Home (decision 2); replace the opening question with the Listen step.
5. **The Discover flow** (section 14): Listen, Reflect and Reframe (deterministic, using the assistance engine's obstacles and playbooks), real possibilities, act, follow-through in My work. Aspirations stay in the tab; saving is an owner decision.
6. **Step D: Your work**, including "request sent · waiting" and the one-week "Did it happen?".
7. **Usability round 1** (facilitator in the loop) as soon as 2–3 exist as a prototype; **round 2** after 5–6 ship. Use the section 14.6 protocol.

**Milestone 2: trustworthy foundations** (each needs separate production authorization).

8. #437 (Nearify presence requires authorization), before any Nearify signal enters Discover.
9. #435, #438 and #439 in the agreed order, each with its own migration approval.
10. Capability verification fix (Journey 3): makes "verified" reachable.
11. Step E: plain wording for "What came of it".
12. Step G: public projects with owner opt-in, after asking the 5 owners.

**Milestone 3: learning from real outcomes** (only after milestone 1 produces confirmed outcomes).

13. Open HPOE beyond 3 accounts, with the owner's audience decision.
14. Model-assisted Reflect and Reframe, **only** after a provider is approved for member text, with per-use consent and a deterministic fallback.
15. Freeze the real-outcome protocol only when enrolment can plausibly reach its required size. At current scale it cannot (619 per arm).

**Not recommended now:** new tables, new metrics, profile-completion requirements, new dashboard sections, activation of any HPOE strategy, and Nearify ambient capture.

---

## 17. Open owner decisions and technical risks

### Owner decisions

1. **AI provider for member-authored text:** which provider, if any; terms covering training, retention and region; per-use consent wording. Until decided, Reflect and Reframe are deterministic.
2. **Aspiration storage:** tab-only (recommended for milestone 1), or saved as a private, expiring "seeking" intent (`community_intent_statements`; no new table).
3. **Signed-out Listen step:** whether a visitor may try the prompt before signing in (nothing stored).
4. **Published pathway operations:** who renews the reviewed inventory weekly. The current review expires 2026-12-03.
5. **Nearify direction:** relationship memory versus privacy. Confirm that only explicitly saved or authorized context may inform Discover; schedule #437; decide the ambient redesign's fate; fix or retire the failing recommendations call.
6. **HPOE audience:** whether and when to widen beyond 3 accounts; whether to apply #412's learning-consent migration, and when to turn on `HPOESharedDiscovery` (#417's migration was applied 2026-12-08; see HPOE_PILOT.md).
7. **Usability sessions:** recruitment, the facilitator, the deletion date, and who sees aggregate results.
8. **Ledger:** update #432 (it predates #446) or supersede it with this document's register.
9. **Navigation:** confirm the three experiences stay modes of Home and Explore, with no new top-level destinations.
10. **Decided 2026-12-03: hybrid.** Home stays idea-first; Explore is the direct way to people, with why-this-person and one-tap contact; consent unchanged ([section 6](#6-the-three-product-experiences)).

### Technical risks

| Risk | Effect | Mitigation |
| --- | --- | --- |
| **No replayable migration history** (Supabase migration listing is empty; changes applied manually) | Can't rebuild or stage reliably; drift between repo and production | Before larger schema work, take a read-only schema snapshot into the repo and diff it against `supabase/sql/migrations` per release. Never replay migrations blindly. |
| Production drift on grants and functions | Clients call functions they can't execute (Nearify recommendations); stale flags (`is_live`) | A per-release read-only grant and function audit, like those already used for #435–#444 |
| Browser tests not in CI; four older suites already fail on main | Regressions slip; failures normalized | Retire or rewrite the stale suites; add the Home layout, attention and match tests to CI |
| Client-side matching over full tables | Fine at 86 members; not at thousands | Move matching to authorized RPCs only when scale requires it |
| Sparse real content (5 live projects, 2 open opportunities) | Discover feels empty | Published pathways, owner outreach, abstain honestly |
| Very small active population (4 in 30 days) | Nothing can be shown statistically | Usability benchmarks only; no effect claims |
| Two Supabase backends for Nearify (its own, plus Innovation Engine via a bridge) with separate logins | Authorization confusion (`notSignedIn` vs revoked) | Keep authorization server-side and reconfirmable; document the boundary per release |
| Model provider availability (Gemini 503s observed) | A model-dependent flow fails | A deterministic path always works without a model |

---

## 18. Production snapshot

Read-only, 2026-11-30, project `mqbsjlgnsirqsmfnreqd`. It matches the owner's Nov 30 snapshot on every shared figure.

| Object | Rows | | Object | Rows |
| --- | ---: | --- | --- | ---: |
| `community` | 86 | | `product_sessions` (all time) | 513 |
| `skills` | 274 | | `product_events` (all time) | 1,977 |
| `connections` | 35 | | `community_intent_statements` | 1 (active) |
| `projects` | 10 | | `community_intelligence_events` | 1 |
| `project_members` | 27 | | `capability_packages` / `capability_attempts` | 1 / 3 (all in progress, self-reported) |
| `project_tasks` | 17 | | `hpoe_collaboration` | 2 (1 with joint first-action confirmation, 1 accepted) |
| `opportunities` | 9 (2 open and public) | | `hpoe_reusable_outcome` / `hpoe_outcome_transfer` | 0 / 0 |
| `community_experience_authorizations` | 2 (Nearify, active) | | `hpoe_audience` / `hpoe_opt_in` | 3 / 3 |
| `hpe_participation_consent` | 2 | | `hpe_research_consent` / `hpe_outcome_response` | 0 / 0 |
| `nearify_event_presence` | 14 (2026-09-12 to 2026-11-15; 1 still `is_live`) | | `nearify_identity_map` | 2 |
| `opportunity_interests` | 1 | | `hpoe_generation_usage` | 2 (last day 2026-11-28) |

Last 30 days: 155 sessions, 462 events, 4 distinct members.

Deployed Edge Functions: `campaign-email`, `campaign-email-events`, `send-claim-emails`, `hpoe-synthesize`.

Client flags in `index.html`:

| Flag | State |
| --- | --- |
| `HPEPersistentConsent` | `true` |
| `HPEParticipationPilot` | `true` |
| `HPOECollaborationPilot` | `true` |
| `HPOESyntheticPilot` | `true` |
| `HPOEReusableOutcomes` | `true` |
| `HPEResearchPilot` | unset |
| `HPOEOutcomeTransfer` | unset |
| `HPOEStructuredDiscovery` | unset |
| `HPOESharedDiscovery` | unset |
| `HPOECompositionalPilot` | unset |
| `ExperiencePresentationV033` | `{ allMembers: true }` (since #489, 2026-12-07) |
| `NearifyBranding` | one pilot member |
| `DiscoverIntelligence` | `true` (Gemini, asked per member) |

---

## 19. Source map

| Claim | Source |
| --- | --- |
| Mission, safeguards, pilot protocol | [HUMAN_POTENTIAL_ENGINE.md](HUMAN_POTENTIAL_ENGINE.md) (#369) |
| One card, no new navigation, no profile requirements | [HPE_EXPERIENCE_CONTRACT.md](HPE_EXPERIENCE_CONTRACT.md) |
| Published pathways: review, eligibility, 7-day ceiling | [HPE_PROVIDER_EVIDENCE_2026-11-26.md](HPE_PROVIDER_EVIDENCE_2026-11-26.md), [HPE_OPPORTUNITY_OPERATIONS.md](HPE_OPPORTUNITY_OPERATIONS.md), [HPE_REVIEWED_PUBLICATION.md](HPE_REVIEWED_PUBLICATION.md), `data/hpe-published-opportunities.json` (#370) |
| Research off; outcome protocol | [HPE_OUTCOME_PROTOCOL.md](HPE_OUTCOME_PROTOCOL.md), [HPE_PRIVATE_CONSENT_RELEASE.md](HPE_PRIVATE_CONSENT_RELEASE.md) |
| Topic match is not a mentorship offer | [HPE_LEARNING_OPPORTUNITIES.md](HPE_LEARNING_OPPORTUNITIES.md) |
| HPOE collaboration, outcomes, transfer, discovery inputs, audience | [HPOE_PILOT.md](HPOE_PILOT.md), `supabase/sql/migrations/20261128_hpoe_collaboration.sql` … `20261205_hpoe_experience_foundation.sql`; production `pg_proc` and tables |
| Offline learning is synthetic | [HPOE_EXPERIENTIAL_LEARNING.md](HPOE_EXPERIENTIAL_LEARNING.md) (#407, #412), [HPOE_TRANSFER_AND_ROBUSTNESS.md](HPOE_TRANSFER_AND_ROBUSTNESS.md) (#418) |
| #419 not confirmed; plan-and-hold baseline | PR #419 description; `docs/preregistrations/` on its branch |
| Real-outcome protocol draft, 619 per arm | [HPOE_REAL_OUTCOME_PROTOCOL.md](HPOE_REAL_OUTCOME_PROTOCOL.md), [HPOE_EXPERIENCE_DATA_CONTRACT.md](HPOE_EXPERIENCE_DATA_CONTRACT.md) |
| Gemini synthetic only, no personal data | [HPOE_GEMINI_VALIDATION.md](HPOE_GEMINI_VALIDATION.md), `supabase/functions/hpoe-synthesize/`, `assets/js/hpoe-collaboration.js` (line ~1026) |
| AI governance: offline versus sensitive releases | [AI_ORCHESTRATION.md](AI_ORCHESTRATION.md) (#423), [AI_BACKLOG.md](AI_BACKLOG.md) |
| Evidence levels; AI hypothesis never raises a level | `assets/js/intelligence/evidence-adapter.js` (#427) |
| Daily Brief sections, deterministic | `assets/js/intelligence/daily-brief-engine.js` (`generateDailyBrief`, sections at ~2570) (#427–#431) |
| Match needs and "You list" wording | #446; `_listedNeeds` (engine), `whyItFits`, `waysToGetInvolved` (`home-view.js`) |
| Home structure and attention | `assets/js/home-view.js`, `assets/js/start-daily-digest.js` (#442–#446) |
| Assistance engine, 7 playbooks, deterministic | `assets/js/assistance-interventions.js`, `assets/js/mobile-task-assistance.js`, `assets/js/mobile-goal-discovery.js` |
| Intents model | Production `community_intent_statements` checks; `begin_community_intent`, `confirm_community_intent`, `end_community_intent`, `get_my_community_intents` |
| Capability verification blocked | Production `guard_capability_verification` with RLS on `capability_attempts`; journey analysis of Nov 29 |
| Nearify presence authorization gap | PR #437; [NEARIFY_EVENT_PRESENCE_AUTHZ.md](NEARIFY_EVENT_PRESENCE_AUTHZ.md) |
| Legacy Nearify ingestion deprecated | [NEARIFY_LEGACY_INGESTION_DEPRECATION.md](NEARIFY_LEGACY_INGESTION_DEPRECATION.md), [NEARIFY_EVIDENCE_V2.md](NEARIFY_EVIDENCE_V2.md) |
| Nearify ambient pause and redesign | nearify-ios `docs/AMBIENT_PROXIMITY_PAUSE.md`, `Beacon/Services/AmbientProximity.swift:22` |
| Nearify thesis (interaction graph) | nearify-ios `docs/NEARIFY_THESIS.md` |
| Nearify does not show others' attendance | nearify-ios `docs/WEB_PARITY_PLAN.md` |
| Nearify bridge RPCs | nearify-ios `Beacon/Services/InnovationEngineBridgeService.swift` (line 559 recommendations call); production grants |
| Nearify session and authorization boundary | nearify-ios `docs/community-authorization-session-guard.md` |
| Usability findings and decisions 1–9 (Nov 30) | Home usability review and revised Home proposal (owner artifacts); ledger commit `1ac5287` on #432 |
| Open PRs #432, #435, #437, #438, #439, #441, #419 | GitHub PR states, 2026-11-30 |
