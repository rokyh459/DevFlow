/*
 * Every stylesheet of the app, loaded before the first paint. A feature's styles used to come with its code, later:
 * a part used elsewhere first (the quick add, a row, the windows) was drawn unstyled and then jumped into place, and
 * the picture of a page shown while it loads (snapshot.ts) did the same. They are small and local; only the drawing
 * editor's (Excalidraw's own, 145 KB) still comes with it, as nothing shows before it is there.
 */
import '../ui/ui.css'
import '../ui/table.css'
import '../ui/windows.css'
import '../ui/art.css'
import '../ui/calendar.css'
import './shell.css'
import './features.css'
import '../features/account/account.css'
import '../features/docs/drawing/drawing.css'
import '../features/docs/editor/menus.css'
import '../features/folders/folders.css'
import '../features/github/github.css'
import '../features/github/actions.css'
import '../features/github/code.css'
import '../features/github/diff.css'
import '../features/github/insights.css'
import '../features/google/google.css'
import '../features/handoffs/handoffs.css'
import '../features/notes/notes.css'
import '../features/notes/note-text.css'
import '../features/notes/note-tasks.css'
import '../features/notifications/notifications.css'
import '../features/onboarding/signin.css'
import '../features/roadmap/roadmap.css'
import '../features/routine/routine.css'
import '../features/search/search.css'
import '../features/skills/skills.css'
import '../features/tasks/detail.css'
