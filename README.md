# API Image Feed

Chrome extension that shows an image updated every 5 seconds from an API endpoint.

## Features

- Polls an API every 5 seconds while the popup is open
- Displays the latest image in the popup
- Supports JSON responses or direct image responses

## Configure the API

Update the API URL in `popup.js` and the host permission in `manifest.json`:

- `popup.js` → `API_URL` (currently `https://cataas.com/cat/gif`)
- `manifest.json` → `host_permissions` (currently `https://cataas.com/*`)

The endpoint can return:

- JSON with one of these fields: `imageUrl`, `url`, `image`, `data`, `src`
- Direct image response (`Content-Type: image/*`) — the current endpoint returns `image/gif`
- Plain text containing the image URL or a data URL

## Install (unpacked)

1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this project folder

## Usage

1. Click the extension icon
2. The image refreshes every 5 seconds while the popup stays open

## Project structure

- `manifest.json` — Extension metadata and permissions
- `popup.html` / `popup.js` — UI and logic
- `service_worker.js` — Background worker (install log)
- `icons/` — Extension icons
