# Trace: IEC 62304 audit readiness for Jira and Confluence

Trace is an Atlassian Forge app for medical device software teams. It checks that every software requirement in Jira is linked to a design document in Confluence and to a passing verification test, the traceability IEC 62304 asks for, and shows what an auditor would find.

- **Project dashboard:** readiness score, coverage, every gap ranked by severity with its IEC 62304 clause, and coverage by safety class.
- **Issue sidebar:** untested requirements, safety class, and the orphan test that probably verifies it (a person confirms every link).
- **Traceability matrix:** one click writes it to Confluence.
- **Rovo agent:** ask "is IPMP audit-ready?" and get the headline, gaps and fixes.

Demo video: https://youtu.be/YCZoJfqK59E

Trace runs entirely on Atlassian Forge and calls no outside services. See [Privacy](docs/PRIVACY.md) and [Terms](docs/TERMS.md). Judges and testers: [docs/DEMO.md](docs/DEMO.md).

Trace helps find traceability gaps. It is not a certification tool and does not replace your quality system or regulatory advice.

Built for Atlassian Codegeist 2026 by Trace Labs, with AI coding assistance; every change was reviewed and tested.
