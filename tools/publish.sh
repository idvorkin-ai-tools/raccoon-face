#!/usr/bin/env bash
# Publish what is committed at HEAD:  tools/publish.sh "Commit message"
#
# The public repo has its own short history. This adds one commit to it with HEAD's files
# (local branch `public`, pushed as `main`) and one with web/ alone (`gh-pages`, which
# GitHub Pages serves). Older local commits are never pushed: they name private machines.
set -euo pipefail
cd "$(dirname "$0")/.."
message="${1:?a commit message}"
remote="${REMOTE:-https://github.com/idvorkin-ai-tools/raccoon-face.git}"

[[ -z "$(git status --porcelain)" ]] || { echo "commit first: only committed files are published" >&2; exit 1; }

# Private machines, home folders, films and stills. .private-words (untracked) adds one pattern a line.
words='\.ts\.net|/home/[a-z]|~/gits|/Users/'
[[ -f .private-words ]] && words+="|$(paste -sd'|' .private-words)"
if git grep -nIiE "$words" HEAD -- . ':!web/vendor' ':!tools/publish.sh'; then
  echo "private words above: nothing was published" >&2
  exit 1
fi
if git ls-tree -r --name-only HEAD | grep -iE '\.(jpe?g|png|webp|heic|gif|mp4|mov|webm|mjpeg)$' | grep -vE '^web/(icon-[0-9]+\.png|preview\.jpg)$'; then
  echo "pictures above are not on the list in tools/publish.sh: nothing was published" >&2
  exit 1
fi

# as the author of HEAD, whoever is committing
export GIT_AUTHOR_NAME GIT_AUTHOR_EMAIL GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL
GIT_COMMITTER_NAME="$(git log -1 --format=%an)"; GIT_AUTHOR_NAME="$GIT_COMMITTER_NAME"
GIT_COMMITTER_EMAIL="$(git log -1 --format=%ae)"; GIT_AUTHOR_EMAIL="$GIT_COMMITTER_EMAIL"

add() { # branch tree
  local parent=()
  git rev-parse -q --verify "refs/heads/$1" >/dev/null && parent=(-p "$1")
  if [[ ${#parent[@]} -gt 0 && "$(git rev-parse "$1^{tree}")" == "$(git rev-parse "$2")" ]]; then return; fi
  git update-ref "refs/heads/$1" "$(git commit-tree "$(git rev-parse "$2")" "${parent[@]}" -m "$message")"
}
add public 'HEAD^{tree}'
add gh-pages HEAD:web
git push "$remote" public:main gh-pages:gh-pages
