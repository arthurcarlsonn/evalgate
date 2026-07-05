import * as core from "@actions/core";
import * as github from "@actions/github";
import { COMMENT_MARKER } from "./report.js";

type Octokit = ReturnType<typeof github.getOctokit>;

/** Create or update the single sticky PR comment. Silently skips outside PRs. */
export async function postStickyComment(
  body: string,
  octokit: Octokit = github.getOctokit(process.env.GITHUB_TOKEN ?? ""),
  context = github.context,
): Promise<void> {
  const prNumber = context.payload.pull_request?.number;
  if (!prNumber) {
    core.notice("evalgate: not a pull_request event, skipping PR comment");
    return;
  }
  const { owner, repo } = context.repo;

  const { data: comments } = await octokit.rest.issues.listComments({
    owner,
    repo,
    issue_number: prNumber,
    per_page: 100,
  });
  const existing = comments.find((c) => c.body?.includes(COMMENT_MARKER));

  if (existing) {
    await octokit.rest.issues.updateComment({ owner, repo, comment_id: existing.id, body });
  } else {
    await octokit.rest.issues.createComment({ owner, repo, issue_number: prNumber, body });
  }
}
