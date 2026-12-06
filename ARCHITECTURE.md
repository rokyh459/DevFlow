# Architecture

The application is a React/Vite SPA shared by the full dashboard and extension interfaces.

- `src/database`: Dexie schema and repositories.
- `src/features`: feature-oriented screens and components.
- `src/stores`: Zustand application state.
- `src/services`: backup, export and GitHub integration boundaries.
- `src/components`: reusable layout and UI primitives.
- `extension`: MV3 manifest and popup/side panel entry points.

The full dashboard and side panel use the same React application and IndexedDB database.
