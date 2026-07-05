import { describe, expect, it, vi } from "vitest";
import { postStickyComment } from "../../src/github.js";
import { COMMENT_MARKER } from "../../src/report.js";

function makeOctokit(existingComments: { id: number; body: string }[]) {
  const listComments = vi.fn(async () => ({ data: existingComments }));
  const updateComment = vi.fn(async () => ({}));
  const createComment = vi.fn(async () => ({}));
  return {
    octokit: { rest: { issues: { listComments, updateComment, createComment } } },
    listComments,
    updateComment,
    createComment,
  };
}

const prContext = {
  payload: { pull_request: { number: 7 } },
  repo: { owner: "arthur", repo: "demo" },
};

describe("postStickyComment", () => {
  it("creates a comment when none carries the marker", async () => {
    const { octokit, createComment, updateComment } = makeOctokit([
      { id: 1, body: "unrelated" },
    ]);
    await postStickyComment("body", octokit as never, prContext as never);
    expect(createComment).toHaveBeenCalledWith(
      expect.objectContaining({ owner: "arthur", repo: "demo", issue_number: 7 }),
    );
    expect(updateComment).not.toHaveBeenCalled();
  });

  it("updates the existing marked comment in place", async () => {
    const { octokit, createComment, updateComment } = makeOctokit([
      { id: 3, body: `${COMMENT_MARKER}\nold report` },
    ]);
    await postStickyComment("new body", octokit as never, prContext as never);
    expect(updateComment).toHaveBeenCalledWith(
      expect.objectContaining({ comment_id: 3, body: "new body" }),
    );
    expect(createComment).not.toHaveBeenCalled();
  });

  it("skips silently outside a PR context", async () => {
    const { octokit, createComment, listComments } = makeOctokit([]);
    await postStickyComment(
      "body",
      octokit as never,
      { payload: {}, repo: { owner: "a", repo: "b" } } as never,
    );
    expect(listComments).not.toHaveBeenCalled();
    expect(createComment).not.toHaveBeenCalled();
  });
});
