# CodeArtifact access without access keys

Three accounts own a CodeArtifact repository, and consumers in all three (Amplify builds, GitHub Actions, developers)
read them. Every consumer reads through a role of its own account under the path `/codeartifact-readers/`, and each
owner trusts that path in the three accounts: a new consumer only needs a role under it, in its own account.

| Account                | Domain                      | Repository                |
| ---------------------- | --------------------------- | ------------------------- |
| BPartners 688605879718 | `npm-bpartners-app`         | `bpartners-store`         |
| HEI 088312068315       | `npm-hei-school`            | `hei-store`               |
| imagery 205205101409   | `npm-bpartners-imagery-app` | `annotator-imagery-store` |

| File                             | What it holds                                                                                  |
| -------------------------------- | ---------------------------------------------------------------------------------------------- |
| `codeartifact-readers-stack.yml` | GitHub OIDC provider (when missing), `CodeArtifactRead`, the three roles, the developers group |
| `domain-policy.json`             | statement merged into the domain policy: who may get a token                                   |
| `repo-policy.json`               | statement merged into the repository policy: who may read packages                             |
| `setup.sh`                       | deploys the stack and merges both statements, in the account of the profile                    |

## Setting up an account

An administrator of each of the three accounts runs, with a profile of that account:

```bash
./setup.sh --profile <profile>            # dry run: shows what would change, changes nothing
./setup.sh --profile <profile> --apply
```

`setup.sh` recognizes the account and, in it:

1. deploys the `codeartifact-readers` stack, which creates:
   - `role/codeartifact-readers/amplify-build`, assumed by the Amplify builds of the account;
   - `role/codeartifact-readers/github-actions`, assumed through OIDC by the workflows of `b-partners/*`
     (`--github-org` to change it); in the BPartners account it may also upload the Cypress videos;
   - `role/codeartifact-readers/developer`, assumed with MFA by the members of the `codeartifact-developers` group;
   - the GitHub OIDC provider when the account has none, or fixes the audience of the existing one;
2. merges the `CodeArtifactReaders` statement into the policies of the domain and repository the account owns, keeping
   every other statement. It stops if it cannot read a policy rather than replacing it.

It can be run again: it only applies what changed.

## Switching a consumer to its role

- Amplify app: `./setup.sh --profile <profile> --apply --amplify-apps <id>,<id>` attaches `amplify-build`. Then replace
  the console buildspec by the repository's `amplify.yml`, which holds no key, and check that the bundler does not write
  the build environment into the bundle.
- GitHub workflow: `aws-actions/configure-aws-credentials` with `permissions: id-token: write` and the role
  `arn:aws:iam::<account>:role/codeartifact-readers/github-actions` as `role-to-assume`.
- Developer: join the `codeartifact-developers` group, and add a profile that assumes
  `arn:aws:iam::<account>:role/codeartifact-readers/developer` with `mfa_serial` and `duration_seconds = 43200`.

Adding a CodeArtifact repository is the only change that touches every account: add it to the `CodeArtifactRead`
policy of the stack, and run `setup.sh` in its owner account.
