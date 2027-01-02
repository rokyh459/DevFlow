# devflow-chrome-mcp

Connects AI agents (Claude Code, Codex, Cursor, VS Code, Claude Desktop, any MCP client) to the
**DevFlow** Chrome extension. Once it's set up, your agent gets DevFlow's tools: it can plan a
roadmap, take the next task, log progress, hand off to the next session, and write notes and docs. Changes show up in
DevFlow instantly and can be undone from **Activity**. Before anything changes in a project's GitHub repo, DevFlow asks
the person in front of the browser.

No remote debugging and no open ports: Chrome starts a small helper through
[native messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging),
and agents talk to it through a local socket that only your user can open.

## Set up

Needs Node.js 18 or later and DevFlow installed in Chrome.

```sh
npx devflow-chrome-mcp install
```

1. DevFlow connects by itself within a minute while Chrome is open. To connect at once, choose **Check again**
   in **DevFlow → Settings → AI agents**.
2. Restart your agent.

**DevFlow → Settings → AI agents** shows *Connected* while an agent is using it. That page also shows the
install command with your extension's id filled in. You need the id when DevFlow can't be found
automatically, for example when it's loaded unpacked from somewhere unusual:

```sh
npx devflow-chrome-mcp install --extension-id <id from chrome://extensions>
```

`install` does four things:

- copies the helper to `~/.devflow/app`;
- registers it with every Chromium browser it finds (Chrome, Chrome Beta/Dev, Chromium, Brave, Edge, Vivaldi);
- adds a `devflow` MCP server and the DevFlow skill (`~/.claude/skills/devflow`) to Claude Code if the `claude` CLI is
  installed;
- adds the skill to Codex (`~/.codex/skills/devflow`) if it is installed.

A skill of that name that you made yourself is left alone.

Run it once: DevFlow's build carries the helper too, and the installed one takes over a newer copy by itself when Chrome
starts it, and brings the skill up to date with it.

For other agents it prints the line to add. For example:

```json
"devflow": { "command": "node", "args": ["~/.devflow/app/bin/devflow-mcp.js"] }
```

## Commands

| Command | What it does |
|---|---|
| `devflow-mcp install [--extension-id <id>]… [--dir <NativeMessagingHosts dir>]… [--no-claude] [--no-codex]` | Set up, as above. `--no-claude` and `--no-codex` leave that agent alone. |
| `devflow-mcp status` | Shows what's installed and whether DevFlow is connected right now. |
| `devflow-mcp uninstall` | Removes the helper, the browser registrations, the Claude Code entry and the skills. |
| `devflow-mcp` | The MCP server (stdio). Agents run this; you don't need to. |

## How it works

```
agent ──stdio MCP──▶ devflow-mcp ──local socket──▶ helper ──native messaging──▶ DevFlow (service worker)
```

- **The helper** is started by Chrome when DevFlow connects to `com.devflow.mcp`, and it stops when Chrome
  closes. Its socket is `~/.devflow/bridge.sock` (a named pipe on Windows).
- **Tool calls run in DevFlow's service worker**, so no DevFlow tab has to be open. Each one is recorded as an
  agent action under the agent's name, with the same checks and undo as anything else.
- **If Chrome isn't running**, the server still starts and lists the last known tools. Calls explain what to do,
  and it reconnects on its own when Chrome starts.
- **Logs** go to `~/.devflow/host.log`. Set `DEVFLOW_HOME` to use another folder.

## Troubleshooting

- **Tools say "DevFlow is not reachable".** Run `npx devflow-chrome-mcp status`. Check that Chrome is open with
  DevFlow enabled. After installing, DevFlow connects within a minute, or at once with **Check again** in Settings.
- **Settings says "Not set up" after installing.** The extension id probably didn't match. Copy the command
  from Settings, which includes the id, and choose **Check again**.
