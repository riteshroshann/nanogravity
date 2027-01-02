import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";
import type { PullRequestState, Thread } from "../shared/types";
import { program } from "./program";

const run = promisify(execFile);

/** the owner asked for these, so hooks run as git always runs them; a monitor never needs to */
async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await run(program("git"), ["-c", "core.fsmonitor=false", ...args], {
    cwd,
    windowsHide: true,
  });
  return stdout.trim();
}

export async function repoRoot(folder: string): Promise<string | null> {
  try {
    return path.resolve(await git(folder, "rev-parse", "--show-toplevel"));
  } catch {
    return null;
  }
}

export const slug = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 40)
    .replace(/-$/, "") || "work";

export async function addWorktree(
  folder: string,
  target: string,
  branch: string,
): Promise<{ worktree: NonNullable<Thread["worktree"]>; cwd: string }> {
  const repo = await repoRoot(folder);
  if (!repo) throw new Error(`${folder} is not a git repository, so the thread can't be isolated.`);
  try {
    await git(repo, "worktree", "add", "-b", branch, target);
  } catch (error) {
    const detail = (error as { stderr?: string }).stderr?.trim() ?? String(error);
    throw new Error(`Git couldn't make a worktree: ${detail}`);
  }
  // the project may be a subfolder of the repository
  const inside = await git(folder, "rev-parse", "--show-prefix");
  return { worktree: { path: target, branch, repo }, cwd: path.join(target, inside) };
}

/** false when git refuses because work would be lost */
export async function removeWorktree(worktree: NonNullable<Thread["worktree"]>): Promise<boolean> {
  try {
    await git(worktree.repo, "worktree", "remove", worktree.path);
    return true;
  } catch {
    return false;
  }
}

export const isPullRequestUrl = (url: string): boolean =>
  /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/.test(url);

export async function pullRequestState(url: string): Promise<PullRequestState | null> {
  if (!isPullRequestUrl(url)) return null;
  try {
    const { stdout } = await run(
      program("gh"),
      ["pr", "view", url, "--json", "state,isDraft,autoMergeRequest"],
      { windowsHide: true, timeout: 20_000 },
    );
    const pr = JSON.parse(stdout) as {
      state: string;
      isDraft: boolean;
      autoMergeRequest: unknown;
    };
    if (pr.state === "MERGED") return "merged";
    if (pr.state === "CLOSED") return "closed";
    if (pr.isDraft) return "draft";
    return pr.autoMergeRequest ? "landing" : "open";
  } catch {
    return null;
  }
}

export interface Branch {
  path: string;
  branch: string;
}
/** the folders a repository is checked out in, the first being its own */
export async function worktrees(folder: string): Promise<Branch[]> {
  const list = await git(folder, "worktree", "list", "--porcelain").catch(() => "");
  return list.split(/\n\n+/).flatMap((one) => {
    const at = one.match(/^worktree (.+)$/m)?.[1];
    const branch = one.match(/^branch refs\/heads\/(.+)$/m)?.[1];
    return at && branch ? { path: path.resolve(at), branch } : [];
  });
}

/** a new branch in a folder beside the repository, named after both */
export async function branchOut(folder: string, branch: string): Promise<string> {
  const repo = await repoRoot(folder);
  if (!repo) throw new Error("This project isn't a git repository, so it has no branches.");
  const target = path.join(path.dirname(repo), `${path.basename(repo)}--${slug(branch)}`);
  const { cwd } = await addWorktree(folder, target, branch);
  return cwd;
}

/** puts a folder away when nothing in it would be lost. The branch goes too, if it was merged */
export async function branchBack(
  { path: at, branch }: Branch,
  repo: string,
): Promise<"kept" | "branch" | "gone"> {
  if (!(await removeWorktree({ path: at, branch, repo }))) return "kept";
  return git(repo, "branch", "-d", branch).then(
    () => "gone",
    () => "branch",
  );
}
