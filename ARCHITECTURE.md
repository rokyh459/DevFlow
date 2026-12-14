# Architecture

One React/Vite app serves the full tab and the side panel; the popup and the background service worker are
separate entries of the same build. All of them share one IndexedDB database (Dexie, `devflow-v2`).

```
src/core/model      zod schemas: the single source of truth for records, action inputs, tool and file schemas
src/core/actions    the action registry: every write (UI, ⌘K, agents, popup, context menu) goes through
                    execute(name, input) → validation, roles, activity log, agent run log, undo
src/core/query.ts   reads shared by the UI and agents
src/core/sync       files.ts (record ⇄ file, git blob sha), merge.ts (3-way field merge),
                    engine.ts (pull → merge → push in one commit), repoDocs.ts (AGENTS.md, JSON Schemas),
                    runner.ts (one sync at a time, in the worker), connect.ts
src/core/github     the GitHub REST client the engine depends on (an interface, faked in tests)
src/core/agent      window.devflow, the shared tool list (tools.ts) for MCP and WebMCP
src/background      service worker: sync triggers (debounce, alarms, startup), context menus, notifications,
                    focus alarm, and the MCP bridge (mcpBridge.ts)
packages/devflow-chrome-mcp   the npm package: MCP server, native-messaging helper, installer
src/database        Dexie schema and the one-time migration from the v0.1 database (int ids → ULIDs)
src/ui              design tokens (tokens.css) and shared components
src/app             shell, router (hash), command palette, form dialog, hooks
src/features/*      one folder per area: today, tasks, projects, bugs, roadmap, notes, time, reports,
                    activity, settings, comments
src/popup           toolbar popup: capture, tabs (today, inbox, projects, code, notes) and detail screens
```

## Design system

Everything visual comes from `src/ui/tokens.css`: colour, type (Outfit for the UI, IBM Plex Mono for code), spacing, radii, shadows and motion. Neither theme has hard-coded colours anywhere else. The look is a dark frame holding a rounded stage. The frame is dark in both themes, the accent is violet, and the primary action is the inverted colour. Every component, in every state, is on the **Design system** page (`#/design`, also linked from Settings → Appearance).

Components live in `src/ui/` and are exported from `src/ui/index.tsx`:

| Component | Notes |
|---|---|
| `Button`, `IconButton`, `ButtonLink` | Variants primary, accent, secondary, ghost and danger; sizes s, m and l. Pressing shrinks the button and springs it back, with a ripple from the pointer; keyboard presses look the same. `loading` sets `aria-busy`. An `IconButton` has a required label, which is also its tooltip. |
| `Modal`, `ConfirmModal` | A native `<dialog>` opened with `showModal()`. Focus is trapped and goes back to where it came from on close. Escape and a backdrop click close it unless `dismissible={false}`. The page behind can't scroll. Initial focus goes to `initialFocus`, then `[autofocus]`, then the first field. Popovers inside a modal are portalled into it, so they stay above it in the top layer. |
| `Dropdown` (`Select`) | An ARIA combobox and listbox using `aria-activedescendant`. Search appears automatically for long lists; it ignores accents, ranks matches and highlights them. It supports groups, picking several values, typeahead, Home/End/PageUp/PageDown, and announces the result count. It flips and resizes to fit the viewport. |
| `Menu` | The WAI-ARIA menu-button pattern, with keyboard navigation and typeahead. |
| `Tooltip` | Shows on hover after a delay and on keyboard focus. The next tooltip opens instantly while one is "warm". You can hover the tooltip itself, and Escape dismisses it (WCAG 1.4.13). It adds `aria-describedby`, or is a label-only tooltip for icon buttons. |
| `Card`, `CardHeader`, `CardBody`, `CardFooter`, `StatCard` | Variants default, raised, feature, sunk and outline. Give `href` to a header and the whole card is clickable through a single link. |
| Fields | `Field` wires up the label, hint, error, `aria-describedby` and `aria-invalid`. Field types: `Input`, `PasswordField`, `SearchField`, `NumberField` (a spinbutton), `DateField`, `TextArea` (grows with its content, optional counter), `Checkbox`, `CheckboxGroup`, `RadioGroup` (a list or cards), `Switch`, `Slider`, `FileField`, `TagInput`, `ColorField` and `Segmented`. |
| `ScrollArea` | Panes scroll with glass-scroll's overlay bar, and shadows appear on any edge with more content beyond it. `<GlassScroll scope="all">` in `main.tsx` styles every other scrollbar. Small leaf scrollers (code blocks, textareas, tab strips, menus) get CSS scroll-driven edge shades. |

Motion uses `--ease-out` for things that arrive, `--ease-spring` for presses, and `--dur-1` to `--dur-4`. `prefers-reduced-motion` turns animation off, but the scroll shades stay.

**Sidebar.** You can collapse it to an icon rail with the edge button or `[`. You can resize it by dragging the edge or with the arrow keys on the separator; dragging it below about 150px collapses it. Its width and collapsed state are saved in `localStorage` (`devflow-sidebar`) and applied by `public/theme-init.js` before the first paint, so a reload never jumps. The active item is a notch joined to the stage. `e2e/design.spec.ts` covers the sidebar, modal, dropdown and tooltip behaviour.

## Data and sync

- Records have ULID ids (no collisions across devices), `createdBy/updatedBy` (GitHub logins), `via`
  (`ui | agent | repo | system`) and `deletedAt` (Trash; nothing is hard-deleted by the app).
- The data repo holds one file per record (`tasks/<id>.json`, `notes/<id>.md` with front-matter), plus
  `devflow.json`, `members.json`, `activity/YYYY-MM.jsonl`, `schema/` and `AGENTS.md`.
- The engine compares git blob shas of local files, the remote tree and the last synced base, so an
  unchanged sync costs one request. Changed remote files are fetched, validated and 3-way merged per field;
  the result is pushed as one commit, retrying if the branch moved.
- The GitHub token is stored in `chrome.storage.local` on the device and never synced.

## Roles

`members.json` maps GitHub logins to viewer / member / admin. A workspace with no members is a solo
workspace (you are admin). Roles are enforced by the action layer; GitHub write access is the hard boundary.

## Agents over MCP

```
agent ──stdio MCP──▶ devflow-mcp (server) ──~/.devflow/bridge.sock──▶ helper ──native messaging──▶ service worker
```

- `npx devflow-chrome-mcp install` writes a native-messaging manifest (`com.devflow.mcp`) for each Chromium
  browser, allowing only DevFlow's extension id. It also registers the `devflow` server with Claude Code.
- The service worker calls `connectNative` at startup and on every sync alarm. Chrome starts the helper, which
  listens on a socket in `~/.devflow` (mode 0700). MCP servers started by agents connect to that socket. Several
  agents can share one helper.
- `tools/list` and `tools/call` are relayed to the worker and answered from `agentTools()`. That is the same
  list WebMCP uses: one tool per action plus reads (`overview`, `query`, `get`, `code_issues`, …). Calls run
  through `execute(…, {via: 'agent'})`, so roles, approval, the agent run log and undo all apply.
- The worker writes the bridge state to `chrome.storage.local` (`devflow_mcp`), and Settings → AI agents reads
  it from there.
- While the port is open, Chrome keeps the worker alive. Replies over 1 MB, which is Chrome's limit, come back
  as an error asking for less.
- `tools.ts` must not import `api.ts` at runtime. `toolSchema` and `describeTools` live in `describe.ts`, because
  an import cycle there stops the worker from starting.
