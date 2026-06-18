import { Router, type IRouter } from "express";
import { spawn, type ChildProcess } from "child_process";
import { writeFileSync, mkdirSync, rmSync } from "fs";
import { join, dirname } from "path";
import { randomUUID } from "crypto";
import os from "os";
import { logger } from "../lib/logger";

const router: IRouter = Router();

interface RunSession {
  process: ChildProcess | null;
  output: string[];
  sseClients: Set<import("express").Response>;
  done: boolean;
  exitCode: number | null;
  workDir: string;
}

const sessions = new Map<string, RunSession>();

// ── helpers ───────────────────────────────────────────────────────────
function sseWrite(res: import("express").Response, event: string, data: string) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function broadcast(session: RunSession, chunk: string) {
  session.output.push(chunk);
  for (const client of session.sseClients) {
    sseWrite(client, "output", chunk);
  }
}

function broadcastDone(session: RunSession) {
  session.done = true;
  for (const client of session.sseClients) {
    sseWrite(client, "done", "");
    client.end();
  }
  session.sseClients.clear();
  // clean up files after 10 min
  setTimeout(() => {
    try { rmSync(session.workDir, { recursive: true, force: true }); } catch {}
    sessions.delete(session.workDir);
  }, 10 * 60_000);
}

interface CmdSpec { cmd: string; args: string[] }

function detectRunner(entrypoint: string, fileMap: Record<string, string>): CmdSpec | null {
  const ext = entrypoint.split(".").pop()?.toLowerCase() ?? "";

  // package.json project?
  if (fileMap["package.json"]) {
    try {
      const pkg = JSON.parse(fileMap["package.json"]) as {
        scripts?: Record<string, string>;
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const deps = { ...pkg.dependencies, ...pkg.devDependencies };
      if (deps["vite"] || deps["@vitejs/plugin-react"] || deps["@vitejs/plugin-vue"]) {
        return { cmd: "npx", args: ["vite", "--port", "4000", "--host", "0.0.0.0"] };
      }
      if (deps["next"]) {
        return { cmd: "npx", args: ["next", "dev", "--port", "4000", "--hostname", "0.0.0.0"] };
      }
      if (pkg.scripts?.dev)   return { cmd: "npm", args: ["run", "dev"] };
      if (pkg.scripts?.start) return { cmd: "npm", args: ["start"] };
    } catch { /* ignore */ }
  }

  switch (ext) {
    case "py":              return { cmd: "python3",  args: [entrypoint] };
    case "js":
    case "mjs":
    case "cjs":             return { cmd: "node",     args: [entrypoint] };
    case "ts":
    case "tsx":
    case "jsx":             return { cmd: "npx",      args: ["--yes", "tsx", entrypoint] };
    case "sh":
    case "bash":            return { cmd: "bash",     args: [entrypoint] };
    case "rb":              return { cmd: "ruby",     args: [entrypoint] };
    case "php":             return { cmd: "php",      args: [entrypoint] };
    case "go":              return { cmd: "go",       args: ["run", entrypoint] };
    case "rs": {
      const out = entrypoint.replace(/\.rs$/, "");
      return { cmd: "bash", args: ["-c", `rustc ${entrypoint} -o ${out} && ./${out}`] };
    }
    default:                return null;
  }
}

// ── POST /api/run ─────────────────────────────────────────────────────
router.post("/run", async (req, res): Promise<void> => {
  const body = req.body as { files?: Record<string, string>; entrypoint?: string };
  const { files = {}, entrypoint } = body;

  if (!entrypoint || typeof entrypoint !== "string") {
    res.status(400).json({ error: "entrypoint is required" });
    return;
  }

  const id      = randomUUID();
  const workDir = join(os.tmpdir(), `sc-run-${id}`);

  try {
    mkdirSync(workDir, { recursive: true });

    // Write every file, creating subdirectories as needed
    for (const [filePath, content] of Object.entries(files)) {
      const abs = join(workDir, filePath);
      mkdirSync(dirname(abs), { recursive: true });
      writeFileSync(abs, content, "utf8");
    }

    const session: RunSession = {
      process: null,
      output: [],
      sseClients: new Set(),
      done: false,
      exitCode: null,
      workDir,
    };
    sessions.set(id, session);

    const spec = detectRunner(entrypoint, files);
    if (!spec) {
      broadcast(session, `\x1b[33mNo runner found for ".${entrypoint.split(".").pop()}" files.\x1b[0m\n`);
      broadcast(session, `\x1b[2mSupported: Python (.py), JavaScript (.js), TypeScript (.ts/.tsx), Shell (.sh), and package.json projects (Vite, Next.js).\x1b[0m\n`);
      broadcastDone(session);
      res.json({ id });
      return;
    }

    const { cmd, args } = spec;
    broadcast(session, `\x1b[2m$ ${cmd} ${args.join(" ")}\x1b[0m\n\n`);

    const child = spawn(cmd, args, {
      cwd: workDir,
      env: { ...process.env, FORCE_COLOR: "1", NO_COLOR: undefined },
      shell: false,
    });
    session.process = child;

    child.stdout.on("data", (d: Buffer) => broadcast(session, d.toString()));
    child.stderr.on("data", (d: Buffer) => broadcast(session, d.toString()));

    child.on("error", (err) => {
      broadcast(session, `\x1b[31mFailed to start process: ${err.message}\x1b[0m\n`);
      broadcastDone(session);
    });

    child.on("close", (code) => {
      session.exitCode = code;
      const colour = code === 0 ? "\x1b[32m" : "\x1b[31m";
      broadcast(session, `\n${colour}[Exited with code ${code}]\x1b[0m\n`);
      broadcastDone(session);
    });

    req.log.info({ id, cmd, entrypoint }, "Run session started");
    res.json({ id, cmd, args });
  } catch (err) {
    logger.error({ err }, "Failed to create run session");
    res.status(500).json({ error: "Internal error" });
  }
});

// ── GET /api/run/:id/stream  (SSE) ────────────────────────────────────
router.get("/run/:id/stream", (req, res): void => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const session = sessions.get(rawId);

  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  res.setHeader("Content-Type",  "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection",    "keep-alive");
  res.setHeader("X-Accel-Buffering", "no"); // disable nginx buffering
  res.flushHeaders();

  // Replay buffered output so late-joining clients catch up
  for (const chunk of session.output) {
    sseWrite(res, "output", chunk);
  }

  if (session.done) {
    sseWrite(res, "done", "");
    res.end();
    return;
  }

  session.sseClients.add(res);

  req.on("close", () => {
    session.sseClients.delete(res);
  });
});

// ── DELETE /api/run/:id  (kill) ───────────────────────────────────────
router.delete("/run/:id", (req, res): void => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const session = sessions.get(rawId);

  if (!session) {
    res.status(404).json({ error: "Session not found" });
    return;
  }

  if (session.process && !session.done) {
    broadcast(session, "\n\x1b[31m[Killed by user]\x1b[0m\n");
    session.process.kill("SIGTERM");
    setTimeout(() => {
      if (!session.done) session.process?.kill("SIGKILL");
    }, 1500);
  }

  res.json({ ok: true });
});

// ── POST /api/run/:id/stdin ───────────────────────────────────────────
router.post("/run/:id/stdin", (req, res): void => {
  const rawId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const session = sessions.get(rawId);

  if (!session || !session.process || session.done) {
    res.status(404).json({ error: "No active process" });
    return;
  }

  const { input } = req.body as { input: string };
  if (typeof input === "string") {
    session.process.stdin?.write(input + "\n");
    broadcast(session, `\x1b[2m${input}\x1b[0m\n`);
  }

  res.json({ ok: true });
});

export default router;
