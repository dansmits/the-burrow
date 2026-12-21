# Git & Pull Request Workflow Rules

Always follow this feature-branch + Pull Request workflow for every change in this repository:

## 1. Always Cut a New Branch Before Editing Files
- Before making any file edits for a new task, check `git status` and the current branch (`git branch --show-current`).
- If on `main` (or on an unrelated feature branch), switch to `main`, make sure it is up to date with `origin/main`, and create a fresh, descriptive branch before editing anything:
  - Features: `feat/<short-kebab-name>`
  - Bug fixes: `fix/<short-kebab-name>`
  - Docs / maintenance / config: `chore/<short-kebab-name>` or `docs/<short-kebab-name>`
- Never make changes or commit directly to `main` unless the user explicitly asks to bypass the branch + PR workflow.

## 2. Always Merge via Pull Request into `main`
- Push feature branches only to the user's GitHub remote (`origin` / `dansmits/the-burrow`), never to `upstream`.
- Open a GitHub Pull Request targeting `main` on `origin` (`gh pr create --repo dansmits/the-burrow --base main --head <branch>`) with a plain-English summary of what changed and how it was verified.
- Never merge a Pull Request into `main` without the user's explicit approval.
- After a PR is merged, offer to switch local Git back to `main`, pull the merged changes (`git checkout main && git pull origin main`), and clean up the finished feature branch.

## 3. Guide the User Through Every Step in Plain English
- Assume the user is unfamiliar with coding and the Git change process.
- Avoid unexplained Git jargon. When mentioning a Git concept (branch, commit, push, pull request, merge), briefly explain what it means in everyday terms.
- At each milestone, clearly state:
  1. **Where things stand right now** (which branch we are on, whether changes are saved locally, pushed to GitHub, or waiting in a PR).
  2. **The recommended next step** in the workflow (`branch → edit & test → commit → push → open PR → review & merge → update local main`) and ask if the user would like me to perform it.
