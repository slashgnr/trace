# Trace: IEC 62304 audit readiness

Trace is a Forge app for Jira and Confluence. It checks the traceability that
IEC 62304 asks for: every software requirement should link to a design document
and to a passing verification test. It shows a readiness score, the gaps an
auditor would find (each tied to the IEC 62304:2006+A1:2015 clause it affects),
and coverage by safety class, and it can write the traceability matrix to a
Confluence page.

Trace works in three places:

- **Project dashboard:** project tabs > More > **Trace audit readiness**.
- **Issue sidebar:** open a requirement or test and expand **Trace (IEC 62304)**.
- **Rovo agent:** **Trace IEC 62304 audit** ("Is project IPMP audit-ready?").

The dashboard and sidebar work without Rovo.

## What Trace changes, and what it does not

- **Read-only in Jira.** Trace has only the `read:jira-work` scope. It never
  creates, edits or links work items.
- **It suggests links; you make them.** When an orphan test shares wording with
  an untested requirement, the sidebar and dashboard suggest the link. You
  create it with Jira's own **Link work item** form. Trace re-checks about 30
  seconds after the link appears.
- **Its one write is the matrix page.** When you click **Build matrix** (or ask
  the agent for the matrix), Trace creates or updates one Confluence page,
  "<project> Traceability Matrix (IEC 62304)". It also keeps a short result
  cache and the project's label settings in Forge storage.
- **No outside services.** Data stays in your Atlassian site.

## Judges: try it in 5 minutes

1. **Install.** Use the install link from the Codegeist submission. Install it
   in **both Jira and Confluence** on the same site (Jira is read, Confluence
   receives the matrix page).
2. **Get sample data.** Either:
   - Seed the demo project (Node 22 or later, Jira and Confluence admin rights):
     ```
     npm install
     export FORGE_EMAIL=you@example.com
     export FORGE_API_TOKEN=<an Atlassian API token for that user>
     export TRACE_SITE=your-site.atlassian.net
     node scripts/seed
     ```
     This creates project and space **IPMP** with 12 requirements, 10 tests,
     design pages and test records. It is safe to run again.
   - Or make a few issues by hand in any Jira project: label requirements
     `req` and tests `test`, add `class-a`, `class-b` or `class-c` for safety
     class, link each test to its requirement with any link type, and set a
     test result with the label `result-pass` or `result-fail`. Leave one
     requirement without a test to see a gap.
3. **Click.**
   - Project tabs > More > **Trace audit readiness**: score, gaps, coverage by
     safety class, "Possible missing links", **Build matrix**.
   - Open an untested requirement (IPMP-9 in the demo) and expand
     **Trace (IEC 62304)** in the details area.
   - Link the suggested test with Jira's **+** > **Link work item**, wait about
     30 seconds, then reload the dashboard and watch the score rise.
   - Ask Rovo: choose the agent **Trace IEC 62304 audit** and type
     `Is project IPMP audit-ready?`.

Expected starting numbers for the seeded project: score 40/100, 8 of 12
requirements verified, 67% coverage, 6 gaps. The full walkthrough is in
[docs/DEMO.md](docs/DEMO.md).

## Project settings: your own labels

The labels above are defaults. If a project uses other names (for example
`srs` for requirements, `sw-class-c` for safety class C, or `passed` for a
result), open the Trace dashboard, scroll to **Settings**, click **Show label
settings** and enter the labels for: requirement, test, safety class A, B and
C, pass result, fail result and Confluence test record. Each field takes one
or more comma separated labels; an empty field uses the default. Saving clears
the cached result, so the dashboard, issue panel, Rovo actions, event
re-checks and the matrix all use the new labels at once.

Settings are stored per project in Forge storage. Only project administrators
(or Jira administrators) can save them; Trace checks this with Jira's "Get my
permissions" API as the current user, so no extra scope is needed. Everyone
who can open the dashboard can see them.

## How Trace compares

Tools such as R4J (Requirements for Jira), Xray and Ketryx already give Jira
teams requirements and test traceability. Trace is narrower and adds three
things on top of plain traceability:

- **IEC 62304 clause mapping.** Every gap names the clause an auditor would
  cite (for example 5.7.1 for an untested requirement, 5.7.5 for a missing
  test record).
- **Safety class awareness.** Coverage is reported per IEC 62304 safety class
  (A, B, C), so a class C hole stands out.
- **A Rovo agent** that answers "are we audit-ready?" with the headline, the
  gaps, the clauses and one fix per gap, grounded only in what the checking
  engine returned.

Trace works with the issues, links and Confluence pages a team already has; it
does not add its own requirement or test issue types.

## Architecture

Trace is one Forge app (Node.js 24 runtime, UI Kit with native render). A pure
checking engine (`src/trace.js`) takes a snapshot of a project's issues, issue
links and linked Confluence pages (`src/data.js`, read as the current user) and
returns requirements, tests, gaps with severity and clause, link suggestions
and a summary. `src/service.js` runs the engine, caches the result in Forge
storage and redacts it per viewer, so a cached result never shows a title the
viewer cannot see. Three front ends share that engine: the Rovo agent and its
four actions (`src/index.js`: find gaps, build matrix, explain an item and the
read-only suggest links), and the UI Kit dashboard and issue panel
(`src/frontend`, via `src/resolvers`). Jira issue and issue-link events
(`src/triggers.js`) queue one batched re-check per project 30 seconds after the
first change, using a Forge async event queue. The matrix is rendered to
Confluence storage format and written as the user.

## Develop

```
npm install
npm test              # unit tests for the checking engine and settings
forge deploy
forge install -p Jira
forge install -p Confluence
```

## License

MIT. See [LICENSE](LICENSE).

Clause references are guidance to IEC 62304:2006+A1:2015, not legal or
regulatory advice. Trace is decision support; a qualified reviewer must confirm
traceability and compliance.
