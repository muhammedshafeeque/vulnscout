/**
 * Intel Agent — powered by Mistral Large
 * Fast CVE enrichment, threat intelligence, tool selection, OSINT queries.
 * Called by orchestrator and hacker agents for quick intelligence lookups.
 */

import { askMistral, askMistralParallel } from "../lib/mistralClient.js";

const INTEL_SYSTEM = `You are a cybersecurity intelligence analyst specializing in:
- CVE enrichment (CVSS scores, exploit availability, patch status, affected versions)
- Attack tool selection (best tool for a given task, wordlists, scan parameters)
- Threat modeling (attack path likelihood, impact assessment)
- OSINT analysis (technology fingerprinting, version-to-CVE mapping)
- Security advisory lookup (NVD, ExploitDB, GitHub Security, Vendor advisories)

Always respond with structured, actionable intelligence. Use JSON where requested.
Be concise and precise — this is used in automated pipelines.`;

export interface CveInfo {
  cve: string;
  cvss: number;
  severity: string;
  description: string;
  exploitAvailable: boolean;
  affectedVersions: string;
  remediation: string;
  references: string[];
}

export interface ToolRecommendation {
  tool: string;
  command: string;
  reason: string;
  priority: number;
  fallback?: string;
}

/** Look up CVE details */
export async function lookupCve(cveId: string): Promise<string> {
  return askMistral(
    `Provide detailed intelligence on ${cveId}. Include:
- Full description and vulnerability class
- CVSS v3 score and severity
- Affected software versions
- Whether a public exploit exists (ExploitDB, Metasploit, PoC)
- Exact remediation steps
- Key references

Format as structured markdown.`,
    { systemPrompt: INTEL_SYSTEM, temperature: 0.05 },
  );
}

/** Get tool recommendations for a specific task */
export async function recommendTools(task: string, availableTools: string[]): Promise<string> {
  return askMistral(
    `Task: ${task}
Available tools: ${availableTools.join(", ")}

Recommend the best tool(s) for this task with exact command syntax, parameters, and output file flags.
Include parallel execution suggestions where applicable.
Format as a prioritised list with exact commands.`,
    { systemPrompt: INTEL_SYSTEM, temperature: 0.1 },
  );
}

/** Enrich a list of discovered services with threat intel */
export async function enrichServices(services: string[]): Promise<string[]> {
  const queries = services.map((svc) => ({
    prompt: `Security intelligence for: ${svc}
- Known CVEs for this version
- Common misconfigurations
- Default credentials if applicable
- Most likely attack vectors
- Priority: is this a high-value target?
Be concise. 3-5 bullet points maximum.`,
    opts: { systemPrompt: INTEL_SYSTEM, temperature: 0.05 },
  }));

  return askMistralParallel(queries);
}

/** Threat model attack paths for discovered open ports */
export async function modelThreats(target: string, openPorts: string[]): Promise<string> {
  return askMistral(
    `Target: ${target}
Open ports/services: ${openPorts.join(", ")}

Build a threat model:
1. Rank attack paths by likelihood and impact (CRITICAL/HIGH/MEDIUM/LOW)
2. For each path: entry point, technique, tools needed, success probability
3. Identify quick wins (easiest/most impactful paths)
4. Recommend parallel workstream assignments

Format as a structured attack path matrix.`,
    { systemPrompt: INTEL_SYSTEM, temperature: 0.1, maxTokens: 2048 },
  );
}

/** Quick parallel intel on multiple CVEs at once */
export async function bulkCveLookup(cveIds: string[]): Promise<Record<string, string>> {
  const results = await askMistralParallel(
    cveIds.map((cve) => ({
      prompt: `One-line summary for ${cve}: severity, CVSS score, exploit status, brief impact.`,
      opts: { systemPrompt: INTEL_SYSTEM, temperature: 0.05, maxTokens: 150 },
    })),
  );

  return Object.fromEntries(cveIds.map((cve, i) => [cve, results[i]!]));
}

/** Ask Mistral anything security-related */
export async function securityQuery(query: string): Promise<string> {
  return askMistral(query, { systemPrompt: INTEL_SYSTEM, temperature: 0.1 });
}
