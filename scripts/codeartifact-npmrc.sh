#!/bin/bash
# Writes a CodeArtifact token for each npm repository into an .npmrc, with the AWS credentials of the caller: the
# amplify-build role in Amplify, the github-actions role in CI, the developer role locally. A token lasts 12 hours at
# most; running the script again replaces the tokens it wrote.
#
#   bash scripts/codeartifact-npmrc.sh            # ~/.npmrc
#   bash scripts/codeartifact-npmrc.sh .npmrc     # the project's .npmrc, as the Amplify build does
set -euo pipefail

npmrc=${1:-$HOME/.npmrc}
region=eu-west-3

touch "$npmrc"
chmod 600 "$npmrc"

while read -r domain owner repository; do
  registry="//$domain-$owner.d.codeartifact.$region.amazonaws.com/npm/$repository/"
  token=$(aws codeartifact get-authorization-token --domain "$domain" --domain-owner "$owner" --region "$region" \
    --query authorizationToken --output text)
  { grep -vF "$registry:_authToken=" "$npmrc" || true; echo "$registry:_authToken=$token"; } > "$npmrc.tmp"
  mv "$npmrc.tmp" "$npmrc"
  echo "token written for $domain/$repository"
done <<'EOF'
npm-bpartners-app 688605879718 bpartners-store
npm-hei-school 088312068315 hei-store
npm-bpartners-imagery-app 205205101409 annotator-imagery-store
EOF
