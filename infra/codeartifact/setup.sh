#!/bin/bash
# Sets up CodeArtifact access without access keys in one account: deploys codeartifact-readers-stack.yml, merges the
# CodeArtifactReaders statement into the policies of the domain and repository the account owns, and optionally
# attaches the amplify-build role to Amplify apps. Shows what it would do unless --apply is given.
#
#   ./setup.sh --profile bp                                   # dry run
#   ./setup.sh --profile bp --apply
#   ./setup.sh --profile bp --apply --amplify-apps d1wtl0q81nazmd,d2clv8g3hyzge0
set -euo pipefail

REGION=eu-west-3
STACK=codeartifact-readers
STATEMENT_SID=CodeArtifactReaders
HERE=$(cd "$(dirname "$0")" && pwd)

profile=''
apply=false
amplify_apps=''
github_org=b-partners

while [ $# -gt 0 ]; do
  case "$1" in
    --profile) profile=$2; shift 2 ;;
    --apply) apply=true; shift ;;
    --amplify-apps) amplify_apps=$2; shift 2 ;;
    --github-org) github_org=$2; shift 2 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
[ -n "$profile" ] || { echo "usage: $0 --profile <aws-profile> [--apply] [--amplify-apps id,id] [--github-org org]" >&2; exit 2; }

aws_() { aws --profile "$profile" --region "$REGION" "$@"; }
step() { printf '\n== %s\n' "$*"; }
run() { if $apply; then "$@"; else printf '   (dry run) %s\n' "$*"; fi; }

account=$(aws_ sts get-caller-identity --query Account --output text)
case "$account" in
  688605879718) name=BPartners domain=npm-bpartners-app repository=bpartners-store videos_bucket=cypres-dashboard-videos-report ;;
  088312068315) name=HEI domain=npm-hei-school repository=hei-store videos_bucket='' ;;
  205205101409) name=imagery domain=npm-bpartners-imagery-app repository=annotator-imagery-store videos_bucket='' ;;
  *) echo "account $account is none of BPartners, HEI or imagery" >&2; exit 1 ;;
esac
echo "Account $account ($name), domain $domain, repository $repository, $($apply && echo APPLY || echo 'DRY RUN')"

step "1. Stack $STACK (OIDC provider, CodeArtifactRead, roles, developers group)"
provider_arn="arn:aws:iam::$account:oidc-provider/token.actions.githubusercontent.com"
stack_owns_provider=$(aws_ cloudformation describe-stack-resources --stack-name "$STACK" --logical-resource-id GithubOidcProvider \
  --query 'StackResources[0].PhysicalResourceId' --output text 2>/dev/null || true)
if [ "$stack_owns_provider" = "$provider_arn" ]; then
  create_oidc=true
elif aws_ iam get-open-id-connect-provider --open-id-connect-provider-arn "$provider_arn" >/dev/null 2>&1; then
  create_oidc=false
else
  create_oidc=true
fi
echo "   GitHub OIDC provider created by the stack: $create_oidc"
if [ "$create_oidc" = false ]; then
  client_ids=$(aws_ iam get-open-id-connect-provider --open-id-connect-provider-arn "$provider_arn" --query ClientIDList --output text)
  if ! grep -qw 'sts\.amazonaws\.com' <<<"$client_ids"; then
    echo "   the existing provider has the audience '$client_ids', not sts.amazonaws.com: adding it"
    run aws_ iam add-client-id-to-open-id-connect-provider --open-id-connect-provider-arn "$provider_arn" --client-id sts.amazonaws.com
  fi
  for wrong in $client_ids; do
    if [ "$wrong" = sts.amazon.com ]; then
      echo "   removing the mistyped audience sts.amazon.com"
      run aws_ iam remove-client-id-from-open-id-connect-provider --open-id-connect-provider-arn "$provider_arn" --client-id sts.amazon.com
    fi
  done
fi
deploy_args=(cloudformation deploy --stack-name "$STACK" --template-file "$HERE/codeartifact-readers-stack.yml"
  --capabilities CAPABILITY_NAMED_IAM --no-fail-on-empty-changeset
  --tags app=codeartifact-readers
  --parameter-overrides "CreateOidcProvider=$create_oidc" "GithubOrg=$github_org" "CypressVideosBucket=$videos_bucket")
if $apply; then
  aws_ "${deploy_args[@]}"
elif ! aws_ cloudformation describe-stacks --stack-name "$STACK" >/dev/null 2>&1; then
  echo "   (dry run) the stack does not exist yet and would be created with:"
  awk '/^Resources:/ {in_resources=1; next} /^[A-Za-z]/ {in_resources=0} in_resources && /^  [A-Za-z0-9]+:$/ {sub(":", ""); print "     " $1}' \
    "$HERE/codeartifact-readers-stack.yml" | { if [ "$create_oidc" = true ]; then cat; else grep -v GithubOidcProvider; fi; }
else
  aws_ "${deploy_args[@]}" --no-execute-changeset >/dev/null
  changeset=$(aws_ cloudformation list-change-sets --stack-name "$STACK" --query 'reverse(sort_by(Summaries,&CreationTime))[0].ChangeSetName' --output text)
  if [ "$changeset" = None ]; then
    echo "   stack already up to date"
  else
    aws_ cloudformation describe-change-set --stack-name "$STACK" --change-set-name "$changeset" \
      --query 'Changes[].ResourceChange.[Action,LogicalResourceId,ResourceType]' --output text | sed 's/^/   (dry run) /'
    aws_ cloudformation delete-change-set --stack-name "$STACK" --change-set-name "$changeset"
  fi
fi

merge_statement() {
  local current=$1 wanted=$2
  jq -n --argjson current "$current" --argjson wanted "$wanted" --arg sid "$STATEMENT_SID" '
    $current
    | .Version = "2012-10-17"
    | .Statement = ([(.Statement // []) | if type == "array" then .[] else . end | select(.Sid != $sid)] + $wanted.Statement)'
}

apply_policy() {
  local kind=$1 file=$2
  shift 2
  local current merged tmp error
  error=$(mktemp)
  if ! current=$(aws_ codeartifact "get-$kind-permissions-policy" --domain "$domain" --domain-owner "$account" "$@" \
    --query policy.document --output text 2>"$error"); then
    if grep -q ResourceNotFoundException "$error"; then
      current='{}'
    else
      cat "$error" >&2
      rm -f "$error"
      echo "   cannot read the current $kind policy: stopping rather than replacing it" >&2
      exit 1
    fi
  fi
  rm -f "$error"
  [ -n "$current" ] && [ "$current" != None ] || current='{}'
  merged=$(merge_statement "$current" "$(cat "$file")")
  if [ "$(jq -S . <<<"$current")" = "$(jq -S . <<<"$merged")" ]; then
    echo "   $kind policy already up to date"
    return
  fi
  echo "   $kind policy: statements kept $(jq --arg sid "$STATEMENT_SID" '[.Statement[] | select(.Sid != $sid)] | length' <<<"$merged"), $STATEMENT_SID set"
  tmp=$(mktemp)
  echo "$merged" > "$tmp"
  run aws_ codeartifact "put-$kind-permissions-policy" --domain "$domain" --domain-owner "$account" "$@" --policy-document "file://$tmp"
  rm -f "$tmp"
}

step "2. Domain and repository policies of $domain/$repository"
apply_policy domain "$HERE/domain-policy.json"
apply_policy repository "$HERE/repo-policy.json" --repository "$repository"

if [ -n "$amplify_apps" ]; then
  step "3. Amplify apps use the amplify-build role"
  role_arn="arn:aws:iam::$account:role/codeartifact-readers/amplify-build"
  for app in ${amplify_apps//,/ }; do
    run aws_ amplify update-app --app-id "$app" --iam-service-role-arn "$role_arn" --query 'app.[name,iamServiceRoleArn]' --output text
  done
  echo "   The console buildspec of each app still holds its old commands: replace it once the repository has its amplify.yml."
fi

step "Done"
$apply || echo "Nothing was changed: run again with --apply."
