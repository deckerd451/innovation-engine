# Functional reduction — first release slice

Purpose: help members convert an aspiration into useful real-world collaboration.
Keep four destinations; no additional engagement or reputation mechanics.

## Retired rather than hidden

- Remove the parallel Home activity dashboard, its rendered cards and its
  default recommendation refreshes. Select one real, permission-checked
  collaboration action (not a guess) from the current brief. Inbound requests
  and confirmation still belong in Inbox; the actual stage and consent
  transitions remain in the canonical collaboration detail in You.
- Remove standalone endorsement and network-statistics dialogs, entry points,
  global open/close handlers and associated query/render code.
- Remove the reflection's downloadable network report, export API and the
  legacy START HTML report generator, not the data or account privacy controls.
- No repeated project previews or greeting/avatar block on Home (phone or
  desktop; the member's photo is on You, and an administrator's desktop button
  stays). The question is Home's main heading; list all of
  a member's active projects behind one native disclosure. Keep user-chosen
  Discover steps and their explicitly self-reported status behind another
  disclosure, with matching wording in Discover. Keep the aspiration composer.

## Boundaries and next slice

This is member UI retirement, **not database deletion**. The network
relationship/matching engine and permission-filtered evidence record, project
and capability workflows, opt-in/withdrawal, messages, Inbox requests and
all collaboration controls remain. No production data read or schema change.
The network map/Reflection, contextual skill and organization interfaces,
organization-owner workflows and optional profile fields have shared navigation,
evidence or admin dependencies; their standalone surfaces need a subsequent
dependency-aware retirement before deleting their implementation. Do not
remove data access or outcome validity checks merely to reduce the UI. Existing
CYNQ/theme/BBS retirement PRs are separate work.

Retiring Home's activity dashboard removes the only place a phone showed the
member's record gathered together (Capability Memory, requests and offers,
finished work). Nothing is deleted: desktop Network still shows every section
in its Next steps panel, collaborations are in You, and finished tasks are in
each project's Work. Whether phones need a gathered view is an owner decision
for the next slice.

This is design judgment, not engagement analytics. Evaluate actual voluntary
connections, confirmed collaboration and reusable outputs, not time on site.
Verify one-action, empty-state, stale-account, permission, navigation, mobile
and desktop regressions. Treat this as a sensitive release; passing CI is
necessary but not sufficient: qualified independent human review of the exact
head followed by separate owner authorization is required.
