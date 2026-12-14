# Security policy

## Reporting a problem

Please report security problems **privately**, not in a public issue: open the repo's **Security** tab and choose
**Report a vulnerability**. Include what you found, how to reproduce it, and what an attacker could do with it.

This is a small project maintained in spare time. You can expect a reply within about a week, and a fix in the next
release for anything confirmed.

## Supported versions

Only the latest release gets fixes. The desktop app updates itself, so most people are on it.

## What's in scope

Personal VA runs a small web server on your computer that the app and coding agents talk to. It can open folders, VS
Code and terminals, so the important boundaries are:

- **Other websites** you visit must not be able to reach the local runtime (`127.0.0.1:4777`) and make it read your
  data, change it, or start programs.
- **Content inside a workspace** (task text, docs, links, files on a project canvas) must not be able to run code in the
  app.
- **Coding agents** using the MCP server must not be able to read or write outside the workspace folder or run commands.

Out of scope: anything that needs someone to already control your Windows account, and modified builds that didn't come
from this repo's releases.
