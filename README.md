# DevFlow

DevFlow is a local-first personal developer workspace built as a React Chrome MV3 extension.

## User guide

See the [DevFlow User Guide](./USER_GUIDE.md) for how the popup and full page work, what each menu does, current feature limitations, backup/restore instructions, and ways to report issues or contribute.

## Development

```powershell
npm install
npm run dev
npm run build
npm run build:extension
```

## Install in Chrome

1. Run `npm run build:extension`.
2. Open `chrome://extensions`.
3. Enable Developer mode.
4. Choose "Load unpacked".
5. Select the `dist-extension` folder.
