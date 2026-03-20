# DIYA

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js](https://img.shields.io/badge/Node.js-v24%2B-green.svg)](https://nodejs.org/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.9-blue.svg)](https://www.typescriptlang.org/)

**A CLI accessibility auditor for cybersecurity tool web interfaces, with NICE Cybersecurity Workforce Framework integration.**

DIYA (Did I? Yeah, Accessible!) programmatically evaluates cybersecurity tool web interfaces for accessibility and screen reader usability. It drives a headless Chromium browser via Playwright, runs eight specialized auditors against each page, computes weighted composite scores, and generates reports in JSON, HTML, and CSV formats. An optional module maps audit findings to NICE Protect & Defend work role TKS items (Tasks, Knowledge, Skills), enabling organizations to assess whether their cybersecurity tools are accessible to the workforce roles that depend on them.

## Motivation

Cybersecurity tools play a critical role in organizational defense, yet their web interfaces are rarely evaluated for accessibility. Analysts who rely on assistive technologies face barriers that range from missing ARIA labels to fully keyboard-inaccessible workflows. DIYA addresses this gap by providing automated, repeatable accessibility audits purpose-built for the cybersecurity domain, and by connecting those audit results to the NICE Cybersecurity Workforce Framework to quantify how accessibility barriers impact specific Protect & Defend work roles.

This tool was developed as part of an academic study on the accessibility and usability of cybersecurity tool web interfaces.

## Table of Contents

- [Features](#features)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
- [Quick Start](#quick-start)
- [Usage](#usage)
  - [Single URL Mode](#single-url-mode)
  - [Config-Driven Mode](#config-driven-mode)
  - [NICE Framework Matrix](#nice-framework-matrix)
  - [Options Reference](#options-reference)
- [Authentication](#authentication)
- [Tool Profiles](#tool-profiles)
- [Auditors](#auditors)
- [Reports](#reports)
  - [JSON](#json)
  - [HTML](#html)
  - [CSV](#csv)
- [Scoring](#scoring)
  - [Page Composite Score](#page-composite-score)
  - [Weight Redistribution](#weight-redistribution)
  - [NICE Task Scoring](#nice-task-scoring)
- [NICE Framework Integration](#nice-framework-integration)
  - [Coverage Statuses](#coverage-statuses)
  - [Task Definitions](#task-definitions)
- [Project Structure](#project-structure)
- [Development](#development)
  - [Running Tests](#running-tests)
  - [Type Checking](#type-checking)
  - [Building](#building)
- [Contributing](#contributing)
- [Citation](#citation)
- [License](#license)

## Features

- **8 specialized auditors** targeting WCAG compliance, ARIA usage, semantic structure, form accessibility, keyboard navigation, screen reader compatibility, dynamic content, and interaction cost
- **Weighted composite scoring** with configurable auditor weights and automatic redistribution when auditors are skipped
- **NICE Framework mapping** that connects accessibility findings to Protect & Defend work role TKS items across 7 roles
- **Multi-format reports** in JSON, HTML (self-contained, interactive), and CSV
- **Tool profiles** with built-in support for Arkime, Wazuh, OpenVAS, and MISP
- **5 authentication methods**: none, form, cookie, header, and HTTP digest
- **CDP-based accessibility tree extraction** using `Accessibility.getFullAXTree` for accurate screen reader simulation

## Prerequisites

- **Node.js** v24 or later
- **npm**

## Installation

```bash
git clone https://github.com/liquidswrds/DIYA.git
cd DIYA
npm install
npx playwright install chromium
```

## Quick Start

Audit a single page:

```bash
npx ts-node src/index.ts --url https://example.com
```

This runs all eight auditors and writes a JSON report to `./reports/`.

Audit with an HTML report:

```bash
npx ts-node src/index.ts --url https://example.com --format json,html
```

Audit Arkime (requires a running instance):

```bash
DIYA_USERNAME=admin DIYA_PASSWORD=admin \
  npx ts-node src/index.ts --tool arkime --format json,html
```

Audit Arkime with NICE coverage analysis:

```bash
DIYA_USERNAME=admin DIYA_PASSWORD=admin \
  npx ts-node src/index.ts --tool arkime --nice-matrix --format json,html
```

## Usage

### Single URL Mode

Audit a single URL without a config file:

```bash
npx ts-node src/index.ts --url <url> [options]
```

**Example:**

```bash
npx ts-node src/index.ts --url https://example.com --output ./reports --format json,html,csv
```

### Config-Driven Mode

Audit multiple pages defined in a tool profile:

```bash
npx ts-node src/index.ts --tool <name> [options]
```

**Examples:**

```bash
# Audit all pages for a tool
npx ts-node src/index.ts --tool arkime

# Audit specific pages only
npx ts-node src/index.ts --tool arkime --pages "Sessions,Connections"

# Use a custom config file
npx ts-node src/index.ts --tool arkime --config ./my-config.json
```

### NICE Framework Matrix

Generate a NICE Protect & Defend coverage matrix alongside the audit:

```bash
npx ts-node src/index.ts --tool arkime --nice-matrix --format json,html
```

The `--nice-tasks` path defaults to `./config/<tool>-tasks.json`, so `--tool arkime` auto-resolves to `./config/arkime-tasks.json`.

### Options Reference

| Option | Description | Default |
|---|---|---|
| `--url <url>` | Single URL to audit (overrides `--tool`) | — |
| `--tool <name>` | Tool profile name from config file | — |
| `--config <path>` | Path to tool profiles config | `./config/tool-profiles.json` |
| `--pages <names>` | Comma-separated page name filter | All pages |
| `--output <dir>` | Report output directory | `./reports` |
| `--format <types>` | Comma-separated: `json`, `html`, `csv` | `json` |
| `--skip-interactive` | Skip keyboard and dynamic auditors | `false` |
| `--headed` | Run browser in visible (non-headless) mode | `false` |
| `--verbose` | Enable debug-level logging | `false` |
| `--nice-matrix` | Generate NICE coverage matrix | `false` |
| `--nice-roles <path>` | NICE roles config file | `./config/nice-pd-roles.json` |
| `--nice-tasks <path>` | Task definitions config file | `./config/<tool>-tasks.json` |
| `--help` | Show help message | — |

A legacy positional syntax is also supported:

```bash
npx ts-node src/index.ts <url> [output-path]
```

## Authentication

DIYA supports five authentication methods, configured per tool profile.

| Method | Credentials | How It Works |
|---|---|---|
| `none` | — | No authentication |
| `form` | `DIYA_USERNAME`, `DIYA_PASSWORD` | Navigates to login page, fills and submits form fields |
| `cookie` | JSON cookie file | Loads cookies from file into the browser context |
| `header` | Token env var (e.g. `DIYA_TOKEN`) | Sets a custom HTTP header on all requests |
| `digest` | `DIYA_USERNAME`, `DIYA_PASSWORD` | HTTP digest auth via Playwright's `httpCredentials` |

Credentials resolve in order: tool-specific env vars (e.g. `ARKIME_USERNAME`) first, then the global `DIYA_USERNAME` / `DIYA_PASSWORD` fallback.

```bash
export DIYA_USERNAME=admin
export DIYA_PASSWORD=admin
```

Or inline:

```bash
DIYA_USERNAME=admin DIYA_PASSWORD=admin npx ts-node src/index.ts --tool arkime
```

## Tool Profiles

Tool profiles live in `config/tool-profiles.json`. Each profile defines a base URL, auth method, and pages to audit. DIYA ships with profiles for four cybersecurity tools:

| Tool | Auth Method | Pages |
|---|---|---|
| Arkime | digest | 10 |
| Wazuh | form | 16 |
| OpenVAS | form | 43 |
| MISP | form | 40 |

**Example profile:**

```json
{
  "tools": {
    "arkime": {
      "baseUrl": "http://localhost:8005",
      "authMethod": "digest",
      "pages": [
        { "name": "Sessions", "path": "/sessions" },
        { "name": "SPI View", "path": "/spiview" },
        { "name": "Connections", "path": "/connections" }
      ]
    }
  }
}
```

**Adding a new tool:**

1. Add an entry under `"tools"` with `baseUrl`, `authMethod`, and `pages`.
2. For form auth, also include `loginUrl`, `usernameField`, and `passwordField`.
3. For self-signed TLS, set `"tlsInsecure": true`.
4. Run: `npx ts-node src/index.ts --tool <your-tool-name>`

**Supported `authMethod` values:** `none`, `form`, `cookie`, `header`, `digest`

## Auditors

DIYA runs eight auditors, each targeting a specific accessibility concern.

| Auditor | Type | What It Checks |
|---|---|---|
| **wcag-baseline** | Non-interactive | WCAG 2.0 A/AA violations via axe-core |
| **aria** | Non-interactive | ARIA attribute coverage and correctness |
| **semantic** | Non-interactive | Heading hierarchy, page landmarks, table semantics |
| **form** | Non-interactive | Form field labels, required indication, fieldset grouping |
| **interaction-cost** | Non-interactive | Skip links, keyboard shortcuts |
| **screen-reader** | Non-interactive | Screen reader compatibility: accessible names, roles, live region announcements |
| **keyboard** | Interactive | Keyboard reachability, focus traps, tab order |
| **dynamic** | Interactive | Live regions, ARIA dialog accessibility |

Non-interactive auditors (6) run concurrently. Interactive auditors (keyboard and dynamic) run sequentially because they mutate page state.

Use `--skip-interactive` to skip the keyboard and dynamic auditors. Skipped auditors appear in reports with a `skipped: true` flag and their weight is redistributed to the remaining auditors.

## Reports

### JSON

The default output. Contains full metadata, per-page scores, all auditor results, an issues summary, and optional NICE coverage data.

```bash
npx ts-node src/index.ts --url https://example.com --format json
```

Output: `./reports/<name>-audit.json`

**Structure overview:**

```json
{
  "metadata": {
    "toolName": "manual",
    "baseUrl": "https://example.com",
    "timestamp": "2026-02-10T16:04:10.031Z",
    "auditorCount": 8,
    "pageCount": 1
  },
  "pages": [
    {
      "pageName": "audit-target",
      "auditResults": [ "..." ],
      "compositeScore": 0.85
    }
  ],
  "overallScore": 0.85,
  "issuesSummary": {
    "critical": 0,
    "major": 2,
    "minor": 5,
    "total": 7
  },
  "niceCoverage": {
    "tksCoverages": [ "..." ],
    "roleCoverages": [ "..." ],
    "summary": { "..." }
  }
}
```

The `niceCoverage` field is present only when `--nice-matrix` is enabled.

### HTML

An interactive report with color-coded scores, per-page breakdowns, and issue details with severity badges.

```bash
npx ts-node src/index.ts --url https://example.com --format html
```

Output: `./reports/<name>-audit.html`

When `--nice-matrix` is enabled the HTML report includes additional sections:

- **Score bridge** explaining the relationship between audit scores and NICE coverage
- **Role coverage cards** with per-role accessible/partial/inaccessible/insufficient-data TKS counts
- **Assessment completeness banner** warning when confidence is below 0.7
- **TKS detail table** with client-side sorting and filtering by status

### CSV

Two CSV files, one for issues, one for metrics.

```bash
npx ts-node src/index.ts --url https://example.com --format csv
```

Output:
- `./reports/<name>-issues.csv` — One row per issue (auditor, severity, element, description)
- `./reports/<name>-metrics.csv` — One row per page/auditor (all metric values)

When `--nice-matrix` is enabled, a third file is produced:
- `./reports/nice-coverage.csv` — Per-TKS accessibility status

Multiple formats can be combined:

```bash
npx ts-node src/index.ts --url https://example.com --format json,html,csv
```

## Scoring

### Page Composite Score

Each auditor produces raw metrics. The scorer computes a 0-1 score per auditor, then combines them into a weighted composite score per page.

**Auditor weights:**

| Auditor | Weight |
|---|---|
| keyboard | 0.25 |
| wcag-baseline | 0.15 |
| semantic | 0.15 |
| screen-reader | 0.15 |
| aria | 0.10 |
| form | 0.10 |
| dynamic | 0.05 |
| interaction-cost | 0.05 |

Keyboard reachability carries the highest weight because it is the most critical factor for screen reader usability.

**Score interpretation:**

| Score Range | Meaning |
|---|---|
| 0.8 - 1.0 | Good accessibility |
| 0.6 - 0.8 | Needs improvement |
| 0.4 - 0.6 | Poor accessibility |
| 0.0 - 0.4 | Critical accessibility issues |

### Weight Redistribution

When auditors are skipped (via `--skip-interactive`), their weight is redistributed proportionally to the remaining auditors rather than penalizing the score. For example, skipping keyboard (0.25) and dynamic (0.05) leaves 0.70 of total weight among 6 auditors. Each remaining auditor's effective weight becomes its original weight divided by 0.70.

### NICE Task Scoring

When `--nice-matrix` is enabled, each task is scored across four dimensions:

| Dimension | Weight | What It Measures |
|---|---|---|
| Discoverable | 0.25 | Can the target element be found in the accessibility tree? |
| Operable | 0.40 | Are the task steps achievable via keyboard? |
| Navigational Complexity | 0.15 | How many steps are required to reach the target element? |
| Completion Feedback | 0.20 | Is task completion announced via ARIA live region? |

Each task receives a composite score (weighted average of available dimensions) and a confidence value (0-1) reflecting what fraction of the dimensions were actually assessed. When an auditor is skipped, its dimension becomes unavailable and the weight redistributes to the remaining dimensions.

## NICE Framework Integration

DIYA can optionally map audit results to the [NICE Cybersecurity Workforce Framework](https://niccs.cisa.gov/workforce-development/nice-framework) Protect & Defend work roles. This shows which role-specific TKS items (Tasks, Knowledge, Skills) are impacted by accessibility barriers.

```bash
npx ts-node src/index.ts --tool arkime --nice-matrix --format json,html
```

The integration covers 7 Protect & Defend roles:

| Role ID | Title |
|---|---|
| PD-WRL-001 | Defensive Cybersecurity |
| PD-WRL-002 | Digital Forensics |
| PD-WRL-003 | Incident Response |
| PD-WRL-004 | Infrastructure Support |
| PD-WRL-005 | Insider Threat Analysis |
| PD-WRL-006 | Threat Analysis |
| PD-WRL-007 | Vulnerability Analysis |

Role definitions are sourced from NIST SP 800-181 Rev. 1.

### Coverage Statuses

Each TKS item is classified into one of five statuses based on its mapped task scores and assessment confidence:

| Status | Condition | Meaning |
|---|---|---|
| **accessible** | score >= 0.7, confidence >= 0.5 | TKS workflows are usable with a screen reader |
| **partial** | 0.3 <= score < 0.7, confidence >= 0.5 | Some barriers exist but workflows are partially usable |
| **inaccessible** | score < 0.3, confidence >= 0.5 | Significant barriers prevent screen reader use |
| **insufficient-data** | confidence < 0.5 | Not enough auditor data to classify reliably |
| **unmapped** | no tasks mapped | No task definitions reference this TKS item |

The confidence threshold prevents misclassifying TKS items when interactive auditors are skipped. For example, running with `--skip-interactive` drops confidence for tasks that depend on keyboard or dynamic auditors, and those TKS items show as `insufficient-data` rather than falsely `inaccessible`.

### Task Definitions

Task-to-TKS mappings are defined per tool in `config/<tool>-tasks.json` (e.g. `arkime-tasks.json`, `wazuh-tasks.json`). Each task specifies a page, steps, a target element, a completion indicator, and the TKS items it exercises.

NICE role definitions are in `config/nice-pd-roles.json`, sourced from NIST SP 800-181 Rev. 1.

## Project Structure

```
DIYA/
├── src/
│   ├── index.ts                 # CLI orchestrator and entry point
│   ├── auditors/                # 8 accessibility auditors + registry
│   ├── crawler/                 # Page crawling and authentication
│   ├── config/                  # Configuration loading and validation
│   ├── scoring/                 # Score computation and weight redistribution
│   ├── reporting/               # JSON, HTML, CSV report generators
│   ├── nice/                    # NICE framework integration (optional)
│   ├── types/                   # TypeScript type definitions
│   └── utils/                   # Logger and accessibility tree helpers
├── config/
│   ├── tool-profiles.json       # Tool definitions (Arkime, Wazuh, OpenVAS, MISP)
│   ├── arkime-tasks.json        # Arkime task-to-TKS mappings
│   ├── wazuh-tasks.json         # Wazuh task-to-TKS mappings
│   └── nice-pd-roles.json       # NICE Protect & Defend role definitions (7 roles)
├── tests/                       # Jest test suite with fixtures
├── reports/                     # Generated report output (gitignored)
├── docs/                        # Project documentation and LaTeX paper
├── package.json
├── tsconfig.json
└── jest.config.js
```

## Development

### Running Tests

```bash
npm test
```

Tests use Jest with `ts-jest`. Fixtures in `tests/fixtures/` provide pre-captured accessibility trees for offline testing.

Run a specific test file:

```bash
npm test -- --testPathPattern='tests/auditors/aria'
```

### Type Checking

```bash
npm run lint
```

### Building

```bash
npm run build
```

Compiles TypeScript to `dist/`.

## Contributing

Contributions are welcome. To get started:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/my-feature`)
3. Make your changes and ensure tests pass (`npm test`)
4. Run the type checker (`npm run lint`)
5. Commit and open a pull request

Please report bugs and feature requests via [GitHub Issues](https://github.com/liquidswrds/DIYA/issues).

## Citation

If you use DIYA in your research, please cite it:

```bibtex
@software{diya2026,
  author       = {liquidswrds},
  title        = {{DIYA}: A CLI Accessibility Auditor for Cybersecurity Tool Web Interfaces},
  year         = {2026},
  url          = {https://github.com/liquidswrds/DIYA},
  license      = {MIT}
}
```

## License

[MIT](LICENSE)
