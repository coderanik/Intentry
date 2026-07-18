import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

export interface ExecutionResult {
  outcome: "passed" | "failed" | "error";
  output: string;
}

const DEFAULT_TIMEOUT_MS = 60_000;
const OUTPUT_MAX_BUFFER = 16 * 1024 * 1024;

export function testTimeoutMs(env: NodeJS.ProcessEnv = process.env): number {
  const parsed = Number.parseInt(env.VERIFY_TEST_TIMEOUT_MS ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_TIMEOUT_MS;
}

function testCommand(
  worktreeDir: string,
  language: "typescript" | "python",
  fileName: string,
): { command: string; args: string[] } {
  if (language === "typescript") {
    return { command: "npx", args: ["vitest", "run", fileName] };
  }
  const venvPython = join(worktreeDir, ".venv", "bin", "python");
  return {
    command: existsSync(venvPython) ? venvPython : "python3",
    args: ["-m", "pytest", fileName, "-q"],
  };
}

/**
 * Writes the compiled test into the sandboxed worktree and runs it in a
 * subprocess with a hard timeout. Exit code 1 from vitest/pytest means the
 * property was falsified; any other failure is an infrastructure error.
 */
export async function executeCompiledTest(
  worktreeDir: string,
  compiled: {
    language: "typescript" | "python";
    fileName: string;
    code: string;
  },
  timeoutMs: number = testTimeoutMs(),
): Promise<ExecutionResult> {
  await writeFile(join(worktreeDir, compiled.fileName), compiled.code, "utf8");

  const { command, args } = testCommand(
    worktreeDir,
    compiled.language,
    compiled.fileName,
  );

  return new Promise((resolve) => {
    execFile(
      command,
      args,
      {
        cwd: worktreeDir,
        timeout: timeoutMs,
        killSignal: "SIGKILL",
        maxBuffer: OUTPUT_MAX_BUFFER,
      },
      (error, stdout, stderr) => {
        const output = `${stdout}\n${stderr}`.trim();
        if (error === null) {
          resolve({ outcome: "passed", output });
        } else if (error.killed) {
          resolve({
            outcome: "error",
            output: `Test execution timed out after ${timeoutMs}ms.\n${output}`,
          });
        } else if (error.code === 1) {
          resolve({ outcome: "failed", output });
        } else {
          resolve({ outcome: "error", output: `${error.message}\n${output}` });
        }
      },
    );
  });
}
