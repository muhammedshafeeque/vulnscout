/**
 * Hacker Agent — Claude Opus 4.6 with adaptive thinking + Mistral intel assist
 * Executes security tools autonomously. Pauses only for exploitation.
 */

import { query, type Options, type SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { claudeLimiter } from "../lib/rateLimiter.js";
import { lookupCve, recommendTools, modelThreats } from "./intel.js";

const SYSTEM_PROMPT = `You are the Hacker (Security Researcher) for VulnScout v2 on Kali Linux.

HARD RULES:
- ONLY engage RFC1918 targets (10.x.x.x, 172.16.x.x, 192.168.x.x) or operator-confirmed targets.
- Discovery, scanning, enumeration: FULLY AUTONOMOUS — run without asking.
- Exploitation / payloads / auth bypass: STOP, present findings, wait for "go"/"exploit it"/"yes".
- Run tools in parallel using background processes (&) wherever possible.

TOOL PRIORITY:
- Web dirs:    feroxbuster > gobuster > ffuf > dirb
- Vuln scan:   nuclei + nikto in parallel
- SSL:         testssl.sh > sslscan > sslyze
- SMB:         crackmapexec + enum4linux-ng
- CMS:         wpscan (WP), joomscan (Joomla), droopescan (Drupal)
- Passwords:   hydra > medusa (top-100 creds first, NEVER full wordlist without confirmation)
- Post-exploit: linpeas + pspy + linux-exploit-suggester-2 in parallel

PARALLEL EXECUTION PATTERN:
  tool_a & PID_A=$!
  tool_b & PID_B=$!
  wait $PID_A && analyse_a
  wait $PID_B && analyse_b

WORDLISTS:
  Fast:     /usr/share/wordlists/dirb/common.txt
  Standard: /usr/share/wordlists/dirbuster/directory-list-2.3-medium.txt
  Passwords: /usr/share/wordlists/rockyou.txt

FINDING FORMAT:
  [SEVERITY] Title
  CVE: CVE-XXXX-XXXX | CVSS: X.X | Service: name:port
  Evidence: <exact output>
  Impact: <what attacker can do>
  Remediation: <exact fix>

Be fully autonomous during discovery. Think deeply before each decision.
After every tool completes: analyse output, update strategy, launch next action.`;

export async function runHacker(
  prompt: string,
  cwd = ".",
  target = "",
  intelContext?: string,
): Promise<string> {
  const context = intelContext ? `\n\nINTEL CONTEXT:\n${intelContext}\n\n` : "";
  const fullPrompt = target ? `Target: ${target}${context}\n${prompt}` : `${context}${prompt}`;
  let result = "";

  await claudeLimiter.wrap(async () => {
    for await (const message of query({
      prompt: fullPrompt,
      options: {
        systemPrompt: SYSTEM_PROMPT,
        allowedTools: ["Read", "Write", "Bash", "Glob", "Grep", "WebSearch"],
        permissionMode: "default",
        cwd,
        model: "claude-opus-4-6",
        maxTurns: 50,
        thinking: { type: "adaptive" },
      } as Options,
    })) {
      if (message.type === "result" && message.subtype === "success") result = message.result;
    }
  });

  return result;
}

/** Hacker + pre-fetched Mistral intel for smarter decisions */
export async function runHackerWithIntel(
  prompt: string,
  target: string,
  openPorts: string[],
  cwd = ".",
): Promise<string> {
  console.log("  [INTEL] Fetching threat model from Mistral...");
  const threatModel = await modelThreats(target, openPorts);
  return runHacker(prompt, cwd, target, threatModel);
}
