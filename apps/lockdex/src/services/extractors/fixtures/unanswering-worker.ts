import { spawn } from "node:child_process";
import { reportChildProcess, serveExtraction } from "../extraction-budget";

const CHILD_LIFETIME_MS = 60_000;

// Stands in for a worker that never reaches its own time limit: it starts a process and never answers
serveExtraction(({ targetDir }) => {
  reportChildProcess(
    spawn(
      process.execPath,
      ["-e", `setTimeout(() => {}, ${CHILD_LIFETIME_MS})`, targetDir],
      { stdio: "ignore" },
    ),
  );
  return new Promise(() => {});
});
