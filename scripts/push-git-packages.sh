#!/usr/bin/env bash
# Push the exact verified files. No package scripts run in the write-enabled job.
set -euo pipefail

source_commit=$(git rev-parse HEAD)
if [[ "$(git ls-remote origin refs/heads/main | cut -f1)" != "$source_commit" ]]; then
  echo 'A newer source commit is on main. Skipping this build.'
  exit 0
fi

for name in core kafka mqtt nats rabbitmq redis; do
  for file in package.json dist/index.js dist/index.d.ts LICENSE README.md; do
    test -s "git-packages/$name/$file"
  done
done

# Use an isolated index so the source checkout stays intact. The first
# distribution commit has no parents, subsequent pushes are fast-forwards.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export GIT_INDEX_FILE="$tmp/index"
git read-tree --empty
git add -f -- git-packages/
tree=$(git write-tree --prefix=git-packages/)
set --
if [[ -n "$(git ls-remote origin refs/heads/packages)" ]]; then
  git fetch --no-tags --depth=1 origin refs/heads/packages
  previous=$(git rev-parse FETCH_HEAD)
  if [[ "$(git rev-parse "$previous^{tree}")" == "$tree" ]]; then
    echo 'Git packages are already up to date.'
    exit 0
  fi
  set -- -p "$previous"
fi
commit=$(git -c user.name='github-actions[bot]' \
  -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
  commit-tree "$tree" "$@" -m "Build packages from $source_commit")
git push origin "$commit:refs/heads/packages"
