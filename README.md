# MacSweep

**A visual macOS storage cleaner for finding what is actually using your disk.**

MacSweep is a lightweight native Mac utility for reviewing caches, downloads, developer artifacts, simulator data, protected System Data, and large folders without relying on Terminal commands.

## Features

- **Overview dashboard** with a focused path to each storage task.
- **Quick Scan** for common cleanup locations such as Downloads, caches, npm, Homebrew, VS Code, Xcode, and simulator data.
- **Deep Scan** for large folders inside your user account.
- **System Data inspection** with clear protected-storage boundaries and Full Disk Access guidance.
- **Storage Balance** to copy selected files to an external HDD, verify the copy, and only then remove the originals.
- Cleanup moves selected items to **macOS Trash** instead of permanently deleting them.

## Safety model

MacSweep is designed for review-first cleanup:

- Scans are read-only.
- Nothing is removed automatically.
- Every cleanup or storage-balance action requires explicit confirmation.
- Protected credentials, keychains, and macOS boot volumes are never selectable.
- External-drive moves are verified by size before the source is removed.

## Download

Download the latest **MacSweep `.dmg`** from the [Releases](../../releases) page. The current build targets Apple Silicon (`arm64`); Intel support is configured for future universal releases.

On first launch, macOS may ask for permission to inspect protected folders. Open **System Settings → Privacy & Security → Full Disk Access**, enable MacSweep, then return to the app.

## Development

```bash
npm install
npm start
```

Build a macOS installer:

```bash
npm run build
```

## Project status

MacSweep is an early public release. Please report reproducible issues with your macOS version, Mac architecture, scan type, and the relevant app log message. Do not include API keys, personal files, or private paths in reports.

This app is separate from Open Higgsfield and has no dependency on that project.
