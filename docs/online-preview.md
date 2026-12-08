# Automatic online development preview

The existing production publishing workflow is unchanged. The preview
workflow still builds, validates and uploads a downloadable HTML artifact.
A separate dependent job mirrors that verified artifact to **only**
`StephenMyller/STCH-Preview`, branch `main`, directory `docs/`.
It does not use a production Pages deployment, and its own repository
token has read-only contents permission.

## One-time setup by repository owner

1. Create a public repository named **STCH-Preview**, initialized with a README
   and default branch `main`. Do not place other authored content in `docs/`.
2. Create a fine-grained personal access token with resource owner
   StephenMyller, **only** repository STCH-Preview selected, and repository
   Contents: Read and write (Metadata read is automatic). Choose a finite
   expiry. Do not select STCH---Interactive or all repositories.
3. In STCH---Interactive, Settings > Secrets and variables > Actions,
   add a repository secret named **PREVIEW_HOST_TOKEN**. Paste the token
   there directly; never put it in chat, source code, or a commit.
4. Trigger the preview workflow on feature/explorer-commentary (a new push
   or rerun of the latest preview workflow). The host job creates docs/.
5. In STCH-Preview, Settings > Pages, select Deploy from a branch,
   main, /docs, Save. The preview URL should then be
   https://stephenmyller.github.io/STCH-Preview/.

No credential is passed into the manuscript compilation job. The host job
runs only after all required checks succeed, and only for the repository's
named default development branch. During the branch rename, the old name
`feature/explorer-commentary` is also accepted if it is still the default.
Other feature branches may build downloadable artifacts but cannot overwrite
the online preview. Until the secret exists, online hosting is disabled and
the downloadable artifact remains available.

The source repository's `development` branch is the default branch for
Overleaf synchronization and ongoing work. `main` remains the publication
branch; merge validated development revisions into `main` deliberately.
Do not confuse the source repository's `main` with the preview hosting
repository's independent `main` branch.

The mirrored website is public, even though its HTML carries a noindex
directive. Each page has a discreet Development preview label. The source
revision is recorded in preview-version.txt. The uploaded local ZIP is
unchanged.

Publishing uses a normal, non-force push to the hosting repository's main
branch. GitHub Pages must be separately enabled for that repository; the
source workflow does not claim that a Pages deployment has completed merely
because the push succeeded. Revoke or rotate the fine-grained credential
when needed. Removing PREVIEW_HOST_TOKEN disables the automatic mirror.
