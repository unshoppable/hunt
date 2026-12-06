/** Worktree-relative paths as the sync helper handles them: `/`-separated, the worktree itself is the empty string. */

/** The folder that holds `path`; "" for a path at the top of the worktree. */
export function parentOf(path: string): string {
  const slash = path.lastIndexOf("/");
  return slash === -1 ? "" : path.slice(0, slash);
}

/** The last segment of `path`. */
export function nameOf(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** `name` inside `folder`. */
export function childOf(folder: string, name: string): string {
  return folder ? `${folder}/${name}` : name;
}

/** Whether `path` is `folder` or lies below it; everything lies below "". */
export function isAtOrBelow(path: string, folder: string): boolean {
  return !folder || path === folder || path.startsWith(`${folder}/`);
}

/** The folders that hold `path`, deepest first, without the worktree itself. */
export function ancestorsOf(path: string): string[] {
  const ancestors: string[] = [];
  for (let folder = parentOf(path); folder; folder = parentOf(folder)) {
    ancestors.push(folder);
  }
  return ancestors;
}

/** The worktree ("") and every folder that holds or leads to one of `paths`. */
export function foldersOf(paths: Iterable<string>): Set<string> {
  const folders = new Set([""]);
  for (const path of paths) {
    for (const folder of ancestorsOf(path)) {
      if (folders.has(folder)) break;
      folders.add(folder);
    }
  }
  return folders;
}

/** Whether the helper leaves `path` alone: Git's own folder and Hunt's `.hunt` folder at the top of the worktree. */
export function isSkipped(path: string): boolean {
  const first = path.split("/", 1)[0];
  return first === ".git" || first === ".hunt";
}

/** Whether `path` lies in one of the `included` folders (`remoteSyncInclude` of hunt.json), whose ignored files sync as well. */
export function isIncluded(path: string, included: readonly string[]): boolean {
  return included.some((folder) => isAtOrBelow(path, folder));
}

/** Whether `folder` lies in an included folder or leads to one, so that it is watched although Git ignores it. */
export function leadsToIncluded(folder: string, included: readonly string[]): boolean {
  return included.some((target) => isAtOrBelow(folder, target) || isAtOrBelow(target, folder));
}

/** The parts of the `included` folders at or below `folders`; all of them when `folders` is empty (the whole worktree). */
export function includedWithin(included: readonly string[], folders: readonly string[]): string[] {
  if (!folders.length) return [...included];
  const parts = new Set<string>();
  for (const target of included) {
    for (const folder of folders) {
      if (isAtOrBelow(target, folder)) {
        parts.add(target);
      } else if (isAtOrBelow(folder, target)) {
        parts.add(folder);
      }
    }
  }
  return [...parts];
}

/** Whether a change of `path` changes Git's ignore rules of the worktree (any `.gitignore`). */
export function isIgnoreFile(path: string): boolean {
  return nameOf(path) === ".gitignore";
}

/** The entries of Git's `-z` output. */
export function splitNul(output: string): string[] {
  return output.split("\0").filter((entry) => entry !== "");
}
