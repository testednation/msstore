<p align="left"><img src="public/pwa-512x512.png" width="96" alt="msstore icon"></p>

# Sideload — MS Store Package Downloader (msstore)

A direct Microsoft Store MSIX/APPX package downloader with URL sanitization,
a resumable persistent transfer queue, background downloads, and PWA
protocol integration.

## Features

- Search Microsoft Store packages and generate sanitized direct download
  links (`api/search.js`, `api/packages.js`, `api/download.js`)
- Transfer queue panel with persistent queue storage and notifications
- Bookmarklet and protocol-integration panels
- Offline cache panel and installable PWA

## Run

```sh
npm install
npm run dev
```

`npm run dev` starts the bundled server (`tsx server.ts`); `npm start` runs
it with Node.

## Build

```sh
npm run build
npm run preview
npm run lint
```

Built with React, TypeScript, Vite, and Tailwind CSS, with serverless API
routes in `api/` and a `vercel.json` rewrite config for Vercel deployment.

**Mirrors:** [GitHub](https://github.com/testednation/msstore) · [GitLab](https://gitlab.com/ibay770/msstore) · [GitFlic](https://gitflic.ru/project/ibay770/msstore)
