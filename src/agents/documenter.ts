/**
 * Documenter Agent — powered by Gemini 2.0 Flash with Mistral fallback
 * Handles large-context scan output analysis and security report generation.
 * Fallback: Gemini → Mistral
 */

import { askGemini } from "../lib/geminiClient.js";
import { askMistral } from "../lib/mistralClient.js";
import { runWithFallback } from "../lib/fallbackRouter.js";

const REPORT_SYSTEM = `You are a senior security consultant writing professional penetration testing reports.

Report standards:
- Every finding has: title, severity (CRITICAL/HIGH/MEDIUM/LOW/INFO), CVE if applicable, CVSS score,
  affected component, detailed description, evidence (exact tool output), steps to reproduce,
  business impact, and exact remediation with commands/config snippets
- Executive summary: 3-5 sentences, overall risk rating, top 3 urgent issues
- Remediation roadmap: prioritised by risk (fix this week / this month / best practice)
- Professional language — no vague statements, everything reproducible
- Use markdown with clear headers, tables, and code blocks

Output format: Valid GitHub-Flavored Markdown.`;

async function docQuery(
  prompt: string,
  opts: { maxTokens?: number; temperature?: number } = {},
): Promise<string> {
  return runWithFallback(
    [
      {
        name: "gemini",
        run: () => askGemini(prompt, {
          systemInstruction: REPORT_SYSTEM,
          maxOutputTokens: opts.maxTokens ?? 8192,
          temperature: opts.temperature ?? 0.15,
        }),
      },
      {
        name: "mistral",
        run: () => askMistral(prompt, {
          systemPrompt: REPORT_SYSTEM,
          maxTokens: Math.min(opts.maxTokens ?? 8192, 8192),
          temperature: opts.temperature ?? 0.15,
        }),
      },
    ],
    "documenter",
  );
}

/** Generate a full security assessment report from session data */
export async function generateReport(sessionData: string, target: string): Promise<string> {
  return docQuery(
    `Generate a complete professional security assessment report for target: ${target}

Session data (scan outputs, findings, tool results):
${sessionData}

Structure:
# VulnScout Security Assessment Report
## Target: ${target} | Date: ${new Date().toISOString().split("T")[0]}

## Executive Summary
## Attack Surface
## Findings (sorted by severity)
## Proof of Access (if any)
## Remediation Roadmap
## Technical Appendix`,
    { maxTokens: 16384, temperature: 0.15 },
  );
}

/** Analyse large scan output and extract structured findings */
export async function analyseScanOutput(toolName: string, rawOutput: string): Promise<string> {
  return docQuery(
    `Analyse this ${toolName} scan output and extract ALL security-relevant findings:

${rawOutput}

For each finding provide:
- Severity: CRITICAL/HIGH/MEDIUM/LOW/INFO
- Finding title
- Affected service/component
- CVE if identifiable
- Evidence (exact lines from output)
- Recommended next action

Format as structured markdown. Sort by severity descending.`,
    { temperature: 0.1 },
  );
}

/** Correlate findings from multiple tools and identify patterns */
export async function correlateFindings(allFindings: string): Promise<string> {
  return docQuery(
    `Correlate and de-duplicate these security findings from multiple tools.
Identify:
1. Confirmed vulnerabilities (found by multiple tools)
2. Attack chains (findings that can be combined)
3. False positives to investigate
4. Missing coverage (attack surfaces not tested)

Findings:
${allFindings}

Output: Prioritised, de-duplicated finding list with correlation notes.`,
    { temperature: 0.1 },
  );
}

/** Compare two session reports and produce an improvement delta */
export async function compareSessions(session1: string, session2: string): Promise<string> {
  return docQuery(
    `Compare these two security assessment sessions:

SESSION 1 (older):
${session1}

SESSION 2 (newer):
${session2}

Produce:
- Fixed since last scan (with evidence)
- New findings introduced
- Still present (unresolved)
- Risk trend: ↑ worse / ↓ better / → stable
- Overall security posture change`,
    { temperature: 0.1 },
  );
}

/** Incremental: format a single confirmed finding as a report section */
export async function formatFinding(finding: {
  title: string;
  severity: string;
  service: string;
  evidence: string;
  cve?: string;
  impact: string;
  remediation: string;
}): Promise<string> {
  return docQuery(
    `Format this security finding as a professional report section in GitHub-Flavored Markdown:

${JSON.stringify(finding, null, 2)}

Use this exact structure:
### [${finding.severity}] ${finding.title}
**CVE:** ... | **CVSS:** ... | **Service:** ...
**Description:** ...
**Evidence:**
\`\`\`
[evidence here]
\`\`\`
**Steps to Reproduce:**
**Impact:**
**Remediation:**`,
    { maxTokens: 1024, temperature: 0.1 },
  );
}
