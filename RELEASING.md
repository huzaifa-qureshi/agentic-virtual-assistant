# Releasing

Releases are built by GitHub Actions from a version tag, so no personal token or local build is involved. Installed
desktop apps update themselves from the latest **published** (not draft, not pre-release) GitHub release.

## Steps

1. Make sure `master` is green in [Actions](../../actions).
2. Move the notes under **Unreleased** in [CHANGELOG.md](CHANGELOG.md) to a new version heading and commit that.
3. Bump the version, which also commits and creates the tag (`v0.4.0` here):

   ```powershell
   npm version 0.4.0 -m "chore: release v%s"
   git push --follow-tags
   ```

4. The **Release** workflow checks that the tag matches `package.json`, runs the type check, tests and build, then
   uploads to a **draft** release:
   - `PersonalVA-Setup-<version>.exe`, its `.blockmap`, and `latest.yml` (what installed apps read to update)
   - `PersonalVA-portable-<version>.exe`
   - `SHA256SUMS.txt`
5. Open the draft under [Releases](../../releases), paste the changelog notes, and click **Publish release**.
   Installed apps pick it up within about 4 hours, or straight away on their next start.

Updates only go to higher versions. To roll back, publish a new higher version with the fix.

## Trying a build before everyone gets it

- **Draft**: download the installer from the draft and test it. Nobody else sees a draft, and apps ignore it.
  [Windows Sandbox](https://learn.microsoft.com/windows/security/application-security/application-isolation/windows-sandbox/)
  is a quick way to see a clean first install.
- **Pre-release**: tick **Set as a pre-release** when publishing. People can download it from the releases page, but
  installed apps keep skipping it until you publish a normal release.

## Building by hand (fallback)

Create a fine-grained GitHub token with **Contents: read and write** on this repo, then:

```powershell
$env:GH_TOKEN = "<token>"
npm run release:win      # builds and uploads to a draft release for the version in package.json
```

## Code signing

Builds aren't signed yet, so Windows SmartScreen warns on first install. The plan is to apply to
[SignPath Foundation](https://signpath.org), which signs open-source projects for free. It requires the build to run on
CI (done), multi-factor authentication on GitHub, and a published code signing policy.
