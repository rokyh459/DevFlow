# Software Requirements Specification

## Functional requirements
- The user can create, edit, archive and delete projects and tasks.
- Independent tasks use a nullable project ID.
- Tasks support status, priority, due date, estimate and nested parent relationships.
- Dashboard metrics derive from persisted records.
- Kanban moves tasks between statuses.
- Backup exports a JSON snapshot; restore imports and validates it.
- GitHub data is optional and API credentials remain in user-controlled settings.

## Non-functional requirements
- Offline-first.
- Chrome MV3 compatible.
- IndexedDB persistence through Dexie.
- Responsive desktop and side-panel layouts.
- No team, organization or multi-user features.
