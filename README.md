<div align="center">

<img src="./public/assets/bunki-mascot.png" width="88" height="88" alt="BUNKI Mascot" />

# Bunki

**Multi-Engine Image Search, Candidate Review & Concurrent Puppeteer Download Workbench**

Query five image sources at once, preview discovered candidate URLs before committing bandwidth, run multi-tab browser downloads with SHA-256 content deduplication or capture scrolled viewport snapshots, route traffic through per-platform NodeMaven sticky proxies, and track every session in local SQLite storage over Server-Sent Events (SSE).

![Node.js](https://img.shields.io/badge/node-20%2B-339933)
![Express](https://img.shields.io/badge/backend-Express_4-000000)
![SQLite](https://img.shields.io/badge/database-better--sqlite3-003B57)
![Puppeteer](https://img.shields.io/badge/automation-Puppeteer_24-40B5A4)
![Frontend](https://img.shields.io/badge/ui-Vanilla_JS_%2F_CSS-F7DF1E)
![License](https://img.shields.io/badge/license-MIT-blue)

[Highlights](#highlights) · [Pipeline](#pipeline) · [Engines & Modes](#engines-and-execution-modes) · [Storage & Schema](#sqlite-schema-and-file-storage) · [Workbench UI](#workbench-interface) · [Setup](#getting-started) · [API & SSE](#api-and-sse-reference) · [Diagnostics](#diagnostic-scripts)

</div>

---

## Highlights

Automated image collection breaks quickly when scrapers rely on static HTTP clients: sites guard URLs with dynamic scrolling, strict `Referer` rules, or wrapper domains, while naive scripts frequently save tiny placeholder pixels or duplicate images under different thumbnails.

**Bunki** pairs a Node.js + Puppeteer worker queue with an Express SSE API and persistent SQLite store (`data/dashboard.sqlite`):

* **Five Source Adapters**: Extracts and deduplicates candidate URLs across **Bing Images**, **DuckDuckGo**, **Pinterest** (auto-upgrading sized CDN paths to `/736x/`), **Unsplash**, and **Pixabay** — automatically or individually selected.
* **Three Real Execution Workflows**: Switch between **Review mode** (harvest and proxy-preview candidate images before choosing individual picks or bulk downloading), **Auto mode** (continuous concurrent download across up to `5` browser tabs per platform), and **Snapshots mode** (scroll-by-scroll viewport `.png` captures per engine).
* **Browser-Context Downloads & Content-Hash Dedup**: Routes downloads directly inside primed Puppeteer pages (`fetch` with explicit `Referer` or full `page.goto()` navigation for DuckDuckGo `external-content` links), enforces size and MIME guards (`1 KB – 15 MB`), retries failures with linear backoff, and rejects byte-identical images using SHA-256 digests.
* **NodeMaven Rotating Proxy Support**: Dynamically resolves credentials via `NODEMAVEN_API_KEY` (`/api/v2/base/users/me`) or manual `.env` credentials, rotates fresh 10-character sticky sessions (`-sid-`) per engine, and checks active egress IPs via `ipinfo.io/json`.
* **Durable SQLite WAL Store & Cancellation**: Persists jobs, candidate URLs, saved files, and activity log entries in `data/dashboard.sqlite` while clean `JobCancelledError` aborts close active browsers on demand without losing already saved images.

---

## Pipeline

```mermaid
flowchart TB
    UI["Bunki Web Workbench<br/>Query · Engines · Review / Auto / Snapshots · Local / Proxy"] --> API["POST /api/jobs<br/>Validate & Enqueue Job (pumpQueue max 3)"]
    API --> NET{Network Route}
    NET -->|Local IP| BR["Headless Chromium Pool<br/>Viewport 1400x900 · Web UA"]
    NET -->|Proxy Mode| NM["NodeMaven Session Manager<br/>API / Env Auth · Sticky -sid- · ipinfo.io"]
    NM --> BR
    BR --> COL["searchPlatform() Adapters<br/>Bing · DDG · Pinterest · Unsplash · Pixabay"]
    COL --> MODE{Job Mode}
    MODE -->|Review| REV["Store Candidates (awaiting_review)<br/>Proxy Preview & POST /api/jobs/:id/download"]
    MODE -->|Auto| DL["createPagePool (1-5 Workers)<br/>fetch / goto · 3x Retry · SHA-256 Dedup"]
    MODE -->|Snapshots| SNP["captureScrollSnapshots()<br/>Up to 10 PNG Panels / Platform"]
    REV --> DISK["storage/downloads/<jobId>/ + SQLite WAL"]
    DL --> DISK
    SNP --> DISK
    DISK --> SSE["Live SSE Stream (/api/jobs/:id/stream)<br/>Gallery · Queue & Files · Lightbox · Activity Log"]
```

### Execution Flow (`server/jobRunner.js` & `server/downloader.js`)

1. **Queue Management (`pumpQueue`)**: Incoming jobs validate query bounds (`2–200` chars) and requested limits (`1–100`), persist to SQLite with status `pending`, and execute up to `MAX_PARALLEL_JOBS` (`3`) concurrently via `enqueueJob()`.
2. **Candidate Harvest & Normalization (`collectCandidates`)**: Each enabled platform opens either a shared local Chromium session or an isolated per-platform NodeMaven proxy browser with verified egress IP telemetry. Extracted URLs strip sizing parameters (`w`, `h`, `width`, `height`, `size`, `thumb`, `thumbnail`) via `normalizeImageUrl()` to avoid duplicate thumbnails before batching.
3. **Browser-Context Verification (`downloadBatch`)**: Concurrent workers (`1–5` tabs from `createPagePool()`) prime the platform's referer domain, download via either in-page `fetch(..., { credentials: "omit" })` or full `page.goto()` response buffers, enforce `[1024 B, 15 MB]` size limits and `image/*` content types, and compute SHA-256 file hashes before writing `image-XXX-<hash8>.<ext>`.
4. **Selective Review Dispatch (`downloadSelected`)**: Jobs created in **Review** mode pause cleanly at `awaiting_review` with candidates indexed in `job_candidates`, serving live thumbnails over `/api/jobs/:jobId/candidates/:candidateId/preview` so users can save individual images or trigger `Download all pending`.
5. **Cancellation & Recovery (`createJobControl`)**: Cancelling a queued or active job calls `control.cancel()`, closing tracked Puppeteer instances immediately and recording partial progress under status `cancelled`.

---

## Engines and Execution Modes

### Supported Image Platforms (`server/platforms.js`)

| Platform ID | Search Endpoint Strategy | DOM Selector / Target Pattern | Transfer Method | Referer Primed |
|---|---|---|---|---|
| `bing` | `bing.com/images/search?q=...` | `a.iusc` (`m.murl` JSON metadata, fallback `img.mimg`) | `fetch` | `https://www.bing.com/` |
| `duckduckgo` | `duckduckgo.com/?q=...&iax=images&ia=images` | `img[src]` / `data-src` matching `external-content.duckduckgo.com/iu/` | `page.goto()` | `https://duckduckgo.com/` |
| `pinterest` | `pinterest.com/search/pins/?q=...` | `img[src*='pinimg.com']` (drops `60x60`, upgrades `/NxM/` to `/736x/`) | `fetch` | `https://www.pinterest.com/` |
| `unsplash` | `unsplash.com/s/photos/...` | `img` matching `images.unsplash.com/photo-` (skips avatars) | `fetch` | `https://unsplash.com/` |
| `pixabay` | `pixabay.com/images/search/.../` | `img` / `data-lazy` / `srcset` matching `cdn.pixabay.com/photo/` | `fetch` | `https://pixabay.com/` |

### Extraction Modes

| Mode | Request Flags | Output Behavior | Final Status Progression |
|---|---|---|---|
| **Review** *(default)* | `reviewMode: true`, `snapshotMode: false` | Collects `1–100` unique URLs without downloading binaries; enables inline preview + selective save | `pending` -> `running` -> `awaiting_review` -> `completed` / `partial` |
| **Auto** | `reviewMode: false`, `snapshotMode: false` | Runs Phase 1 search followed by Phase 2 concurrent downloads (`1–5` parallel workers) | `pending` -> `running` -> `completed` / `partial` / `failed` |
| **Snapshots** | `snapshotMode: true` | Scrolls each selected engine viewport (`88%` height step) capturing up to `10` PNG panels per site | `pending` -> `running` -> `completed` / `partial` / `failed` |

---

## SQLite Schema and File Storage

Bunki initializes four tables in `data/dashboard.sqlite` using WAL mode (`server/db.js`):

* `jobs` — Tracks `id`, `query`, `requested_count`, `status`, `sources`, `auto_mode`, `proxy_mode`, `parallel_downloads`, `snapshot_mode`, `review_mode`, counters (`found_count`, `success_count`, `failed_count`), `failure_reason`, and timestamps.
* `job_candidates` — Stores discovered URLs (`url`, `platform`, `referer`, `download_method`, `status`, `failure_reason`) for Review-mode preview and deferred batch saving.
* `downloaded_files` — Records saved artifacts (`filename`, `source_url`, `file_size`, `status`, `failure_reason`, `source_platform`, `file_kind` [`image` or `snapshot`]).
* `activity_logs` — Persists structured run events (`level`, `message`, `detail`, `created_at`) replayed onto SSE clients on connect.

Saved media files live under `storage/downloads/<jobId>/`:
* Downloaded images: `image-001-<sha256_8>.<ext>` (`.jpg`, `.png`, `.webp`, `.gif`, `.bmp`, `.avif`)
* Viewport captures: `snapshot-<platform>-01.png`, `snapshot-<platform>-02.png`, ...

---

## Workbench Interface

* **Sidebar Navigation & Top Controls**: Desktop rail (`248px`) and responsive mobile drawer (`<= 1024px`) switch cleanly across **Downloads**, **History**, and **Proxy & Settings**, paired with top-bar **Local / Proxy** route selection and **Light / Dark** theme switching (`[data-theme="light" | "dark"]` persisted in `localStorage`).
* **Direct Search & Configuration Bar**: Combines query input (`2–200` chars), **Review / Auto** mode switch, **Snapshots** toggle, `1–100` count slider + presets (`3`, `5`, `9`, `20`, `50`), **Auto all engines** switch with 5 platform toggles, and conditional **Parallel (`1–5`)** concurrency slider.
* **Live Workspace Tabs**:
  * **Gallery**: Responsive media cards with lightbox preview modal (`Esc` or backdrop close) and one-click external asset opening.
  * **Review Picks**: Live proxied candidate cards (`GET /api/jobs/:jobId/candidates/:candidateId/preview`) with single-click download/retry and **Download all pending**.
  * **Queue & Files**: Hairline-delimited file rows showing file type badge, extension/platform pill, byte size, HTTP/error status, and direct open links.
  * **Activity Log**: Dark ink monospace terminal (`#171826`) streaming real-time SSE events with clipboard copy support.
* **History & Proxy Inspector**: Searchable and status-filtered SQLite session history alongside live readouts for active NodeMaven auth mode, gateway endpoint, country target, and runtime limits.

---

## Getting Started

### Installation

```bash
git clone https://github.com/abhinavv-13/Bunki.git
cd Bunki
npm install
```

### Running the Application

```bash
# Start server on http://127.0.0.1:3939 (or HOST/PORT from .env)
npm start

# Development watch mode
npm run dev
```

### Environment Variables (`.env`)

Copy `.env.example` to `.env` to configure NodeMaven proxy authentication, server binding, or downloader concurrency limits:

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3939` | Express HTTP + SSE server port |
| `HOST` | `127.0.0.1` *(or `0.0.0.0` in `production`)* | HTTP bind address |
| `NODE_ENV` | — | Set `production` to trust proxy headers and bind `0.0.0.0` |
| `NODEMAVEN_API_KEY` | — | NodeMaven REST API key (`x-api-key`) resolving proxy credentials via `/api/v2/base/users/me` *(5 min cache)* |
| `NODEMAVEN_PROXY_USER` / `PASSWORD` | — | Manual NodeMaven proxy credentials *(bypasses `/users/me` API lookup)* |
| `NODEMAVEN_PROXY_HOST` / `PORT` / `PROTOCOL` | `gate.nodemaven.com` / `8080` / `http` | NodeMaven tunnel gateway host, port, and scheme |
| `NODEMAVEN_PROXY_FILTER` | `medium` | Appended `-filter-<value>` quality tier on proxy usernames |
| `NODEMAVEN_PROXY_COUNTRY` | — | Optional 2-letter ISO country code appended as `-country-<code>` |
| `NODEMAVEN_ROTATE_PER_PLATFORM` | `true` | Controls session rotation display metadata |
| `MAX_PARALLEL_JOBS` | `3` | Maximum concurrent queued extraction jobs (`server/config.js`) |
| `DEFAULT_DOWNLOAD_CONCURRENCY` | `3` | Default worker tabs per download batch |
| `MAX_DOWNLOAD_CONCURRENCY` | `5` | Upper bound for UI **Parallel** concurrency slider |
| `RETRY_COUNT` / `RETRY_BACKOFF_MS` | `3` / `1500` | Download retry attempts and linear backoff multiplier (`ms * attempt`) |
| `DOWNLOAD_TIMEOUT_MS` | `30000` | Per-image download abort timeout in milliseconds |
| `MAX_FILE_BYTES` | `15728640` *(15 MB)* | Maximum accepted image payload size |
| `HEADLESS` | `true` | Set `HEADLESS=false` to display Chromium windows locally |

---

## API and SSE Reference

### HTTP Endpoints (`server/index.js`)

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Returns server timestamp, `platforms` list, public proxy status, `maxParallelJobs`, and `maxDownloadConcurrency`. |
| `GET` | `/api/proxy/status` | Returns NodeMaven public configuration (`configured`, `authMode`, `host`, `port`, `filter`, `country`, docs links). |
| `POST` | `/api/jobs` | Validates `{ query, count, autoMode, proxyMode, parallelDownloads, snapshotMode, reviewMode, sources }`, queues job, returns `201`. |
| `POST` | `/api/jobs/:id/cancel` | Aborts a `pending` or `running` job gracefully and returns cancellation status. |
| `GET` | `/api/jobs` | Lists up to `100` most recent sessions ordered newest first. |
| `GET` | `/api/jobs/:id` | Returns full job record joined with `logs`, `files`, and `candidates`. |
| `GET` | `/api/jobs/:id/stream` | Opens an `EventSource` SSE stream, replays historical `logs` and current `status`, then emits live updates. |
| `GET` | `/api/jobs/:id/candidates` | Lists candidate URLs discovered for a Review-mode job. |
| `POST` | `/api/jobs/:id/download` | Triggers asynchronous Puppeteer downloads for `{ candidateIds: number[] }` picked from Review mode. |
| `GET` | `/api/jobs/:jobId/candidates/:candidateId/preview` | Fetches candidate image bytes server-side (with platform `Referer`, private cache `3600s`) for safe browser preview. |
| `GET` | `/api/files/:jobId/:filename` | Serves validated saved images or `.png` page snapshots from `storage/downloads/<jobId>/`. |

### SSE Events (`/api/jobs/:id/stream`)

Each message payload serializes JSON on `data:` lines with a `type` discriminator:

| `type` Field | Payload Data |
|---|---|
| `log` | Appended log row (`id`, `level`, `message`, `detail`, `created_at`) |
| `status` | Transitioned job status (`pending`, `running`) |
| `progress` | Incremental counts (`found_count`, `success_count`, `failed_count`) |
| `candidates` | Full candidate rows inserted into `job_candidates` after Review-mode discovery |
| `file` | Saved or failed file metadata emitted as each worker finishes an item or snapshot |
| `candidate` | Per-candidate review download status transition (`downloaded` or `failed` + `failure_reason`) |
| `done` | Terminal run state (`completed`, `partial`, `awaiting_review`, `cancelled`, `failed`), summary result, and `proxyReport` |

---

## Diagnostic Scripts

Standalone CLI tools in `scripts/` assist with verifying proxy egress and isolating platform selector behavior outside the web UI:

| Command | Script | Purpose |
|---|---|---|
| `npm run test:proxy` | [`scripts/test-proxy.js`](./scripts/test-proxy.js) | Resolves NodeMaven credentials, rotates a test session, and verifies tunnel IP via `ipinfo.io/json`. |
| `node scripts/diagnose-platforms.js [query]` | [`scripts/diagnose-platforms.js`](./scripts/diagnose-platforms.js) | Visits all 5 platforms headless, checks CAPTCHA/login signals, DOM selector counts, and sample fetch health. |
| `node scripts/diagnose-download-context.js` | [`scripts/diagnose-download-context.js`](./scripts/diagnose-download-context.js) | Compares in-tab vs. fresh-tab image `fetch()` behavior with `Referer` headers on Pinterest CDN assets. |

---

## Project Structure

```text
Bunki/
├── server/
│   ├── index.js                 # Express app, REST endpoints, SSE stream & static file server
│   ├── config.js                # Platform registry & numeric env configuration loader
│   ├── db.js                    # SQLite WAL schema (jobs, job_candidates, downloaded_files, activity_logs)
│   ├── browser.js               # Puppeteer launcher, proxy server flag & Chrome UA page setup
│   ├── jobControl.js            # Browser tracking, cancellation checks & concurrency mutex
│   ├── jobRunner.js             # Multi-job queue (pumpQueue), SSE broadcaster & candidate batch executor
│   ├── downloader.js            # Fetch/goto downloads, retries, MIME/size guards & SHA-256 dedup
│   ├── platforms.js             # Bing, DuckDuckGo, Pinterest, Unsplash & Pixabay URL/DOM extractors
│   ├── snapshots.js             # Incremental scrolled viewport PNG snapshot collector
│   └── nodemaven-proxy.js       # NodeMaven API auth, sticky -sid- builder & ipinfo.io verifier
├── public/
│   ├── assets/bunki-mascot.png  # BUNKI mascot emblem & favicon
│   ├── index.html               # Workbench layout, sidebar, configuration bar, tabs, history, settings & lightbox
│   ├── bunki-tokens.css         # Light & Dark design tokens, surface colors, typography & status pills
│   ├── styles.css               # Component layout, hairline tables, drawer & responsive rules
│   └── app.js                   # Dashboard controller, SSE client, Review picker, theme toggle & toasts
├── scripts/
│   ├── test-proxy.js            # NodeMaven tunnel verification helper
│   ├── diagnose-platforms.js    # Multi-platform DOM selector & anti-bot diagnostic tool
│   └── diagnose-download-context.js # Tab referer fetch diagnostic helper
├── data/                        # Local SQLite database files (gitignored)
├── storage/downloads/           # Downloaded images & snapshots per job ID (gitignored, keeps .gitkeep)
├── .env.example                 # Environment variable template
├── .gitignore
├── LICENSE
├── package.json
└── README.md
```

---

## Author

**Abhinav** ([@abhinavv-13](https://github.com/abhinavv-13))

## License

MIT. See [LICENSE](LICENSE).
