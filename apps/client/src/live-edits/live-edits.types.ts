/** What a change did to its file. */
export type LiveEditChange = "created" | "modified" | "deleted";

/**
 * One change the agent made to the file at the worktree-relative `path`: the lines before and after it, and the
 * 1-based line of the file where the changed lines start (`null` when the agent did not say). A created file has no
 * old text, a deleted one no new text.
 */
export type LiveEdit = { id: string; path: string; change: LiveEditChange; oldText: string; newText: string; line: number | null };

/**
 * A file the agent deleted while the chat's last item was `afterItemId` (`null` for an empty chat), with the content
 * it had in `HEAD`.
 */
export type DeletedFile = { path: string; content: string; afterItemId: string | null };

/** A tile of the Live Edits tab: a file and the changes the agent made to it since it took the tile, oldest first. */
export type LiveEditTile = { path: string; edits: LiveEdit[] };
