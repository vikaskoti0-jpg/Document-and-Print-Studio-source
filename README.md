# Document & Print Studio

A local-first React and Vite application for document scans, passport photo sheets, PDF/image conversion, and browser printing.

## Run locally

```sh
npm install
npm run dev
```

Create a production build with `npm run build`.

## Windows desktop installer

Run `npm run installer:win` on Windows. The NSIS setup executable is written to `release/`. To test the desktop shell during development, start `npm run dev` in one terminal and `npm run desktop` in another.

The Electron shell can read the system printer list through Electron's supported API. Printing still opens the browser/operating-system print dialog so the user confirms the printer and print options.

## Publish on GitHub

The included GitHub Actions workflows publish the website to GitHub Pages on pushes to `main` and build a Windows installer release when a `v*` tag is pushed.

1. Create a **public** GitHub repository and push this project to its `main` branch.
2. In the repository, open **Settings → Pages** and set the source to **GitHub Actions**. The Pages workflow will then publish the site at `https://YOUR-USERNAME.github.io/YOUR-REPOSITORY/`.
3. To publish the installer, push a version tag, for example `git tag v1.0.0` followed by `git push origin v1.0.0`. After the Windows release workflow finishes, find the installer under the repository's **Releases** page.

After the HTTPS website is live, open it in Chrome or Edge and use the **Install app** button or the browser menu's **Install this site as an app** option. The app shell and static assets are cached for later offline launches; document files remain in memory and are not saved to the service-worker cache.

## Privacy and printing

Images and PDFs are processed in the browser. The app does not upload documents or require an account; recent files are held in memory for the current tab session. The print center opens a standard browser print dialog. Printer discovery, printer status, duplex controls, and silent printing are not available to ordinary websites and remain under browser/operating-system control.

## Current processing notes

- Document edge detection is a local contrast-based crop estimate. Rotate and crop controls allow manual correction; this is not a full perspective/deskew scanner.
- Passport output includes crop positioning, browser-native face detection where supported, a local flat-background color estimate, and 300 DPI A4, 4 × 6 inch, A5, and Letter photo sheets with preset or custom copy counts. The lightweight background estimate can affect fine hair/clothing edges, so review output before printing.
- PDF to image rendering uses PDF.js; PDF creation, merging, splitting, and ID-card arrangements use pdf-lib.
- Uploads are limited to 20 MB per file and accepted formats are JPG, PNG, WebP, and PDF (photo maker accepts images only).
