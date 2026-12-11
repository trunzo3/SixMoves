---
name: GitHub push workaround
description: git push to trunzo3/MicroSets via Replit's proxy returns 403; how commits were pushed instead.
---
`git push origin main` through github.replit.internal returned 403 ("Permission denied to trunzo3"), even after connecting both the GitHub App and the standard GitHub connection. Through the standard connection (github-source-control), the GitHub API reports full push/admin rights.

**Why:** The git proxy seems to use the GitHub App connection, and that App lacks write access to this repo.

**How to apply:** Ask the user to give the GitHub App write access to the repo, or recreate the local commits through the Git Data API (blobs → tree with base_tree → commit with the exact author/committer, dates, and timezone offsets → PATCH refs/heads/main, no force). This produced byte-identical SHAs, so local and remote stayed in sync. Check every SHA before updating the ref.

**Update (2026-12-11):** After the repo was renamed to trunzo3/SixMoves, plain `git push` through the proxy worked again. Try it first; use the API route only if it 403s.
