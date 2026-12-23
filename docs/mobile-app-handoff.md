# Handoff: DevFlow for Android

As of 23 December 2026: **phases 1 to 4 are built, and phase 6 except a real phone. A signed release APK exists.** Google sign-in and background settings (phase 5) are left.

## Decided

| Topic | Decision |
|---|---|
| Phone | Android first. The test phone is a Xiaomi, Oppo, Vivo, Realme or OnePlus: strict about background apps |
| Stack | Tauri 2 with the existing React and TypeScript code, plus our own Kotlin code |
| For what | Notifications, overview and routine. Nothing else in the first version |
| Routine | View and tick off. Making and changing routines stays on the computer |
| Notifications | Routine reminders, due tasks, GitHub, Google |
| Overview | Today, projects, needs attention, activity charts |
| Background | The person sets how often the phone checks, and whether it runs in the background at all |

Defaults not objected to: an APK built here (not Google Play), all workspaces, the same look in both themes, Google asked only for Calendar and Gmail, no server.

Left out for now: creating or editing tasks and notes, docs, Drive, databases, agents, approvals, widget, sharing, fingerprint lock.

## Screens

Three tabs in a bar that floats at the bottom: **Overview** (opens first), **Routine**, **Notifications**. Workspace and settings at the top.

**The frame** (since 23 December 2026): every page has a dark blue top, the same in both themes, and its content on a sheet with round corners. Overview and Routine have one big number there, over a drawing (`src/app/PhoneHero.tsx`; colours `--hero-*` and `--nav-*` in `tokens.css`). Overview shows **To do**, **GitHub** or **Progress**; Routine shows **Habits**, **Plan**, **Week** or **Month**.

**The calendar** (Week and Month of Routine, `src/features/routine/PhoneDates.tsx`): days on top, what is on them as a list below. Picking a day stays there; the list's heading opens the day; a swipe turns the page. A ring is the share of habits done, a dot is something that isn't there every time. The desktop keeps the grid in `Dates.tsx`.

**The start:** Android's start screen (`values-v31/themes.xml`; `drawable/start.xml` before Android 12), then the same mark moving in on the page (`#splash`, `mobile/web/main.ts`). `hero` in `values/colors.xml` must stay the same colour as `--hero`.

**Settings → Background:** run in the background on or off; check every 15 min, 30 min, 1 h, 3 h or 6 h; "Keep running" (every 5 minutes, with Android's permanent notification); only on Wi-Fi; time of the last check; a button to the phone's battery and autostart settings. With it off, routine and due reminders still ring.

## State

**Works, on an emulator with Android 16, in the shrunk release build:** signing in with a token, the first restore, syncing, checking off habits and tasks, reading projects and tasks, the plan to look at. With the app's process gone: the background check (about 1.4 s), reminders at their minute, their Done button, and the alarm after a restart. A tap opens the page; several notifications fold into one that opens the list.

**Not tried yet**
- The new frame and start screen in an APK: only in Chromium (`browser.mjs`). The status bar takes the dark top's colour and the navigation bar the page's (`MainActivity.colourBars`).
- A real phone, and how its maker's battery rules treat the checks. Reminders don't need the checks, only the alarm.
- Signing in with a GitHub code all the way to the end.

**Where things are**

| Place | What |
|---|---|
| `mobile/web/` | `chrome.ts` stands in for `chrome.*`, `native.ts` talks to Kotlin, `background.ts` is the short service worker |
| `mobile/src-tauri/gen/android/app/src/main/java/app/devflow/mobile/` | `Bridge` (commands), `Store` (encrypted storage), `Background` (hidden WebView), `SyncWorker` (WorkManager), `Notify`, `Reminders` (alarms), `Phone` (what Android allows) |
| `core/notify/ahead.ts`, `mobile/web/reminders.ts` | What will be told in the coming 7 days, and handing it to Android |
| `TaskReading.tsx`, `features/projects/Reading.tsx`, `settings/ThisPhone.tsx` | Pages only the phone has |
| `src/app/Phone.tsx`, `src/app/PhoneHero.tsx`, `mobile/web/mobile.css` | The tabs, header, dark top and touch sizes. `onPhone()` in `src/app/surface.ts` hides editing |
| `src/platform/parts.ts` | What the desktop's and the phone's `chrome` share |
| `src/background/backups.ts`, `each.ts` | Backup timing, shared by the extension and the phone |
| `mobile/test/` | `background.mjs` proves the hidden WebView; `github.ts` with `screens.mjs` and `sync.mjs` test the screens and syncing; `reminders.mjs` the alarms (it moves the emulator's clock); `back.mjs` the Back button; `browser.mjs` pictures every screen in Chromium in under a minute, with a stand-in for Android, and reports what is too small to tap or too wide |

**Known gaps:** no Google, so no events or mail. GitHub notifications come with the checks. A sound of the person's own isn't played; Android's is.

**Building.** `. ~/Android/env.sh`, then `npm run mobile:build`: a signed APK for 64 and 32 bit phones in `mobile/src-tauri/gen/android/app/build/outputs/apk/universal/release/`. The key and its password are in `~/Android/signing/`, outside the repo. **Keep a copy:** without it an update can't be installed over the app. For the tests: `DEVFLOW_TESTABLE=1`, `VITE_GITHUB_API` and `VITE_GITHUB_WEB` (both `http://127.0.0.1:4599`), `VITE_GITHUB_CLIENT_ID=e2e` and `npx tauri android build --apk --target x86_64` in `mobile/`. Test that release build, not only a debug one: shrinking removed constructors WorkManager needs (`proguard-rules.pro`).

**Tools** are in `~/Android` on the development computer: Java 21, SDK platforms 36 and 37, build-tools 35 and 36, NDK 29.0.14206865, and an emulator named `devflow`. The emulator was added because no phone was connected; delete `Sdk/emulator`, `Sdk/system-images` and `~/.android/avd` to be rid of it.

**Two things to know when changing it.** Tauri's page files are inside its Rust library, so the hidden WebView has a second copy from the APK's assets. And `BuildTask.kt` calls `npx tauri`, not `npm run`, which would find the desktop app.

## Design

**One idea carries it:** the desktop app has a hidden `background` window that plays the service worker. On Android a second, hidden WebView does the same, in the same process and on the same origin.

- **Hidden WebView.** Kotlin makes it with the application context and loads `https://tauri.localhost/background.html` from the APK's assets (`shouldInterceptRequest`). Same origin should mean the same IndexedDB and BroadcastChannel as the page. It lives while the app is open, and for each background run. **Proven on an emulator; still to be seen on a phone with strict battery rules.** Fallback: check GitHub and Google in Rust, and sync only when the app opens.
- **Why it can work.** wry pauses only its own WebView (`mWebView.onPause()`), and doesn't call `pauseTimers()`, which would stop all of them.
- **Bridge.** `WebViewCompat.addWebMessageListener`, limited to the app's origin, in both WebViews. For the page, add it in `MainActivity.onWebViewCreate`: wry calls that before it loads the address. No separate Tauri plugin is needed; the Kotlin can live in `mobile/src-tauri/gen/android`.
- **Kotlin side:** encrypted storage, notifications with buttons, alarms, a restart receiver, WorkManager, the keep-running service (type `specialUse`), Google sign-in, and requests to `github.com/login`, which has no CORS.
- **`mobile/web/chrome.ts`** stands in for `chrome.*`, as `desktop/web/chrome.ts` does; move the shared pieces to one file.
- **`mobile/web/background.ts`** is a short version of `src/background/index.ts`. That file does its work when imported, so it can't be reused as it is. No agents, databases, calendar writing or task automation.

**Reminders**
- The app works out the coming 7 days and gives Android the list. Kotlin keeps it, arms only the next exact alarm, and arms again after each one and after a restart.
- `routineNotices`, `streakNotice`, `reviewNotices` and `dueNotices` take the time as input, so the list can come from running them at each coming moment.
- Ask `decide()` in `core/notify/gate.ts` for each moment, so quiet hours count.
- Give each reminder its notification id when it is planned. When it has rung, `notify()` adds the row with that id without a second popup; this needs an `id` and an "already shown" field on `NotifyInput`. The existing click and button handlers then work.
- On the phone, `checkNotifications` leaves out the routine and due sources, or they would come twice.

**Google.** Android's `AuthorizationClient` gives a token without a server and renews silently. The stand-in for `launchWebAuthFlow` can turn its answer into the address `core/google/auth.ts` expects, so that file stays as it is. It needs an Android client in the Google Cloud project, with the package name and the signing key's SHA-1.

**Screens to reuse:** `Today`, `Dates`, `HabitRow`, `RunPage`, `NotificationsPage`, `SignIn`, and the cards in `src/features/home`. They already work at narrow widths. Add a `phone` surface in `src/app/surface.ts` to hide editing. Write new: the shell with tabs, overview, project and task reading, settings.

**Shared code to change:** `refreshRepo` in `core/github/automation.ts` needs a way to read without moving tasks; the calculations in `Home.tsx` move into a hook.

## Phases

1. Base and proof: tools, `mobile/`, storage, GitHub sign-in, sync, and the hidden WebView with the app closed
2. Routine: day, week, month, ticking off, guided run
3. Reminders: alarms, buttons, restart
4. Overview, with project and task reading
5. News: background settings, GitHub, Google
6. Finish: signed APK, icon, first-start screens, battery check, guides

## Next steps

1. Use it on a real phone for some days: do the checks run (Settings, On this phone, Last background sync), do reminders come?
2. Google: an Android client in the Google Cloud project with this package name and the signing key's SHA-1, then `AuthorizationClient`.
3. How often it checks, as a setting.

Before each screen, load the `ui-design` skill. Reuse the looks DevFlow has: invented ones were turned down for the week and month views.
