/** The GitHub repo, from package.json "repository" at build time, so a fork's build links to the fork. */
export const REPO_URL = __VA_REPO_URL__;
/** Where people get the desktop app (installer + portable exe are attached to GitHub releases). */
export const DOWNLOAD_URL = `${REPO_URL}/releases/latest`;
