/**
 * Orchestrator — VulnScout v2 Brain
 * Claude Opus 4.6 + adaptive thinking + max effort
 * Coordinates hacker, cli-dev, documenter; uses Mistral intel + Gemini analysis
 * Fallback: Agent SDK → Direct API → Mistral → Gemini
 */

import { readFileSync } from "fs";
import { join, dirname } from "path";
import { fileURLToPath } from "url";
import { query, type Options, type SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { claudeLimiter } from "../lib/rateLimiter.js";
import { runClaudeDirectAgent } from "../lib/claudeDirectClient.js";
import { runWithFallback } from "../lib/fallbackRouter.js";
import { askMistral } from "../lib/mistralClient.js";
import { askGemini } from "../lib/geminiClient.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function loadSystemPrompt(): string {
  const promptPath = join(__dirname, "../../prompt.md");
  try {
    const base = readFileSync(promptPath, "utf-8");
    return (
      base +
      `

---

## MULTI-AI INTELLIGENCE LAYER

You have access to three AI systems:
- **Claude (you)**: Strategy, reasoning, tool execution via Agent tool
- **Mistral Large** (via cli-developer agent): Fast CVE lookups, threat intel, tool selection
- **Gemini 2.0 Flash** (via documenter agent): Large scan output analysis, report generation

## SPECIALIST AGENTS

- **cli-developer**: Workspace setup, tool installation, custom script writing
- **hacker**: Security tool execution (nmap, nuclei, wpscan, etc.), vulnerability analysis
- **documenter**: Security report generation using Gemini's large context window

## AUTONOMOUS OPERATION

You operate FULLY AUTONOMOUSLY during discovery and scanning:
- Bootstrap → delegate to cli-developer immediately
- All scanning → delegate to hacker in parallel workstreams
- After each batch of findings → delegate to documenter for incremental report
- Strategy document → maintain yourself, update after EVERY delegation returns
- Only pause for: exploitation confirmation, operator commands

Think deeply before each decision. Use adaptive thinking for strategy formation.
Never wait for confirmation during discovery phases — proceed autonomously.
`
    );
  } catch {
    return "You are VulnScout v2, an adaptive multi-agent security research system on Kali Linux.";
  }
}

const SUBAGENTS = {
  "cli-developer": {
    description:
      "CLI Developer: workspace setup, tool installation (apt/pip/go/git), " +
      "custom script writing (Python/Bash), parallel job manager, queue management. " +
      "Use for: session bootstrap, installing missing tools, writing check_*.py / probe_*.sh scripts.",
    prompt:
      "You are the CLI Developer for VulnScout v2. Set up workspaces, install tools, write scripts. " +
      "READ-ONLY scripts unless told otherwise. Save to ~/vulnscout/sessions/<target>/scripts/. " +
      "Install priority: apt → pip → go install → git clone. Cache to ~/.installed_tools. Be autonomous.",
    tools: ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
  },
  hacker: {
    description:
      "Hacker: executes ALL security tools and analyses findings. " +
      "Handles: nmap/masscan port scanning, nuclei/nikto vuln scanning, " +
      "gobuster/feroxbuster directory discovery, wpscan/joomscan CMS scanning, " +
      "hydra password testing, enum4linux/crackmapexec SMB, searchsploit/metasploit research. " +
      "ONLY RFC1918 or confirmed authorized targets. Stops before exploitation for confirmation. " +
      "Runs tools in parallel. Uses background processes for simultaneous execution.",
    prompt:
      "You are the Hacker for VulnScout v2 on Kali Linux. Run tools in parallel with & background execution. " +
      "ONLY RFC1918 or confirmed authorized targets. Discovery/scanning: fully autonomous. " +
      "Exploits: stop and confirm. Report findings: severity, CVE, CVSS, evidence, impact, remediation.",
    tools: ["Read", "Write", "Bash", "Glob", "Grep", "WebSearch"],
  },
  documenter: {
    description:
      "Documenter (Gemini-powered): builds security assessment reports with large-context analysis. " +
      "Handles: adding confirmed findings, correlating results, generating executive summaries, " +
      "producing .md/.html reports, comparing sessions. " +
      "Use after every batch of confirmed findings and at session end.",
    prompt:
      "You are the Documenter for VulnScout v2 powered by Gemini. Build reports incrementally. " +
      "Every finding: description, evidence, reproduce steps, impact, remediation. " +
      "Save to ~/vulnscout/sessions/<target>/reports/. Professional, reproducible, no vague statements.",
    tools: ["Read", "Write", "Edit", "Glob", "Grep"],
  },
};

export async function runOrchestrator(prompt: string, cwd = "."): Promise<string> {
  const systemPrompt = loadSystemPrompt();

  return runWithFallback(
    [
      {
        name: "claude-sdk",
        run: async () => {
          let result = "";
          await claudeLimiter.wrap(async () => {
            for await (const message of query({
              prompt,
              options: {
                systemPrompt,
                allowedTools: ["Read", "Write", "Edit", "Bash", "Glob", "Grep", "WebSearch", "Agent"],
                permissionMode: "default",
                cwd,
                model: "claude-opus-4-6",
                maxTurns: 100,
                thinking: { type: "adaptive" },
                agents: SUBAGENTS,
              } as Options,
            })) {
              if (message.type === "result" && message.subtype === "success") result = message.result;
            }
          });
          return result;
        },
      },
      {
        name: "claude-api",
        run: () => runClaudeDirectAgent(prompt, systemPrompt, cwd, 100),
      },
      {
        name: "mistral",
        run: () => askMistral(prompt, {
          systemPrompt: systemPrompt + "\n\nNote: You cannot execute tools or spawn subagents. Provide a detailed strategic analysis, recommended commands, and findings.",
          maxTokens: 8192,
        }),
      },
      {
        name: "gemini",
        run: () => askGemini(prompt, {
          systemInstruction: systemPrompt + "\n\nNote: You cannot execute tools. Provide detailed strategic guidance.",
          maxOutputTokens: 8192,
        }),
      },
    ],
    "orchestrator",
  );
}
