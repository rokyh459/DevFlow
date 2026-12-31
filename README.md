<div align="center">

<img src="packages/ui/src/logo/logo.svg" width="96" alt="">

# DevFlow

**Plan your projects around their GitHub repos, with your AI agents.**

A Chrome extension that holds a project's roadmap, tasks, notes and docs, and moves the tasks along as branches and pull requests come in. Everything is backed up to a private repo on your own GitHub account, and an agent can do whatever you can.

![Chrome MV3](https://img.shields.io/badge/Chrome-MV3-1a1b26?style=for-the-badge&logo=googlechrome&logoColor=6b8fe0&labelColor=292e42) ![TypeScript 5](https://img.shields.io/badge/TypeScript-5-1a1b26?style=for-the-badge&logo=typescript&logoColor=6b8fe0&labelColor=292e42) ![React 18](https://img.shields.io/badge/React-18-1a1b26?style=for-the-badge&logo=react&logoColor=7dcfff&labelColor=292e42) ![MCP ready](https://img.shields.io/badge/MCP-ready-1a1b26?style=for-the-badge&logo=modelcontextprotocol&logoColor=bb9af7&labelColor=292e42) ![Version 0.3.0](https://img.shields.io/badge/version-0.3.0-6b8fe0?style=for-the-badge&labelColor=292e42)

[**Features**](#features) &nbsp;·&nbsp; [**Screenshots**](#screenshots) &nbsp;·&nbsp; [**Getting started**](#getting-started) &nbsp;·&nbsp; [**How it works**](#how-it-works) &nbsp;·&nbsp; [**Development**](#development)

</div>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Features</h3>
<p align="center">One place for the plan, the work and the repo.</p>

<table>
  <tr>
    <td width="33%" align="center" valign="top"><b>Roadmaps</b><br><sub>Phases hold milestones, milestones hold tasks, and progress adds itself up from the finished work.</sub></td>
    <td width="33%" align="center" valign="top"><b>Tasks that know more</b><br><sub>Subtasks, dependencies, sizes, acceptance lists and notes, in a list or on a board.</sub></td>
    <td width="33%" align="center" valign="top"><b>Follows GitHub</b><br><sub>A branch, a pull request or a merge that names a task moves that task to its next status.</sub></td>
  </tr>
  <tr>
    <td width="33%" align="center" valign="top"><b>Repo at a glance</b><br><sub>Issues, pull requests, checks, commits, branches and the README sit in the project.</sub></td>
    <td width="33%" align="center" valign="top"><b>Docs in Markdown</b><br><sub>Plans and specs in one clean reader, with callouts, steps, diagrams and the live roadmap.</sub></td>
    <td width="33%" align="center" valign="top"><b>Automatic backup</b><br><sub>Every change lands as a readable file in a private repo, and comes back on a new computer.</sub></td>
  </tr>
  <tr>
    <td width="33%" align="center" valign="top"><b>Built for agents</b><br><sub>Claude Code, Codex or any MCP client can plan, work on tasks and write the docs.</sub></td>
    <td width="33%" align="center" valign="top"><b>Asks first</b><br><sub>An agent shows you the exact change before anything happens in a project’s repo.</sub></td>
    <td width="33%" align="center" valign="top"><b>Handoffs</b><br><sub>An agent leaves what is done and what is next, and the next session picks it up from there.</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Screenshots</h3>
<p align="center">A project from its plan to its pull requests, in light and dark.</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/roadmap.png" alt="Roadmap"></td>
    <td width="50%"><img src="docs/screenshots/overview.png" alt="Overview"></td>
  </tr>
  <tr>
    <td align="center"><b>Roadmap</b><br><sub>Phases side by side, with the milestone you are working towards on top.</sub></td>
    <td align="center"><b>Overview</b><br><sub>Where the project stands, what is next and what its repo is waiting for.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/task-dark.png" alt="Task"></td>
    <td width="50%"><img src="docs/screenshots/github-dark.png" alt="GitHub"></td>
  </tr>
  <tr>
    <td align="center"><b>Task</b><br><sub>Status, dependencies, links and acceptance list, beside the list it came from.</sub></td>
    <td align="center"><b>GitHub</b><br><sub>Read, comment on and merge a pull request without leaving the project.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/doc.png" alt="Docs"></td>
    <td width="50%"><img src="docs/screenshots/approvals.png" alt="Approvals"></td>
  </tr>
  <tr>
    <td align="center"><b>Docs</b><br><sub>Diagrams, callouts and the live roadmap, always in the same layout.</sub></td>
    <td align="center"><b>Approvals</b><br><sub>The whole change, word for word, before an agent may make it.</sub></td>
  </tr>
  <tr>
    <td width="50%" align="center"><img src="docs/screenshots/popup.png" width="300" alt="Toolbar popup"></td>
    <td width="50%" align="center"><img src="docs/screenshots/popup-dark.png" width="300" alt="Toolbar popup, dark"></td>
  </tr>
  <tr>
    <td align="center"><b>Toolbar popup</b><br><sub>The whole app from any page: the dashboard, your tasks and projects, every page a menu away.</sub></td>
    <td align="center"><b>Toolbar popup, dark</b><br><sub>The same popup after dark.</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Getting started</h3>
<p align="center">Build it, load it, sign in.</p>

> [!NOTE]
> Needs Node 18+, Chrome 116+ and a GitHub account. Signing in creates a private repo called `devflow-backup` on that account.

```sh
git clone https://github.com/rokyh459/DevFlow.git
cd DevFlow
npm install
npm ci --prefix packages/devflow-chrome-mcp    # the build carries the helper
npm ci --prefix packages/code-map              # and what reads a project’s code
npm run build:extension    # then chrome://extensions, Developer mode, Load unpacked, build/extension/
npm run mcp:install        # connects your AI agents
```

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Usage</h3>
<p align="center">From an idea to a merged pull request. The <a href="USER_GUIDE.md">user guide</a> has the rest.</p>

<table>
  <tr>
    <td width="25%" align="center" valign="top"><b>1 &nbsp;·&nbsp; Make a project</b><br><sub>Pick one of your repos, create a new one, or start without and connect it later.</sub></td>
    <td width="25%" align="center" valign="top"><b>2 &nbsp;·&nbsp; Plan it</b><br><sub>Add phases, milestones and tasks, or ask your agent to plan it in DevFlow.</sub></td>
    <td width="25%" align="center" valign="top"><b>3 &nbsp;·&nbsp; Work</b><br><sub>Start a task and name its key, like <code>DF-12</code>, in the branch or pull request.</sub></td>
    <td width="25%" align="center" valign="top"><b>4 &nbsp;·&nbsp; Merge</b><br><sub>The task finishes itself, and the milestone moves on with it.</sub></td>
  </tr>
</table>

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">How it works</h3>
<p align="center">Everything happens in the browser; GitHub holds the copy.</p>

```mermaid
flowchart LR
  P[You] --> D[DevFlow in Chrome]
  A[AI agent] -->|MCP| D
  D <-->|every 15 min| B[(devflow-backup)]
  D <-->|issues, PRs, commits| R[(Your project repos)]
```

<table>
  <tr>
    <td width="33%" align="center" valign="top"><b>Local first</b><br><sub>Records live in the browser’s own database, so it opens at once and works offline.</sub></td>
    <td width="33%" align="center" valign="top"><b>Two-way backup</b><br><sub>Edits from two computers merge field by field, and a real clash waits for your choice.</sub></td>
    <td width="33%" align="center" valign="top"><b>One gate</b><br><sub>Agents reach a project’s repo through a request that you allow, for once or for an hour.</sub></td>
  </tr>
</table>

> [!WARNING]
> The gate covers DevFlow's own tools. An agent that can run `git` or `gh` itself, or that controls your browser, doesn't go through it.

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Configuration</h3>
<p align="center">Nothing to set for normal use; a fork can sign in through its own GitHub app.</p>

```sh
VITE_GITHUB_CLIENT_ID=Ov23xxxx    # optional, at build time: your own GitHub OAuth app with "Enable Device Flow" ticked
```

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">Development</h3>
<p align="center">The commands, and where things are. <a href="AGENTS.md">AGENTS.md</a> has the rules.</p>

```sh
npm run dev                # hot reload, as a second extension: load build/extension-dev/
npm run typecheck          # types
npm test                   # unit tests, against a fake GitHub
npm run test:e2e           # the extension in Chromium, with the real MCP helper
npm run test:mcp           # the helper's own tests
npm run build:extension    # build into build/extension/
```

```
apps/                    what one platform adds
  extension/  desktop/   the Chrome extension, the desktop app (Tauri)
  mobile/                the Android app (Tauri)
packages/                what the apps are made of
  core/                  model, actions, sync, docs format, agent tools
  ui/                    design tokens and shared components
  backend/               where everything is kept: one line picks it
  kit/                   what screens share: layout, forms, editor, files
  modules/               what can be turned off, a folder for each
  worker/                the background: checks, approvals, agents
  app/                   the shell, its pages and the popup
  code-map/  devflow-chrome-mcp/    the code map and the MCP helper, on their own
contracts/               the API, for a server in any language
tests/                   browser tests; unit tests are in each package
docs/                    building for Android
site/                    the website people download it from
scripts/                 builds, checks, and what they share
build/                   what every build makes, never in git
```

<p align="center"><img src="docs/readme/divider.svg" width="100%" height="48" alt=""></p>

<h3 align="center">DevFlow</h3>
<p align="center"><a href="#devflow">Back to top</a> &nbsp;·&nbsp; <a href="USER_GUIDE.md">User guide</a> &nbsp;·&nbsp; <a href="https://github.com/rokyh459/DevFlow/issues">Report an issue</a></p>
<p align="center"><sub>Made by <a href="https://github.com/rokyh459">rokyh459</a></sub></p>
