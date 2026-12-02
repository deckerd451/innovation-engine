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

It adds no data paths, API or model calls, storage, telemetry or network requests, and no imagery.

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

## Flag and rollback

```html
<script>window.ExperiencePresentationV033 = { members: ["11484362-de0b-4774-8482-0f8d9581c8fc"] };</script>
```

- **On:** only for signed-in members whose community id is listed. The current pilot lists one community profile ID; all other members remain off. A missing flag, `enabled: true`, or no signed-in profile all mean off.
- **Rollback:**
  - set `members: []` or delete the flag line, then redeploy and reload;
  - or remove the two `experience-v033` tags from `index.html`.
- **Live check:** `ExperiencePresentation.apply()` re-reads the flag at once. Turning it off removes every class, attribute and element it added.

## Files

- `assets/css/experience-v033.css`: every rule is scoped to `html.xp-v033`.
- `assets/js/experience-v033.js`: the flag, class, typographic symbols, context disclosure, clearance and focus handling.
- `index.html`: the flag (off), plus one stylesheet and one script, at the end of `<body>`.
- `scripts/tests/browser/run-experience.mjs` and its CI step.
- This document.

## Automated evidence

`scripts/tests/test-experience-css.js` runs as part of `npm test`. It checks that every one of the stylesheet's selectors, inside `@media` too, is scoped to `html.xp-v033`. It also checks that the script makes no requests and uses no storage, and that the production allowlist contains only the single approved pilot member.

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
7. **Your judgement:** the visual match to the 0.3.3 reference, especially the Explore rail, which keeps some cyan accents inside its cards (see below).

## Known limits (left out on purpose)

- **Explore rail cards:** the cards inside the desktop rail ("Try this together", "Signals") keep their own cyan accents. Restyling them belongs with step 2.
- **Elsewhere:** Inbox, You, profile, project and onboarding screens are unchanged.
- **Layout:** no photography, and no new layout or bottom composer dock. The existing composer stays where it is, with clearance handled as described above.
- **Experience Lab features:** the possibility/convergence, plan review, learning and community insight components from the lab are steps 3–4 and are not included.
