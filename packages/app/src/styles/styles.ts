/*
 * Every stylesheet of the app, loaded before the first paint. A feature's styles used to come with its code, later:
 * a part used elsewhere first (the quick add, a row, the windows) was drawn unstyled and then jumped into place, and
 * the picture of a page shown while it loads (snapshot.ts) did the same. They are small and local; only the drawing
 * editor's (Excalidraw's own, 145 KB) still comes with it, as nothing shows before it is there.
 */
import '@devflow/ui/ui.css'
import '@devflow/ui/table.css'
import '@devflow/ui/windows.css'
import '@devflow/ui/art.css'
import '@devflow/ui/calendar.css'
import './shell.css'
import './features.css'
import '@devflow/kit/editor/drawing/drawing.css'
import '@devflow/kit/editor/menus.css'
import '@devflow/kit/folders/folders.css'
import '@devflow/kit/code/code.css'
import '@devflow/kit/code/diff.css'
import '@devflow/kit/layout/heatmap.css'
import '@devflow/kit/google/google.css'
import '@devflow/kit/tasks/day-tasks.css'
import '@devflow/kit/notes/handoffs.css'
import '@devflow/kit/notes/notes.css'
import '@devflow/kit/notes/note-text.css'
import '@devflow/kit/notes/note-tasks.css'
import '../pages/notifications/notifications.css'
import '../backend/shared/signin.css'
import '@devflow/modules/roadmap/ui/roadmap.css'
import '@devflow/modules/system/styles'
import '../pages/search/search.css'
import '@devflow/kit/layout/detail.css'
