/**
 * Intel Agent — powered by Mistral Large with Gemini fallback
 * Fast CVE enrichment, threat intelligence, tool selection, OSINT queries.
 * Fallback: Mistral → Gemini
 */

import { askMistral, askMistralParallel } from "../lib/mistralClient.js";
import { askGemini } from "../lib/geminiClient.js";
import { runWithFallback } from "../lib/fallbackRouter.js";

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

async function intelQuery(prompt: string, opts: { temperature?: number; maxTokens?: number } = {}): Promise<string> {
  return runWithFallback(
    [
      {
        name: "mistral",
        run: () => askMistral(prompt, { systemPrompt: INTEL_SYSTEM, ...opts }),
      },
      {
        name: "gemini",
        run: () => askGemini(prompt, {
          systemInstruction: INTEL_SYSTEM,
          maxOutputTokens: opts.maxTokens ?? 4096,
        }),
      },
    ],
    "intel",
  );
}

/** Look up CVE details */
export async function lookupCve(cveId: string): Promise<string> {
  return intelQuery(
    `Provide detailed intelligence on ${cveId}. Include:
- Full description and vulnerability class
- CVSS v3 score and severity
- Affected software versions
- Whether a public exploit exists (ExploitDB, Metasploit, PoC)
- Exact remediation steps
- Key references

Format as structured markdown.`,
    { temperature: 0.05 },
  );
}

/** Get tool recommendations for a specific task */
export async function recommendTools(task: string, availableTools: string[]): Promise<string> {
  return intelQuery(
    `Task: ${task}
Available tools: ${availableTools.join(", ")}

Recommend the best tool(s) for this task with exact command syntax, parameters, and output file flags.
Include parallel execution suggestions where applicable.
Format as a prioritised list with exact commands.`,
    { temperature: 0.1 },
  );
}

/** Enrich a list of discovered services with threat intel */
export async function enrichServices(services: string[]): Promise<string[]> {
  // Try parallel Mistral first, fall back to sequential Gemini
  try {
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
    return await askMistralParallel(queries);
  } catch {
    // Gemini fallback: sequential to avoid rate limits
    const results: string[] = [];
    for (const svc of services) {
      const r = await askGemini(
        `Security intelligence for: ${svc}\n- Known CVEs, misconfigurations, default creds, attack vectors, priority.`,
        { systemInstruction: INTEL_SYSTEM, maxOutputTokens: 512 },
      );
      results.push(r);
    }
    return results;
  }
}

/** Threat model attack paths for discovered open ports */
export async function modelThreats(target: string, openPorts: string[]): Promise<string> {
  return intelQuery(
    `Target: ${target}
Open ports/services: ${openPorts.join(", ")}

Build a threat model:
1. Rank attack paths by likelihood and impact (CRITICAL/HIGH/MEDIUM/LOW)
2. For each path: entry point, technique, tools needed, success probability
3. Identify quick wins (easiest/most impactful paths)
4. Recommend parallel workstream assignments

Format as a structured attack path matrix.`,
    { temperature: 0.1, maxTokens: 2048 },
  );
}

/** Quick parallel intel on multiple CVEs at once */
export async function bulkCveLookup(cveIds: string[]): Promise<Record<string, string>> {
  try {
    const results = await askMistralParallel(
      cveIds.map((cve) => ({
        prompt: `One-line summary for ${cve}: severity, CVSS score, exploit status, brief impact.`,
        opts: { systemPrompt: INTEL_SYSTEM, temperature: 0.05, maxTokens: 150 },
      })),
    );
    return Object.fromEntries(cveIds.map((cve, i) => [cve, results[i]!]));
  } catch {
    // Gemini fallback
    const out: Record<string, string> = {};
    for (const cve of cveIds) {
      out[cve] = await askGemini(
        `One-line summary for ${cve}: severity, CVSS score, exploit status, brief impact.`,
        { systemInstruction: INTEL_SYSTEM, maxOutputTokens: 150 },
      );
    }
    return out;
  }
}

/** Ask Mistral/Gemini anything security-related */
export async function securityQuery(q: string): Promise<string> {
  return intelQuery(q, { temperature: 0.1 });
}
