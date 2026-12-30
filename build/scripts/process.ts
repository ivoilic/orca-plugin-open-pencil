import { spawn } from 'node:child_process';
import { access } from 'node:fs/promises';

export type RunOptions = {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
};

export const log = (message: string): void => {
  console.log(`[openpencil-orca] ${message}`);
};

export const exists = async (path: string): Promise<boolean> => {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
};

export const run = (command: string, args: string[], options: RunOptions = {}): Promise<void> =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} ${args.join(' ')} failed (${signal ?? code})`));
    });
  });

export const capture = (
  command: string,
  args: string[],
  options: RunOptions = {},
): Promise<Buffer> =>
  new Promise((resolve, reject) => {
    const child = spawn(command, args, { ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.on('error', reject);
    child.on('close', (code, signal) => {
      if (code === 0) resolve(Buffer.concat(stdout));
      else {
        reject(
          new Error(
            `${command} ${args.join(' ')} failed (${signal ?? code}): ${Buffer.concat(stderr)}`,
          ),
        );
      }
    });
  });

export const main = (task: () => Promise<void>): void => {
  task().catch((error: unknown) => {
    console.error(`[openpencil-orca] ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
};
