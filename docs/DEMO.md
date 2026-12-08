# Trace demo guide

Trace checks IEC 62304 traceability in Jira and Confluence: every software
requirement should link to a design document and to a passing verification
test. It works in three places: a Rovo agent, a project dashboard and an issue
sidebar panel. The dashboard and panel work without Rovo.

Trace is read-only in Jira: it never creates, edits or links work items. The
sidebar and dashboard suggest a missing link; you create it with Jira's own
**Link work item** form. Trace's only write is the traceability matrix page in
Confluence, when you ask for it.

Demo site: https://one-atlas-xjss.atlassian.net, Jira project **IPMP**
(INSULIN-PUMP), Confluence space **IPMP**.

## Demo data (after `node scripts/seed`)

| Item | State | Why |
| --- | --- | --- |
| SRS-003 (IPMP-3), SRS-008 (IPMP-8), SRS-009 (IPMP-9) | Untested | No linked test |
| SRS-004 (IPMP-4) | Failing | VT-004 (IPMP-16) failed, per its Confluence test record |
| VT-010 (IPMP-22) | Orphan test | Verifies no requirement (it is really the SRS-009 test) |
| SRS-012 (IPMP-12) | No design | No Confluence design page linked |

The starting numbers are: score 40/100, 8 of 12 requirements verified, 67%
coverage, 6 gaps (4 high and 2 medium). Class C is 4 of 8 verified.

Test results come from three sources. Trace uses the first one it finds:

1. A Confluence test record page linked from the test. The page carries the
   labels `test-record` plus `result-pass` or `result-fail`. In the demo,
   VT-004, VT-007 and VT-010 use this.
2. The Jira **Test result** field (Pass, Fail or Not run). The other tests use
   this.
3. A Jira label, `result-pass` or `result-fail`.

The record wins because it is the execution evidence. If it disagrees with
Jira, Trace raises a "result conflict" gap.

## 3-minute video script

Before recording, run `node scripts/seed` to restore the starting state. Then
open the dashboard once, so the cached result is fresh.

**0:00 to 0:20. The hook.** Say: "An auditor arrives Friday. Our insulin pump
software is IEC 62304 class C. Are we ready?"

**0:20 to 0:50. Rovo.**
1. Click **Ask Rovo** in the top navigation, then click the agent name ("Rovo") at the top of the panel to open the agent picker. Click inside **Search agents** before typing, or Jira's keyboard shortcuts open the Create dialog.
2. Choose **Trace IEC 62304 audit**.
3. Type `Is project IPMP audit-ready?` and press Enter.
4. Point at the first line. It says: "Not audit-ready: 3 requirements have no
   verification evidence (SRS-003 IPMP-3, SRS-008 IPMP-8, SRS-009 IPMP-9); 1
   requirement has a failing test (SRS-004 IPMP-4); ..."
5. Scroll to show the clauses and the suggestion: "VT-010 looks like it
   verifies SRS-009."

**0:50 to 1:30. Project dashboard (no Rovo needed).**
1. Open the INSULIN-PUMP space (click **INSULIN-PUMP** in the sidebar or in an issue's breadcrumb).
2. In the tabs along the top, open **More** and click **Trace audit readiness**. After the first visit it stays as a tab.
3. Show the score (40/100), "8 of 12" verified and the 67% coverage bar.
4. Show the gaps table, most severe first. Each item links to its issue.
5. Show the blue "Possible missing links" box: VT-010 matches SRS-009.
6. Show **Coverage by safety class**: Class C is at 50%.
7. Click **Build matrix**, then click the page link in the green message. The
   Confluence page "IPMP Traceability Matrix (IEC 62304)" opens.

**1:30 to 2:00. Issue sidebar.**
1. Open IPMP-9 (`/browse/IPMP-9`).
2. In the right-hand details area, expand **Trace (IEC 62304)**.
3. Show the red "Untested" lozenge, the linked design doc (SDS-01) and the
   suggestion that VT-010 (IPMP-22) shares its wording. Trace only suggests;
   the next step makes the link with Jira's own form.

**2:00 to 2:40. Fix it.**
1. Still on IPMP-9, click the **+** button under the title, then **Link work item**.
2. In the link type box choose **is verified by**. In the search box type `IPMP-22` and pick it from the list. Click outside the list, then click **Link**.
3. Say: "Trace re-checks automatically. Rapid edits are batched into one
   rescan after about 30 seconds."
4. Go back to the **Trace audit readiness** tab and wait about 30 seconds, then
   reload. The header says "after a new link" (**Re-check now** also works).
5. Show the new numbers: score 58/100, 9 of 12 verified, coverage 75%. Two
   gaps are gone: SRS-009 untested and VT-010 orphan.

**2:40 to 3:00. Close.** Say: "Every claim cites the issue key and the IEC
62304:2006+A1:2015 clause. The clause references are guidance, not legal or
regulatory advice. Trace finds the gaps; your quality team signs off."

After recording, run `node scripts/seed` again. It removes the demo link, so
the starting state comes back with the same IPMP keys.

## Judge test instructions

**Install**
- Use the install link from the Codegeist submission (production environment).
  Install the app in **both Jira and Confluence** on the same site: Jira is
  where it reads issues, and Confluence is where it writes the matrix page.
- Or, from source: run `npm install`, then `forge deploy`. Then run
  `forge install -p Jira` and `forge install -p Confluence`, both for your site.

**Seed demo data** (Node 22 or later, run in this folder):

```
export FORGE_EMAIL=you@example.com
export FORGE_API_TOKEN=<an Atlassian API token for that user>
export TRACE_SITE=your-site.atlassian.net
node scripts/seed
```

This creates the IPMP project, the "Verifies" link type, the "Test result"
field, the IPMP Confluence space, 4 design pages, 3 test record pages and 22
issues. It is safe to run again. It needs Jira and Confluence admin rights. If
the field cannot be created, Trace falls back to result labels.

**What to ask Rovo** (agent: **Trace IEC 62304 audit**):
- `Is project IPMP audit-ready?`
- `Which IPMP requirements have no verification test?`
- `Explain the trace for IPMP-4` (a failing test, from its Confluence record)
- `Explain the trace for IPMP-22` (an orphan test, with a link suggestion)
- `Which test could verify IPMP-9?` (the read-only suggest-links action:
  VT-010 shares wording with SRS-009; you confirm and link it with Jira's
  **Link work item** form)
- `Build the IPMP traceability matrix`

**Without Rovo:** open the IPMP project and choose project tabs > **More** >
**Trace audit readiness**, or open any IPMP issue and expand
**Trace (IEC 62304)**.

**Custom labels (optional):** on the Trace dashboard, scroll to **Settings** >
**Show label settings**. The fields show the defaults the demo uses (`req`,
`test`, `class-a/b/c`, `result-pass/result-fail`, `test-record`). As a project
administrator, change one (for example set the requirement label to `srs`),
click **Save**, and the dashboard re-checks with the new labels (0
requirements until issues carry `srs`). Click **Use defaults**, then **Save**,
to restore the demo. Users who are not project administrators see the fields
read-only.

**Notes**
- The agent appears twice in the Rovo picker, once from the Jira install and
  once from the Confluence install. They are the same agent; either works.
- Cached results are redacted for each viewer. Issues you cannot see show only
  their key, never their title. Design docs are named by their Jira link title
  or by page id, never by a page title read with someone else's permissions.
