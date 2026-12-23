# Handoff: DevFlow for Android

Stopped on 23 December 2026, during the setup of phase 1. **No mobile code is written yet.** There is no `mobile/` folder.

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

Three tabs at the bottom: **Overview** (opens first), **Routine**, **Notifications**. Workspace and settings at the top.

**Settings → Background:** run in the background on or off; check every 15 min, 30 min, 1 h, 3 h or 6 h; "Keep running" (every 5 minutes, with Android's permanent notification); only on Wi-Fi; time of the last check; a button to the phone's battery and autostart settings. With it off, routine and due reminders still ring.

## State

**Git.** The routine work is committed; `mobile-app` starts from it. Its contents passed the type check, and 597 of 598 unit tests. The one failure was the size limit of the agent tool list; the raised limit (66,000) was then added to the commit, and the tests weren't run again after that.

**Not committed, and not part of this work:** the skills feature, the GitHub settings pages, the helper package, and the built folders (`dist`, `dist-extension`). They are still in the working folder. Files such as `src/app/App.tsx` and `src/core/agent/tools.ts` show as changed because only their skills lines were left out.

**Tools on the development computer** (all in `~/Android`; `. ~/Android/env.sh` sets the paths):

| Tool | State |
|---|---|
| Java 21, platform-tools, platform 36, build-tools 35.0.0 and 36.0.0 | Installed |
| Rust's four Android targets | Installed |
| NDK 29.0.14206865 | **Missing.** The download was stopped halfway |
| Emulator | Not wanted. A real phone is needed, and none was connected |

That network's own copy of `dl.google.com` doesn't answer, so files come from another Google address:

```sh
cd ~/Android/dl
IP=$(getent ahostsv4 www.google.com | awk 'NR==1{print $1}')
curl -f -C - --resolve dl.google.com:443:$IP -O https://dl.google.com/android/repository/android-ndk-r29-linux.zip
echo "87e2bb7e9be5d6a1c6cdf5ec40dd4e0c6d07c30b  android-ndk-r29-linux.zip" | sha1sum -c
mkdir -p ~/Android/Sdk/ndk && unzip -q android-ndk-r29-linux.zip -d x && mv x/android-ndk-r29 ~/Android/Sdk/ndk/29.0.14206865
```

Don't rerun `~/Android/get.sh`: it would unpack over what is there. Gradle also needs `dl.google.com`; `env.sh` points Java at `~/Android/hosts` for that, which is **untested**. The new `sdkmanager` ignores that file. If the addresses in it get old, make it again.

## Design worked out, not built

**One idea carries it:** the desktop app has a hidden `background` window that plays the service worker. On Android a second, hidden WebView does the same, in the same process and on the same origin.

- **Hidden WebView.** Kotlin makes it with the application context and loads `https://tauri.localhost/background.html` from the APK's assets (`shouldInterceptRequest`). Same origin should mean the same IndexedDB and BroadcastChannel as the page. It lives while the app is open, and for each background run. **This is the riskiest part: prove it first, on the phone, with the app closed.** Fallback: check GitHub and Google in Rust, and sync only when the app opens.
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

1. Finish the NDK, then run `npx tauri android init` in a new `mobile/src-tauri` (`app.devflow.mobile`) and build an empty APK.
2. Connect the phone with USB debugging on.
3. Prove the hidden WebView before writing any screen.

Before each screen, load the `ui-design` skill. Reuse the looks DevFlow has: invented ones were turned down for the week and month views.
