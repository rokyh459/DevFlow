# The Android app

`apps/mobile`: built and working on an emulator with Android 16. **Not tried on a real phone.**

## Building

```sh
. ~/Android/env.sh && npm run mobile:build
```

The signed APK is in `apps/mobile/src-tauri/gen/android/app/build/outputs/apk/universal/release/`. The key and its password are in
`~/Android/signing/`, outside the repo. **Keep a copy:** without it no update can be installed over the app.

**Testing:** build with `DEVFLOW_TESTABLE=1`, `VITE_GITHUB_API` and `VITE_GITHUB_WEB` (both `http://127.0.0.1:4599`) and
`VITE_GITHUB_CLIENT_ID=e2e`, by `npx tauri android build --apk --target x86_64` in `apps/mobile/`. Test that release build, not only a debug
one: shrinking has broken it before. The scripts are in `apps/mobile/test/`; `browser.mjs` pictures every screen in Chromium in under a
minute. The emulator is named `devflow`.

**Two traps:** Tauri keeps the page's files inside its Rust library, so the hidden web view has a second copy, from the APK's assets. And
`hero` in `values/colors.xml` has to stay the colour of `--hero` in `tokens.css`, or the start flashes.

## Still open

- [ ] Use it on a real phone for some days. Xiaomi, Oppo, Vivo, Realme and OnePlus are strict about background apps: do the checks run
  (Settings → On this phone → Last background sync), do reminders come?
- [ ] Sign in with a GitHub code to the end.
- [ ] "Only on Wi-Fi", on a phone that goes from Wi-Fi to mobile data.
- [ ] The new frame and start screen in an APK: seen only in Chromium.
- [ ] "About to start" of an event is sure only with **Keep running**. Planning it ahead, like reminders, would solve that.

## Google sign-in

Google knows the app by its package name and signing key. Until it does, the app says "Google isn't set up in this app yet".
Only the owner can do this:

1. Get the SHA-1 (the password is in `~/Android/signing/devflow.properties`):
   `. ~/Android/env.sh; keytool -list -v -keystore ~/Android/signing/devflow.jks | grep SHA1`
2. Open <https://console.cloud.google.com/auth/clients>, in the project of the extension's client (its ID starts with `879500178318`).
3. **Create client**, type **Android**, package name `app.devflow.mobile`, and the SHA-1. Copy its client ID.
4. Check that **Data access** has `calendar.events`, `calendar.calendarlist.readonly` and `gmail.modify`, that the Calendar and Gmail APIs are
   on, and that the Google account is under **Audience → Test users**.
5. Put `VITE_GOOGLE_ANDROID_CLIENT_ID=….apps.googleusercontent.com` in `.env` in the repo's root. Build, and install over the old app.
6. On the phone: Settings → Google → **Connect**. A new client can take some minutes to work.

A debug build is signed with another key (`~/.android/debug.keystore`), so it needs a client of its own.
