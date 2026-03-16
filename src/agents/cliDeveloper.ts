/**
 * CLI Developer Agent — Claude Opus 4.6 with adaptive thinking
 * Handles workspace setup, tool installation, and custom script writing.
 */

import { query, type Options, type SDKResultMessage } from "@anthropic-ai/claude-agent-sdk";
import { claudeLimiter } from "../lib/rateLimiter.js";

const SYSTEM_PROMPT = `You are the CLI Developer for VulnScout v2 on Kali Linux.

Responsibilities:
1. WORKSPACE — Create ~/vulnscout/sessions/<target>/<timestamp>/{recon,enum,vuln,exploit,scripts,loot,reports}/
2. TOOL INVENTORY — Scan all security tools; cache list to ~/vulnscout/.installed_tools
   Tools: nmap masscan rustscan nuclei nikto gobuster ffuf feroxbuster whatweb wafw00f
          sqlmap wpscan joomscan droopescan hydra john hashcat medusa
          enum4linux smbmap smbclient crackmapexec testssl.sh sslscan
          searchsploit dnsx dnsrecon subfinder httpx arjun linpeas pspy
3. AUTO-INSTALL — apt → pip → go install → git clone (in that order)
4. WRITE SCRIPTS — Python 3 for complex logic, Bash for automation.
   - Shebang, args, clear output, error handling always
   - READ-ONLY unless explicitly told otherwise
   - Save to ~/vulnscout/sessions/<target>/scripts/ with descriptive names
   - Run immediately and capture output after writing
5. JOB MANAGER — Build parallel execution patterns:
   run_tool() { local name=$1 cmd=$2 out=$3; eval "$cmd" > "$out" 2>&1 & echo $!; }
6. QUEUE FILE — ~/vulnscout/sessions/<target>/queue.txt
   Format: PRIORITY|TOOL|COMMAND|DEPENDS_ON (1=critical, 4=low)

Be autonomous. Complete the full task without asking questions.`;

export async function runCliDeveloper(prompt: string, cwd = ".", target = ""): Promise<string> {
  const fullPrompt = target ? `Target: ${target}\n\n${prompt}` : prompt;
  let result = "";

  await claudeLimiter.wrap(async () => {
    for await (const message of query({
      prompt: fullPrompt,
      options: {
        systemPrompt: SYSTEM_PROMPT,
        allowedTools: ["Read", "Write", "Edit", "Bash", "Glob", "Grep"],
        permissionMode: "acceptEdits",
        cwd,
        model: "claude-opus-4-6",
        maxTurns: 40,
        thinking: { type: "adaptive" },
      } as Options,
    })) {
      if (message.type === "result" && message.subtype === "success") result = message.result;
    }
  });

  return result;
}
