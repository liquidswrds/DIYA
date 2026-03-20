# Screen Reader Validation Protocol

## Purpose

This protocol defines a structured screen reader walkthrough to validate that DIYA's automated accessibility findings correspond to actual assistive technology behavior. The validation assesses **structural detection accuracy** — whether DIYA correctly identifies the presence or absence of accessibility features — not the full user experience.

## Screen Reader

**VoiceOver** (macOS built-in) — activated via Cmd+F5.

> **Note:** VoiceOver behavior may differ from JAWS or NVDA (Windows). Cross-reader variability is acknowledged as a limitation.

## Page Selection

Eight pages selected to span high and low DIYA composite scores across all four tools:

| # | Tool | Page | Selection Rationale | DIYA Composite Range |
|---|------|------|---------------------|---------------------|
| 1 | Arkime | Sessions | Highest composite score among Arkime pages | High |
| 2 | Arkime | Connections | Lowest composite; focus traps present (KB=0.04) | Low |
| 3 | Wazuh | Overview | Representative dashboard page | High |
| 4 | Wazuh | Vulnerability Detection | Complex forms; multi-component interface | Low |
| 5 | OpenVAS | Dashboard | Standard dashboard layout | High |
| 6 | OpenVAS | Scan Configs | Complex configuration interface | Low |
| 7 | MISP | Events | Primary workflow page | High |
| 8 | MISP | Event View | Form-heavy; lowest MISP scores | Low |

## Evaluation Dimensions

For each page, evaluate **four dimensions** that can be directly compared to DIYA's automated findings:

### Dimension 1: Keyboard Operability
- Navigate the page using **Tab/Shift+Tab only** (no mouse)
- Count: total interactive elements visible on page
- Count: interactive elements reachable via Tab
- Record: any focus traps (Tab cycles within an element and cannot escape)
- Record: any keyboard-unreachable buttons, links, or controls
- **Compare to:** DIYA's keyboard reachability ratio (KB score) and focus trap count (FT)

### Dimension 2: Form Accessibility
- For each form field on the page, check if VoiceOver announces a label when the field receives focus
- Count: total form fields
- Count: form fields with programmatic labels (VoiceOver announces field purpose)
- Count: form fields without labels (VoiceOver says "edit text" or similar generic description)
- **Compare to:** DIYA's form label association ratio (Form score)

### Dimension 3: Screen Reader Readiness
- Navigate using VoiceOver's rotor (VO+U) to check:
  - **Headings:** List all headings detected by VoiceOver rotor → compare to DIYA's heading count (H)
  - **Landmarks:** List all landmarks detected → compare to DIYA's landmark coverage
  - **Unlabeled elements:** Navigate all interactive elements; note any that VoiceOver cannot identify
- **Compare to:** DIYA's screen reader readiness score (SR)

### Dimension 4: Dynamic Content
- Trigger a dynamic content update (e.g., run a search, refresh data, apply a filter)
- With VoiceOver active, listen for:
  - Live region announcements (automatic speech when content changes)
  - Status messages
  - Alert announcements
- Record: whether VoiceOver announces the content change without manual re-navigation
- **Compare to:** DIYA's dynamic content score (Dyn) and live region coverage

## Recording Format

For each page, complete the following template:

```
## Page: [Tool] - [Page Name]
Date: YYYY-MM-DD
Screen Reader: VoiceOver [version] on macOS [version]
Browser: [browser and version]

### Keyboard Operability
- Total interactive elements observed: ___
- Elements reachable via Tab: ___
- Reachability ratio: ___/___  = ____%
- Focus traps found: [yes/no, describe if yes]
- DIYA KB score: ___
- DIYA FT count: ___
- Agreement: [agree/disagree, explain discrepancy]

### Form Accessibility
- Total form fields: ___
- Fields with programmatic labels: ___
- Label association ratio: ___/___  = ____%
- DIYA Form score: ___
- Agreement: [agree/disagree, explain discrepancy]

### Screen Reader Readiness
- Headings found by VoiceOver rotor: ___ (list levels: H1, H2, etc.)
- DIYA heading count: ___
- Landmarks found by VoiceOver rotor: ___ (list: main, nav, banner, etc.)
- DIYA landmark coverage: ___
- Unlabeled interactive elements found: ___
- DIYA SR score: ___
- Agreement: [agree/disagree, explain discrepancy]

### Dynamic Content
- Dynamic content trigger tested: [describe action]
- VoiceOver announced change: [yes/no]
- Live region detected: [yes/no]
- DIYA Dyn score: ___
- DIYA live region coverage: ___
- Agreement: [agree/disagree, explain discrepancy]

### Overall Notes
[Any additional observations, unexpected behaviors, or usability insights]
```

## Agreement Scoring

For each page × dimension cell (32 total), classify agreement as:

| Category | Definition |
|----------|-----------|
| **Full agreement** | Manual finding confirms DIYA's assessment (both identify the same issue or both confirm accessibility) |
| **Partial agreement** | Direction agrees (both flag problems or both pass), but severity or count differs substantially (>25% discrepancy in ratio) |
| **Disagreement** | DIYA and manual walkthrough reach opposite conclusions (one flags issue, other does not) |

## Procedure

1. **Setup:** Deploy each tool via Docker using the same versions audited by DIYA (Arkime v5.8.2, Wazuh v4.14.3, OpenVAS immauss/openvas:25.11.25.02-full, MISP v2.5.32)
2. **Pre-test:** Navigate to the target page using a mouse. Familiarize yourself with the page layout.
3. **Evaluate:** Complete all four dimensions using the recording template above.
4. **Repeat:** Move to the next page. Complete all 8 pages.
5. **Compile:** Transfer results to `validation_data.csv` or `validation_notes.md`.

## Expected Output

After completing the walkthrough, provide:

1. **`validation_notes.md`** — Completed recording templates for all 8 pages
2. **Summary table** in this format:

| Tool | Page | KB Agree | Form Agree | SR Agree | Dyn Agree | Notes |
|------|------|----------|-----------|----------|----------|-------|
| Arkime | Sessions | | | | | |
| Arkime | Connections | | | | | |
| Wazuh | Overview | | | | | |
| Wazuh | Vuln Detection | | | | | |
| OpenVAS | Dashboard | | | | | |
| OpenVAS | Scan Configs | | | | | |
| MISP | Events | | | | | |
| MISP | Event View | | | | | |

## Important Notes

- **Do not adjust DIYA scores based on validation findings.** This study validates detection accuracy, not calibrates scores.
- **Report discrepancies honestly.** Disagreements between DIYA and manual findings strengthen the dissertation by demonstrating scholarly rigor and identifying calibration opportunities.
- **Time estimate:** ~20-30 minutes per page (2.5-4 hours total).
- **VoiceOver shortcuts reference:**
  - Activate: Cmd+F5
  - VoiceOver key (VO): Control+Option
  - Rotor: VO+U (navigate headings, landmarks, links, form controls)
  - Next element: VO+Right
  - Interact with element: VO+Shift+Down
  - Stop interacting: VO+Shift+Up
