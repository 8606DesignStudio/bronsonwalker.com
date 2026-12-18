# Deploying

Pushing to `main` uploads the site to the web server by itself
(`.github/workflows/deploy.yml`). It uploads only the files that changed since
the last successful deploy, never deletes anything on the server, and skips
`.github/`, `docs/`, `scripts/` and `assets/unused/`.

It needs three repository secrets (Settings > Secrets and variables > Actions):
`DEPLOY_HOST`, `DEPLOY_USER` and `DEPLOY_KEY` (the private half of an SSH key the
server accepts; best a key made just for this).

If a deploy fails, fix the cause and press "Re-run all jobs" on it in the Actions
tab; it carries on from the last successful deploy. To upload from a particular
commit, use "Run workflow" and put that commit in the `since` box.

The manual scp steps in `touchmap.md` still work too.
