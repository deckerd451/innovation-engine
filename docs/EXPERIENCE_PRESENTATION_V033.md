# Experience Presentation 0.3.3

**Status:** limited one-member pilot. Presentation only; the allowlist contains one explicitly approved community profile ID. All other members remain off. Broader activation requires separate owner authorization.

This is step 1 of the Experience Lab 0.3.3 handoff: the approved visual system on the existing Home composer, Explore and Discover. It uses the existing flows, intelligence, data and actions unchanged. The design reference is `experience-lab-v033-final.html`, used for its visual system only, not as source code.

## Preflight (2026-12-02)

| Item | Finding |
|---|---|
| `main` | `d229b83363c67f901522983b3b80e92856b9a316`, the same tree the handoff inspected |
| Deployed | GitHub Pages' latest deployment is `d229b833` (2026-12-01 22:47 UTC), so production matches `main` |
| #470 / #471 | Frozen heads untouched: `2601264f…` and `f59e2520…` |
| #472 (external knowledge pilot) | Changes `discover.js`, `discover.css` and `index.html` lines 779–790. This PR doesn't touch `discover.js` or `discover.css`, and its `index.html` lines are at the end of `<body>`, so the two merge in either order. It also styles #472's past-projects cards (`.dsc-past`) when both are on. |
| Login, auth callbacks, session restore, onboarding, sign-out | Not modified. The presentation is never applied before a member's profile has loaded, and it's removed on `user-logged-out`. |
| HPE / HPOE | Not touched, and no intelligence is duplicated |

## What it changes (only when on)

- **Visual system:**
  - Canvas `#080808`, surfaces `#1B1B1B` and `#171717`, line `#343434`, text `#FAFAFA` and `#B7B7B7`.
  - Accent `#80D6A3` with `#092418` on it, used for actions and selected states only.
  - System sans-serif. Radii 12/16/18/22.
  - No serif, gradients, gamification or progress decoration.
- **Navigation:** the existing app nav (side bar on desktop, bottom bar on phones) is restyled. The destinations are unchanged: Home, Explore, Inbox, You.
- **Home composer:** restyled. Same form, same submit path into Discover.
- **Explore:** the tabs, rows and actions, the desktop top bar, the search field and the contextual rail use the new surfaces. Same data and actions.
- **Discover:**
  - Every screen is restyled.
  - Each result row has a 60px **typographic symbol** (44px at 350px and below), because no photography is authorized. It is a real `aria-hidden` element, so it isn't read aloud in any browser.
  - Titles and descriptions always wrap; nothing is truncated.
  - The step labels wrap on narrow screens.
- **Your shared context:**
  - A disclosure on Discover's later screens showing the member's own words from the Reflect screen.
  - Open by default at 1100px and wider.
  - Text only, built with `textContent`. It isn't saved anywhere, and says so.
- **Mobile composer clearance and focus:**
  - Measured bottom-bar and Discover-header heights, the keyboard inset from `visualViewport`, and safe-area insets.
  - `scroll-padding` on the page and the Discover panel.
  - A focused control is scrolled just clear of the bottom bar, the sticky header or the keyboard.
  - While the keyboard is open on a phone, Discover ends above it and the bottom bar steps aside. This counts only when a text field has focus and the page isn't pinch-zoomed: zooming and panning never hide the bar, resize Discover or pull the page back.
  - The Discover text box grows with its text, up to 168px.
  - The sticky Discover header now carries the top safe area, so scrolled results never show under the status bar. This fixes a production issue.
  - Focus is a 2px accent ring with a 3px offset. Reduced motion is respected.
  - Field and chip boundaries use `#6E6E6E`, which is at least 3:1 against the canvas, the surfaces and the field background (WCAG 1.4.11). Selected chips also get an accent tint and bold text, so the state isn't shown by colour alone.
- **Focus restoration:** when the member closes Discover themselves (× or Escape) and focus would fall to the page, it returns to the control they were on, such as the Home composer. On touch screens it goes to that form's button rather than the text field, so the keyboard doesn't open. When a Discover action opens a profile or panel instead, focus is left there, never sent behind it. With the presentation off, production loses focus to `<body>` there. That's a WCAG 2.4.3 issue; this PR fixes it when the presentation is on. A `discover.js` fix can follow #472.

It adds no data paths, API or model calls, storage, telemetry or network requests, and no imagery. (The unified UI below adds one read for Explore photos; see "The one new read".)

## Correction 2 (2026-12-03): Discover composed like the Experience Lab

The first desktop test in production found two problems.

**Discover kept its legacy look.** On that page load the presentation never switched on, for Home or for Discover. Your screenshot shows this: the Discover panel is exactly the legacy `#07111f`, and Home's button behind the overlay is the legacy pale mint. The flag, the stylesheet, CSS specificity and the cache were all correct. The cause was the activation lifecycle:
- It switched on only when the one `profile-loaded` event arrived, and only if `window.currentUserProfile` was set by then.
- That event is deduplicated for the whole page (`event-deduplication.js`).
- It turned off on any `user-logged-out`.

So a session restore that missed the moment left the presentation off for the whole page. Now:
- it reads the profile from the same sources as Discover (`currentUserProfile`, then `CHProfile.state.profile`);
- it re-checks on later page events (`pageshow`, the page becoming visible, the first interactions) and briefly polls after load;
- it comes back after a sign-out and silent restore.

To diagnose, run `ExperiencePresentation.status()` in the console. It reports `on`, `signedIn`, `listed`, `flagListsAnyone`, `stylesheetLoaded` and `version`, and never any identifier. The cache versions are now `?v=20261203-discover`.

**Discover stayed dense and form-like.** Discover is now composed like the approved prototype. It's still presentation only: `discover.js` is unchanged, and the composition just moves, groups and reveals Discover's own elements, which keep their own listeners.
- **Conversation:**
  - the member's words open each screen as their turn, followed by "Innovation Engine" and the screen's heading as the reply;
  - Gemini's reading is a labelled reply in prose.
- **Understanding before search details:**
  - Reflect shows Gemini's reading and "What it would take", then the one action;
  - the keywords, related areas, what you'd like to do, what's in the way and what you bring sit together under "Refine what Discover looks for";
  - Gemini's extra search words sit under "What Gemini will also look for";
  - "That's not what I meant" and turning Gemini off stay in view.
- **Exploration before a project:**
  - on "Nothing here does this yet", the order is now: who could help, organizations, related projects and other approaches, then "Start it as a project" as the closing step;
  - the proposal picks ("what you tick below") stay in view right after "Start it as a project";
  - inviting, planning and what's still missing sit under one disclosure.
- **Fewer competing actions:**
  - one green action per screen;
  - actions on a result row are outlined choices;
  - other links are quiet;
  - no boxed panels where nothing is interactive.
- **Progressive disclosure:**
  - long lists of organizations (2) or results (4) show a few, then "Show N more". "Who could help" is never shortened, because Discover's "Invite" opens any member's row. #472's past projects are never shortened either, and stay right after the people;
  - each row shows its first reason, then "N more reasons".
- **Palette:** black, charcoal, white and restrained green at every stage. No navy, cyan, yellow, purple or gradients. "Idea from Gemini" is a neutral outlined label.
- **Home composer:** one rounded surface you write into, with "Discover ↗" inside it, sitting on the canvas without a panel.

Focus stays where Discover puts it: if composing moves the focused element (after "Add" or Gemini's "Show more"), focus is put back on it. The heading Discover focuses on each screen is described by the member's words (`aria-describedby`). Promoted ways are exposed as level-2 headings.

Turning the presentation off puts every moved element back, and Discover's markup is then identical to what it rendered; the suite checks this.

## Unified UI (2026-12-03): the whole app, same flag

The presentation now covers every screen, not only Home and Discover. It is still one flag, one pilot member, and still CSS plus reversible composition in `experience-v033.js`; nothing in the legacy screens' code, data, permissions or backend changed.

### Shared system (`assets/css/experience-v033-app.css`)

- **Tokens:** the 0.3.3 canvas, ink, muted text, field and hairline, one accent (green), plus semantic `--xp-danger`, `--xp-warn` and `--xp-unread`. Red and amber stay where they mean something (Disconnect, delete, pending).
- **Components:** panels and dialogs on the canvas with a hairline and no glow; 44px round close buttons; one filled button per surface (the accent) and outlined secondary buttons; inputs; round avatars (`.xp-avatar`); empty states; a 2px accent focus ring with a 3px offset.
- **Relationship marks (`.xp-rel`):** a word plus a mark, never colour alone: *Connected* (accent, filled dot) and *Pending* (amber, dashed ring).

### Screen decisions

- **Discover:** tighter vertical rhythm; requirement chips are smaller and muted so the conversation leads. The two "Start it as a project" buttons are consolidated into one inside the start section, next to the proposal picks, so the selected requirements are what the single button starts with. The duplicate is hidden (`data-xp-duplicate`), not removed, so rollback restores it.
- **Explore:** underline tabs; each person has a face, the consented photo where the member allowed it, initials otherwise; relationship marks; on desktop (≥1024px) people become a card grid that uses the width; "View profile" is a quiet link, so a row leads to the profile and then to connecting from there.
- **Inbox:** desktop is a full-height split pane beside the navigation, phones a single pane. Received bubbles are charcoal on the left, sent are light on the right; timestamps and day separators are readable (4.5:1); unread uses the accent; the composer stays on the canvas, above the bottom bar, and on the keyboard when typing.
- **You:** person first: who they are, what they're looking for right now, what they bring and like, then their network; editing is an outlined action; connected apps and settings sit under an "Account" heading at the end.
- **Person panel, Settings:** neutral canvas; one filled action (Message / Save); Disconnect in the danger colour.
- **Network and map:** the decorative node glow and filters are removed; current-user, recommended and focused nodes are told apart by stroke, not glow; filter chips match the shared chips.
- **Back and identity controls:** outlined, consistent.

### The one new read

Explore avatars need the photo fields the list doesn't load. `experience-v033.js` makes one read, `community` → `id, user_id, image_url, photo_visible, photo_consent_at, avatar_storage_path` (no names), for at most 200 ids at a time of the rows on screen, through the signed-in client (so RLS applies).

It then applies the existing photo policy first (`window.shouldHideProfilePhoto`: consent with a recorded date, yourself, or an admin). Only for members that policy allows, and only if their avatar is in the private bucket, it calls the existing `window.refreshProfilePhotoUrl`, which asks Storage for a one-hour signed URL. This is the same way the profile panel shows a private avatar today. It runs six at a time and never for a member the policy hides. Photos are shown only through `window.profilePhotoUrl(person)`.

The decisions are cached for 55 minutes, cleared when the presentation stops (they depend on who is viewing), and a reply that arrives after it stops is dropped. A photo that fails to load falls back to initials and isn't retried. A failed read waits 60 seconds before trying again.

`test-experience-css.js` enforces several things:
- this is the only read, with exactly these columns;
- there are no direct Storage calls;
- signing happens in one place, after the policy filter;
- the cache is cleared on stop;
- nothing writes, or calls RPCs, functions or channels.

### Limits

- **Map canvas:** the D3 map doesn't render against the test fixtures, so its changes (no glow, strokes, chips) are verified by CSS only. Check it on the live site.
- **Project and organization details, notifications:** restyled through the shared panel, chip and button rules; the fixtures have no data for a full project detail or notification list, so they aren't screenshotted.
- **Home:** the hierarchy changes are the 0.3.3 ones plus the shared components; no new structure.
- **Fixture names** like "Dana (fixture)" give odd initials in screenshots ("D("); real names don't.

## Editorial layer (0.3.4, 2026-12-03): the Experience Lab's visual character

Same flag, same pilot member. This brings the Experience Lab's photography, large type, space and image-led cards to production screens, without its simulated intelligence, fictional records or session-only state.

**Lab vs production (what changed):**

| Lab | Production before | Now |
|---|---|---|
| Hero: eyebrow, 78px headline, photograph beside it | 52px headline, no image | Eyebrow, up to 66px headline (the question is longer), a hero photograph beside it on desktop and below the composer on phones |
| "Possibility begins here" with image tiles | Nothing between the composer and "Already working on something?" | Three image-led ways in, each a real action: start (focuses the composer), Explore projects, Explore people |
| Image-led possibility cards | Text rows | Explore projects, organizations and opportunities are image cards; past CharlestonHacks projects in Discover are image cards (the photo replaces the letter mark) |
| 24/32px radii, #151916 surfaces, hairlines | Mixed | Lab radii, surface and line colours |
| Large page titles | 20px "Explore" | Explore title at display size |

**Photography** (`assets/js/editorial-photos.js`, `assets/img/editorial/`):
- Five Unsplash-licensed photos, served from this site, never hotlinked: the Ravenel Bridge, people planting together, a working session, a community garden, seedlings. Each records whether it shows people (`people: true/false`).
- Every photo carries a visible label, "Illustrative photo · Photographer / Unsplash", and is decorative to assistive technology (`alt=""`; card figures are `aria-hidden`, so the caption isn't read before every card).
- **Cards about real records** (Explore projects, organizations, opportunities; past CharlestonHacks projects) use only photos with no recognisable people (the bridge, the seedlings), labelled "Illustrative photo, not of this project" (or organization, or opportunity), so a stock photo never reads as that team or event. Photos of people appear only on Home's hero and "ways in" tiles, which aren't about any record.
- Member photos are never replaced: Explore people keep their own photo (with consent) or initials.
- The same record always gets the same photo, and neighbouring cards differ.
- To use community or Devpost photography, replace a file and set `kind: 'community'` with an approval record. The README in `assets/img/editorial/` explains this, and the guard test refuses a community photo with no approval.
- Devpost project images aren't used. Reuse of the project text was authorized; reuse of the images was not.

**Not changed:** navigation (Home, Explore, Inbox, You), production behaviour, Gemini, data, permissions.

**Limits:**
- The photos are ~800–1100px web copies. Re-export them from the originals before a wider release.
- The Explore rail ("Next steps") is unchanged in this increment.

## Explore: the direct way to people (hybrid decision, 2026-12-03)

The owner's hybrid decision (see the architecture doc): Home stays idea-first, and Explore becomes the direct way to people. For pilot members with the presentation, **Explore → People** changes in four ways:

- **Why this person:** each row says why the person matters to you, in declared terms only. For someone you're not connected to, it's "You both list design and Python" or "Lists public speaking", from their limited profile (first three skills). For a connection, it adds "You both list …".
- **Order:** people who share something with you come first, then the rest, alphabetically.
- **Contact from the row:**
  - **Message** for connections opens the conversation in Inbox, through the existing `openMessageForUser`.
  - **Connect** for others shows, in place, what will happen ("They see your profile and can accept or decline"). Only **Send request** sends anything: a plain pending request (`type: 'generic'`), checked first for an existing request or connection. An optional note (up to 280 characters, labelled "only they see it") can go with the request.
  - A pending request says "Connection request" once, with no second label.
- **Request notes** (`assets/js/connection-notes.js`, migration `20261207_connection_request_note.sql`): `connections.request_note` is written once by the sender and can't be changed afterwards by either member (the connection trigger rejects it). Only the two members can read it, as with the rest of the row; notifications don't include it. It shows as plain text in the person panel ("Their note" / "Your note") and in the requests panel, for everyone, not only pilot members. Before the migration is applied, reads show no notes and a send goes without the note, with a toast saying so.
- **Profile** stays on every row, as before.

**Unchanged:** consent (a first message still follows an accepted connection), data reads, and everyone without the flag. Turning the presentation off re-renders the old rows. The `experience-presentation-change` event tells Explore to redraw.

## Home: a lighter idea flow (hybrid decision, 2026-12-03)

For pilot members, an idea typed on Home now opens Discover **straight on "What could happen"**. Before, it went through "Here's what I heard" and "That's right, show me" first.

- **Top of the screen:** the member's words, then "Change what I heard", which opens the unchanged Reflect screen. Back also returns to it.
- **The real options come first:** the strongest possibility, who could help (Message, or Ask to connect with a note they see and edit), what's already happening and past projects.
- **One screen fewer** between an idea and its first action.
- **Unchanged:** Reflect itself, the Gemini offer (still on the results screen), Listen for an empty start, and everyone without the flag.
- **Removal:** the line carries `data-xp`, so turning the presentation off removes it.

## Flag and rollback

```html
<script>window.ExperiencePresentationV033 = { allMembers: true, members: ["11484362-de0b-4774-8482-0f8d9581c8fc"] };</script>
<script>window.NearifyBranding = { members: ["11484362-de0b-4774-8482-0f8d9581c8fc"] };</script>
```

- **On:** for every signed-in member (`allMembers: true`, owner decision of 2026-12-03, "add all"). `members` still lists the original pilot. A missing flag, `enabled: true`, or no signed-in profile all mean off.
- **Nearify branding** (the "Nearify" heading and the "Nearify | CharlestonHacks" title) follows the presentation but only for the members `NearifyBranding` lists: still the one pilot member (owner's choice when widening). `NearifyBranding = true` would brand everyone with the presentation.
- **Rollback:**
  - back to the pilot: set `allMembers: false` (or remove it), then redeploy and reload;
  - off for everyone: also set `members: []` or delete the flag line;
  - or remove the three `experience-v033` tags (two stylesheets, one script) from `index.html`.
- **Live check:** `ExperiencePresentation.apply()` re-reads the flag at once. Turning it off removes every class, attribute and element it added.
- **Tests:** the browser suites run the page as shipped (presentation on). Suites about the legacy screens pin it off: `appHarness({ presentation: false })` (screen-system) and run-discover's boot (Discover's own behaviour; run-experience covers Discover with it on). run-unified-ui and run-experience check it on by default, then off and on again.

## Files

- `assets/css/experience-v033.css`: Home and Discover; every rule is scoped to `html.xp-v033`.
- `assets/css/experience-v033-app.css`: the shared system and every other screen; also scoped.
- `assets/js/experience-v033.js`: the flag, class, typographic symbols, context disclosure, clearance and focus handling.
- `index.html`: the flag (off), plus one stylesheet and one script, at the end of `<body>`.
- `scripts/tests/browser/run-experience.mjs` and its CI step.
- `scripts/tests/browser/run-unified-ui.mjs`: the whole-app suite.
- This document.

## Automated evidence

`scripts/tests/test-experience-css.js` runs as part of `npm test`. It checks that every one of the stylesheet's selectors, inside `@media` too, is scoped to `html.xp-v033`. It also checks that the script's only request is the photo read above (plus signed URLs for policy-allowed private avatars), that it uses no browser storage, and that the production allowlist contains only the single approved pilot member.

`node scripts/tests/browser/run-experience.mjs` runs 93 checks at 390, 320 and 1440px in headless Chrome, against the synthetic community. Screenshots are saved to `$TMPDIR/ie-experience`. The checks cover:

- **Flag behaviour:**
  - off by default and for unlisted members;
  - never on before sign-in;
  - turning it off restores everything at once;
  - signing out removes it.
- **Behaviour unchanged:**
  - same navigation destinations;
  - Reflect, ways in, results, sources, links (`href`, `target`, `rel`) and actions are identical to the presentation off, compared by `textContent`;
  - no added Gemini requests.
- **Visual system:** the approved canvas and accent, and no serif.
- **Layout:**
  - typographic symbols are hidden from assistive technology;
  - result copy is at least 130px wide;
  - no sideways overflow on Home, Explore or Discover;
  - Discover controls are at least 44px tall.
- **Focus:**
  - keyboard focus is a 2px accent ring with a 3px offset;
  - a focused control is brought clear of the bottom bar and the sticky header;
  - results never show above the sticky header;
  - closing Discover returns focus to the composer;
  - opening a profile from Discover doesn't send focus behind it;
  - pinch-zoom isn't mistaken for the keyboard;
  - going back to the start shows no out-of-date shared context.
- **Axe:** WCAG 2.2 AA on the results screen finds nothing new and no contrast failures.
- **Helpers:** the keyboard-inset and symbol helpers.

`node scripts/tests/browser/run-unified-ui.mjs` runs 145 checks at 320, 390, 768 and 1440px on the parity fixtures (20 conversations, people you met, an organization). `UI_SHOTS=1` also saves flag-off ("before") and flag-on ("after") screenshots of every screen at every width. At each width:

- **Off:** off by default; Explore has no presentation elements.
- **On:** no legacy navy, cyan or purple on Home, Explore (all five tabs), Network, Inbox (also while typing), You, Settings and the person panel; no sideways overflow.
- **Explore:** every person has a face hidden from assistive technology; a photo only for the consenting member, initials otherwise; connected and pending marked; at least two card columns on desktop; keyboard focus shows the accent ring.
- **Inbox:** fills its space on desktop; the composer sits above the bottom bar on phones; sent and received bubbles are on opposite sides with different colours; sending still works; controls are at least 44px.
- **You:** the order header → right now → cards → network → Account → apps → actions; Edit is not filled.
- **Settings and person panel:** exactly one filled action; panel actions at least 44px.
- **Axe:** WCAG 2.2 AA finds nothing on Explore, Inbox or You that isn't also there with the flag off.
- **Rollback, in place (no re-render between snapshots):** You's markup and Explore's rows return byte for byte, and nothing is left behind.
- **Photos:**
  - a failing photo falls back to initials and isn't requested again;
  - a reply that arrives after turning off adds nothing, and leaves no photo decision for the next viewer.
- **Delete in Inbox:** a 44px hit area that grows away from the message, never over its text, in the danger colour.

## Needs testing on real devices (owner)

Headless Chrome can't open a native keyboard or run a screen reader. Turn the flag on for your own account on a preview build, and on each device check the following.

1. **iPhone, Safari** (a recent iOS):
   - Type in the Home composer and in Discover's text boxes: the field and its button stay visible above the keyboard, and the bottom bar doesn't cover them.
   - Rotate the phone.
   - Close the keyboard: nothing is left offset.
   - Scroll the results: nothing shows under the status bar or the Dynamic Island.
2. **iPhone, VoiceOver:**
   - Home → Discover → results → close. Symbols are not read.
   - "Your shared context" is announced as a collapsed or expanded disclosure.
   - Closing Discover lands back on the composer.
3. **Android, Chrome:**
   - The same keyboard checks as on iPhone (Chrome resizes the viewport differently).
   - Gesture navigation and the 3-button bar.
4. **Android, TalkBack:** the same as VoiceOver.
5. **Text size:**
   - iOS Larger Text at its largest, and browser zoom at 200%: text wraps, nothing is truncated, and no sideways scrolling.
6. **Desktop keyboard only:** Tab through Explore and Discover. The focus ring is always visible and never hidden under a sticky header.
7. **Inbox on a phone:** open a conversation, type: the composer sits on the keyboard, the bottom bar steps aside and comes back after you close the keyboard.
8. **Network map (live data):** no glow; you, recommended and focused people are distinguishable; tap a person, then Message.
9. **Explore photos:** members who consented show their photo; others show initials.
10. **Your judgement:** the visual match to the 0.3.3 reference.

## Known limits (left out on purpose)

- **Onboarding** is unchanged.
- **Layout:** no new bottom composer dock. The existing composer stays where it is, with clearance handled as described above.
- **Experience Lab features:** the possibility/convergence, plan review, learning and community insight components from the lab are steps 3–4 and are not included.
