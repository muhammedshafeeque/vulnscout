/**
 * Claude Direct API Client — fallback when Agent SDK is unavailable
 * Uses @anthropic-ai/sdk with a manual agentic loop + built-in tool implementations.
 * No Claude Code CLI login required — only ANTHROPIC_API_KEY.
 */

import Anthropic from "@anthropic-ai/sdk";
import { execSync, spawnSync } from "child_process";
import { readFileSync, writeFileSync, existsSync } from "fs";
import { claudeLimiter } from "./rateLimiter.js";
import { withRetry } from "./retry.js";

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY ?? "" });

// ── Tool implementations ─────────────────────────────────────────────────────

function runBash(cmd: string): string {
  try {
    return execSync(cmd, {
      encoding: "utf-8",
      maxBuffer: 10 * 1024 * 1024,
      timeout: 120_000,
      stdio: ["pipe", "pipe", "pipe"],
    });
  } catch (e: any) {
    return `EXIT ${e.status ?? 1}:\nSTDOUT: ${e.stdout ?? ""}\nSTDERR: ${e.stderr ?? ""}`;
  }
}

function runRead(filePath: string, offset?: number, limit?: number): string {
  if (!existsSync(filePath)) return `Error: file not found: ${filePath}`;
  try {
    const lines = readFileSync(filePath, "utf-8").split("\n");
    const start = (offset ?? 1) - 1;
    const end = limit ? start + limit : lines.length;
    return lines
      .slice(start, end)
      .map((l, i) => `${start + i + 1}\t${l}`)
      .join("\n");
  } catch (e: any) {
    return `Error reading file: ${e.message}`;
  }
}

function runWrite(filePath: string, content: string): string {
  try {
    writeFileSync(filePath, content, "utf-8");
    return `Written ${content.length} bytes to ${filePath}`;
  } catch (e: any) {
    return `Error writing file: ${e.message}`;
  }
}

function runGlob(pattern: string, path?: string): string {
  const dir = path ?? ".";
  const result = spawnSync("find", [dir, "-name", pattern.replace("**", "*")], {
    encoding: "utf-8",
    timeout: 30_000,
  });
  return result.stdout?.trim() || "(no matches)";
}

function runGrep(pattern: string, path?: string, glob?: string): string {
  const target = path ?? ".";
  const args = ["-r", "--include", glob ?? "*", "-n", pattern, target];
  const result = spawnSync("grep", args, { encoding: "utf-8", timeout: 30_000 });
  return result.stdout?.trim() || "(no matches)";
}

// ── Tool definitions (JSON schema) ───────────────────────────────────────────

const TOOLS: Anthropic.Tool[] = [
  {
    name: "Bash",
    description: "Execute a shell command and return stdout/stderr",
    input_schema: {
      type: "object" as const,
      properties: {
        command: { type: "string", description: "Shell command to execute" },
      },
      required: ["command"],
    },
  },
  {
    name: "Read",
    description: "Read a file from disk",
    input_schema: {
      type: "object" as const,
      properties: {
        file_path: { type: "string" },
        offset: { type: "number", description: "Line number to start at (1-indexed)" },
        limit: { type: "number", description: "Max lines to read" },
      },
      required: ["file_path"],
    },
  },
  {
    name: "Write",
    description: "Write content to a file",
    input_schema: {
      type: "object" as const,
      properties: {
        file_path: { type: "string" },
        content: { type: "string" },
      },
      required: ["file_path", "content"],
    },
  },
  {
    name: "Glob",
    description: "Find files by glob pattern",
    input_schema: {
      type: "object" as const,
      properties: {
        pattern: { type: "string" },
        path: { type: "string" },
      },
      required: ["pattern"],
    },
  },
  {
    name: "Grep",
    description: "Search file contents by regex pattern",
    input_schema: {
      type: "object" as const,
      properties: {
        pattern: { type: "string" },
        path: { type: "string" },
        glob: { type: "string", description: "File filter glob e.g. *.ts" },
      },
      required: ["pattern"],
    },
  },
];

// ── Tool dispatcher ───────────────────────────────────────────────────────────

function executeTool(name: string, input: Record<string, unknown>): string {
  switch (name) {
    case "Bash":
      return runBash(input.command as string);
    case "Read":
      return runRead(input.file_path as string, input.offset as number | undefined, input.limit as number | undefined);
    case "Write":
      return runWrite(input.file_path as string, input.content as string);
    case "Glob":
      return runGlob(input.pattern as string, input.path as string | undefined);
    case "Grep":
      return runGrep(input.pattern as string, input.path as string | undefined, input.glob as string | undefined);
    default:
      return `Unknown tool: ${name}`;
  }
}

// ── Main agentic loop ─────────────────────────────────────────────────────────

export async function runClaudeDirectAgent(
  prompt: string,
  systemPrompt: string,
  cwd = ".",
  maxTurns = 50,
): Promise<string> {
  // Change to working directory
  if (cwd !== ".") {
    try { process.chdir(cwd); } catch { /* ignore */ }
  }

  const messages: Anthropic.MessageParam[] = [
    { role: "user", content: prompt },
  ];

  let result = "";
  let turns = 0;

  while (turns < maxTurns) {
    turns++;

    const response = await claudeLimiter.wrap(() =>
      withRetry(() =>
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (client.messages.create as any)({
          model: "claude-opus-4-6",
          max_tokens: 8192,
          thinking: { type: "adaptive" },
          system: systemPrompt,
          tools: TOOLS,
          messages,
        }) as Promise<Anthropic.Message>
      )
    );

    // Collect text from this response
    for (const block of response.content) {
      if (block.type === "text") result = block.text;
    }

    if (response.stop_reason === "end_turn") break;

    if (response.stop_reason !== "tool_use") break;

    // Execute all tool calls
    messages.push({ role: "assistant", content: response.content });

    const toolResults: Anthropic.ToolResultBlockParam[] = [];
    for (const block of response.content) {
      if (block.type === "tool_use") {
        const output = executeTool(block.name, block.input as Record<string, unknown>);
        toolResults.push({
          type: "tool_result",
          tool_use_id: block.id,
          content: output,
        });
      }
    }

    messages.push({ role: "user", content: toolResults });
  }

  return result;
}
