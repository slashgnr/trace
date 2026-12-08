# Marketplace listing draft: Trace

**App name:** Trace: IEC 62304 audit readiness
**Tagline (short):** See if your medical device software is audit-ready, right in Jira and Confluence.
**Vendor:** Trace Labs
**Hosting / price:** Cloud, Forge, free
**Products:** Jira, Confluence
**Category:** Project management / Quality and compliance (nearest available)

## Summary
Trace checks that every software requirement is linked to a design document and to a passing verification test, the traceability IEC 62304 asks for. It shows a readiness score, the gaps an auditor would find, coverage by safety class, and builds the traceability matrix as a Confluence page.

## Highlights
1. **Readiness at a glance.** A project dashboard with a readiness score, coverage, and every gap ranked by severity, each tied to the IEC 62304 clause it affects.
2. **Fix gaps where you work.** The issue sidebar shows whether a requirement is untested, its safety class, and suggests which orphan test probably verifies it. You make the link with Jira's own Link work item form; Trace never changes your issues and re-checks about 30 seconds after the link appears.
3. **Matrix and Rovo agent.** One click writes the traceability matrix to Confluence. Ask the Trace Rovo agent "is IPMP audit-ready?" and get the headline, the gaps and the fixes.

## How it works
- Requirements are Jira work items labelled `req`; tests are labelled `test`; safety class is `class-a/b/c`.
- Test results come from the linked Confluence test record, then the "Test result" field, then a result label.
- Read-only in Jira (only the read:jira-work scope). The one thing Trace writes is the traceability matrix page in Confluence, when you ask for it.
- The dashboard is under the project tabs: More > Trace audit readiness.
- Data stays in your Atlassian site. Trace runs on Forge and calls no outside services.

## Disclaimer
Trace helps you find traceability gaps. It is not a certification tool and does not replace your quality system, your notified body or regulatory advice.

## Links
- Demo video: https://youtu.be/YCZoJfqK59E
- Documentation: docs/DEMO.md (to be published as a public page before submission)
- Support: vendor email on the Trace Labs partner profile
