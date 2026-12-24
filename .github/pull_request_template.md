## Summary

<!-- What changes, and why. One or two sentences is enough. -->

## Release bump

<!-- Apply exactly one label: `major` (breaking), `minor` (new functionality), or `patch` (fix or small change). The Release label check blocks the merge until one is set. -->

- [ ] One of `major`, `minor` or `patch` is applied

## Changes

<!-- The main pieces of the change, by area. Skip anything obvious from the diff. -->

-

## Test plan

<!-- How this was verified: commands run, scenarios checked, anything not verified and why. -->

- [ ] `npm run lint`
- [ ] `npm run test:coverage` (80% line coverage)
- [ ] `npx tsc --noEmit -p .`
- [ ] `npm run build`, if the change affects the app build

## Checklist

- [ ] CHANGELOG.md updated for user-facing changes
- [ ] Database changes include a migration under `prisma/migrations`
- [ ] No secrets, credentials or real customer data in the diff
- [ ] Infra changes (`infra/`) reviewed with a plan, not only a diff
