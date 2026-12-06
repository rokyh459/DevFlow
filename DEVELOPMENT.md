# Development Log

## Completed
- Project structure and architecture documentation.
- IndexedDB-backed React MVP shell.
- Dashboard, project, task, Kanban, notes, bugs, time and backup foundations.
- Chrome MV3 package build and popup/side-panel entry points.
- Fixed MV3 popup JavaScript by externalizing `popup.js`.
- Added side-panel opening with the current Chrome window ID.
- Added multiple local workspaces with active-workspace data filtering.
- Added popup overview metrics and workspace quick task capture.
- Expanded the popup to 720x580 with workspace switching, direct task creation/completion,
  project overview, project creation, navigation and quick access actions.
- Updated the popup to 800x600, made sidebar navigation stay within the popup,
  and added a collapsible sidebar. The full dashboard opens only from explicit links.
- Fixed the IndexedDB version mismatch that left the popup blank.
- The popup now opens the existing database without forcing an older version and safely adds missing stores.
- Popup starts with the sidebar collapsed and the collapse control anchored at the lower-left.

## Pending
- Full GitHub API synchronization.
- Advanced automation and cloud sync.

## Known issues
- GitHub integration requires credentials and network access.
