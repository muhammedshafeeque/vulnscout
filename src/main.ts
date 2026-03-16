#!/usr/bin/env tsx
import { Command } from "commander";
import { runOrchestrator, runHacker, runCliDeveloper, generateReport, lookupCve, securityQuery } from "./agents/index.js";

const BANNER = `
════════════════════════════════════════════════════════════════
  VULNSCOUT v2 — Adaptive Multi-Agent Security Research
  Claude Opus 4.6 (adaptive thinking) + Mistral Large + Gemini
  Agents: Orchestrator | Hacker | CLI-Developer | Documenter
════════════════════════════════════════════════════════════════`;

type AgentName = "orchestrator" | "hacker" | "cli-dev" | "documenter" | "intel";

function printBackends(): void {
  const checks = [
    { name: "Claude (Agent SDK / Direct)", key: process.env.ANTHROPIC_API_KEY },
    { name: "Mistral Large", key: process.env.MISTRAL_API_KEY },
    { name: "Gemini 2.0 Flash", key: process.env.GEMINI_API_KEY },
  ];
  const lines = checks.map((c) => `  ${c.key ? "✓" : "✗"} ${c.name}`);
  console.log(lines.join("\n"));
}

async function dispatch(agent: AgentName, prompt: string, cwd: string): Promise<void> {
  console.log(BANNER);
  printBackends();
  console.log(`  Agent  : ${agent.toUpperCase()}`);
  console.log(`  Input  : ${prompt}`);
  console.log(`  CWD    : ${cwd}`);
  console.log("════════════════════════════════════════════════════════════════\n");

  let result: string;

  switch (agent) {
    case "hacker":
      result = await runHacker(prompt, cwd);
      break;
    case "cli-dev":
      result = await runCliDeveloper(prompt, cwd);
      break;
    case "intel":
      result = await securityQuery(prompt);
      break;
    case "documenter":
      result = await generateReport(prompt, "unknown");
      break;
    default:
      result = await runOrchestrator(prompt, cwd);
  }

  console.log("\n════════════════════════════════════════════════════════════════");
  if (result) console.log(result);
}

const program = new Command();

program
  .name("vulnscout")
  .description("VulnScout v2 — Adaptive Multi-Agent Security Research")
  .version("2.0.0");

// ── Main orchestrator commands ─────────────────────────────────────────────
program
  .command("scan <target> [mode]")
  .description("Start autonomous adaptive scan (mode: quick | deep, default: full)")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (target: string, mode: string | undefined, opts: { cwd: string }) => {
    await dispatch("orchestrator", `scan ${target}${mode ? " " + mode : ""}`, opts.cwd);
  });

program.command("strategy").description("Print current ATTACK STRATEGY")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (opts: { cwd: string }) => dispatch("orchestrator", "strategy", opts.cwd));

program.command("findings").description("List all confirmed findings")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (opts: { cwd: string }) => dispatch("orchestrator", "findings", opts.cwd));

program.command("queue").description("Show pending actions queue")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (opts: { cwd: string }) => dispatch("orchestrator", "queue", opts.cwd));

program.command("status").description("Show active workstreams")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (opts: { cwd: string }) => dispatch("orchestrator", "status", opts.cwd));

program.command("exploit <finding>").description("Request exploitation of a finding/CVE")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (finding: string, opts: { cwd: string }) => dispatch("orchestrator", `exploit ${finding}`, opts.cwd));

program.command("skip <finding>").description("Skip a finding")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (finding: string, opts: { cwd: string }) => dispatch("orchestrator", `skip ${finding}`, opts.cwd));

program.command("fix <finding>").description("Show remediation steps")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (finding: string, opts: { cwd: string }) => dispatch("orchestrator", `fix ${finding}`, opts.cwd));

program.command("retest <finding>").description("Re-verify a finding")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (finding: string, opts: { cwd: string }) => dispatch("orchestrator", `retest ${finding}`, opts.cwd));

program.command("report").description("Generate security assessment report")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (opts: { cwd: string }) => dispatch("orchestrator", "report", opts.cwd));

program.command("continue").description("Resume last session")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (opts: { cwd: string }) => dispatch("orchestrator", "continue", opts.cwd));

program.command("history").description("Show previous sessions")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (opts: { cwd: string }) => dispatch("orchestrator", "history", opts.cwd));

program.command("compare").description("Delta between last two sessions")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (opts: { cwd: string }) => dispatch("orchestrator", "compare", opts.cwd));

// ── Direct agent access ────────────────────────────────────────────────────
program.command("hacker <prompt...>").description("Run hacker agent directly")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (p: string[], opts: { cwd: string }) => dispatch("hacker", p.join(" "), opts.cwd));

program.command("cli-dev <prompt...>").description("Run CLI developer agent directly")
  .option("--cwd <dir>", "working directory", process.cwd())
  .action(async (p: string[], opts: { cwd: string }) => dispatch("cli-dev", p.join(" "), opts.cwd));

// ── Intel shortcuts (Mistral) ──────────────────────────────────────────────
program.command("cve <cveId>").description("Look up CVE details via Mistral")
  .action(async (cveId: string) => {
    console.log(BANNER);
    const { lookupCve } = await import("./agents/intel.js");
    console.log(await lookupCve(cveId));
  });

program.command("intel <query...>").description("Quick security intel query via Mistral")
  .action(async (q: string[]) => {
    console.log(BANNER);
    console.log(await securityQuery(q.join(" ")));
  });

program.parse(process.argv);
