# Wardrobe

**Your clothes, on a cork board.** A local web app that keeps a catalogue of everything you own (and everything you're thinking of buying), cuts each piece out like a magazine clipping, and lets you build outfits by pinning them on a board. It suggests outfits, tells you whether a new item actually fits your wardrobe, and can generate a photo of you wearing the outfit.

Everything runs on your own computer. Your photos never leave it unless you choose an online AI engine.

![The app: wardrobe on the left, an outfit pinned on the cork board on the right](docs/images/hero.jpg)

<p align="center"><img src="docs/images/cork-board-demo.gif" alt="Building an outfit: picking items, dragging, rotating and resizing pieces, zooming and tidying up" width="820"></p>

> The screenshots use the illustrated demo wardrobe in [`docs/demo-wardrobe/`](docs/demo-wardrobe/). You can load the same images to try the app before you photograph your own clothes.

## Contents

- [What it does](#what-it-does)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Using the app](#using-the-app)
- [AI engines and settings](#ai-engines-and-settings)
- [How the cut-outs work](#how-the-cut-outs-work)
- [Architecture](#architecture)
- [Privacy](#privacy)
- [Troubleshooting](#troubleshooting)
- [Credits and licences](#credits-and-licences)

## What it does

| | |
|---|---|
| **Add clothes your way** | Drop images, click to choose, paste with ⌘V, or paste a shop link (the app reads the product image, name, brand and price). |
| **Owned vs. considering** | Every item is either in **My wardrobe** or in **Considering** (thinking of buying), with its shop link and price. |
| **Auto-tagging** | Category, colours, pattern, material, style, formality and seasons, by rules or by an AI of your choice. You can correct anything. |
| **Magazine cut-outs** | Each garment is cut out of its photo (even when a model is wearing it) and given an uneven paper border. |
| **Cork board** | Pin the pieces of an outfit and your face on a cork board: drag, resize, rotate, zoom and pan. |
| **Outfit ideas** | Outfits built from what you own, for an occasion and a season, or around one item. |
| **Does it fit?** | For something you're thinking of buying: how many good outfits it makes with what you already own. |
| **Dress me** | A generated photo of you wearing the outfit (optional, needs an image-capable AI). |

## How it works

```mermaid
flowchart LR
    subgraph add["1 · Add"]
        A1["Drop / choose / paste<br/>an image"]
        A2["Paste a<br/>shop link"]
    end
    subgraph prep["2 · Prepare (automatic)"]
        T["Auto-tag<br/>category, colours, material…"]
        C["Cut out the garment<br/>+ paper border<br/>(in the background)"]
    end
    subgraph use["3 · Use"]
        B["Cork board<br/>build outfits by hand"]
        I["Outfit ideas"]
        F["Does it fit?<br/>for items you're considering"]
        D["Dress me<br/>generated photo"]
    end
    A1 --> T
    A2 -->|"reads image, name,<br/>brand, price"| T
    T --> C
    C --> B
    T --> I
    T --> F
    B --> D
```

1. **Add** an item. It lands in *My wardrobe* or *Considering*, depending on the **Add to** switch.
2. The app **tags** it and starts **cutting it out** in the background, so the cut-out is ready by the time you use it.
3. **Use** it: pin it on the cork board, get outfit ideas, check whether a new item fits, or generate a photo of you wearing an outfit.

## Quick start

**You need:** macOS, Linux or Windows with [Node.js](https://nodejs.org) 20.9 or newer.

```bash
git clone https://github.com/<your-username>/wardrobe.git
cd wardrobe
npm install
cp .env.example .env     # optional: only needed for AI engines
npm start
```

Open **http://localhost:3000**.

- **Try it with the demo wardrobe:** drag the images from `docs/demo-wardrobe/` into the drop box. Use `me.jpg` as **My photo**.
- **No AI needed to start:** with *Stylist = Rules (no AI)* and *Try-on = Preview only*, everything works offline except **Dress me**.
- **First cut-outs:** the cut-out models (about 140 MB) download from Hugging Face the first time they are needed, then the app works offline.

## Using the app

### 1. Add clothes

![Add to switch, drop box, shop link field and the "Where can you buy it?" bar](docs/images/add-items.jpg)

- **Pick a destination first.** **Add to → My wardrobe** for things you own, **Considering** for things you're thinking of buying. The drop box always shows where new items will go.
- **Images:** drop them on the box, click it to choose files (several at once), or press **⌘V** anywhere to paste a copied image or screenshot. Dragging an image straight from a shop page works too.
- **Shop link:** paste a product page URL in the field below and press **Add link**. Some shops block automated requests (error 403 or 429). If that happens, drag the product image in instead.
- **Considering items** ask **"Where can you buy it?"**. Paste the shop link and the app fills in the name, brand and price from the page. If you dragged the image from a product grid, the link is often filled in for you.
- **Missing material:** if the material couldn't be detected, the message offers **Set material**.

### 2. Build outfits on the cork board

Click items on the left to put them on the board. One item per slot: picking a second pair of shoes replaces the first. A dress replaces top and bottoms. Socks and accessories can be combined.

<p align="center"><img src="docs/images/cork-board.jpg" alt="A selected piece with its resize and rotate handles" width="440"> <img src="docs/images/office-board.jpg" alt="An office outfit on the cork board" width="440"></p>

| To | Do this |
|---|---|
| Move a piece | Drag it |
| Resize / rotate | Click it, then drag the **corner handle** / the **top handle** (hold **Shift** to snap to 15°) |
| Zoom | **⌘ + scroll**, trackpad pinch, or **−** / **+** in the bottom-right bar |
| Pan | Drag empty cork, or scroll |
| Fit the whole board | Click the **zoom %** |
| Start over | **Tidy up** puts every piece back in its starting place |
| Keyboard (selected piece) | Arrows nudge (Shift = more) · `[` `]` rotate · `-` `=` resize · **Delete** removes it from the outfit · **Esc** deselects |

Each item remembers where you put it, in this browser. A piece shows its photo with "cutting out…" until its cut-out is ready.

### 3. Your photo and face

- **My photo** (or **Paste photo**, or drop an image on the board) sets a full-body photo of you. It's used by **Dress me**.
- **Set face** opens your photo. Drag a square around your face and it becomes the head on the cork board, cut out like the clothes.

<p align="center"><img src="docs/images/set-face.jpg" alt="Set face dialog: drag a square around your face" width="300"> <img src="docs/images/edit-item.jpg" alt="Edit dialog with status, shop link, title, category, colours, material and more" width="300"></p>

### 4. Edit an item

Hover a card for its buttons:

- **✦** outfit ideas built around this item
- **⇄** move it between My wardrobe and Considering
- **↗** open its shop page (when it has a link)
- **✎** edit: status, shop link, title, category, colours, material, pattern, style, formality, seasons. **Re-tag with AI** and **Redo cut-out** are here too.
- **✕** delete

### 5. Outfit ideas

![Outfit ideas with a match score and the reason for each outfit](docs/images/outfit-ideas.jpg)

Choose an occasion and a season and press **Suggest outfits**. Each idea shows a match score and why the pieces work together. Click one to put it on the board. **✦** on an item gives ideas that include it.

### 6. Does it fit? (for things you're considering)

![Does it fit? A verdict and the outfits the new sweater makes with the current wardrobe](docs/images/does-it-fit.jpg)

On a **Considering** card, press **Does it fit?** You get a verdict, the outfits the new item makes with what you already own, and warnings about near-duplicates and missing pieces. **Shop ↗** opens the product page. **✓ Bought** moves the item into your wardrobe.

### 7. Saved outfits

![Saved outfits](docs/images/saved.jpg)

**Save outfit** stores what's on the board under a name. Click a saved outfit to load it again; ✕ deletes it.

### 8. Dress me

Pick a **Try-on** engine (top right) and press **Dress me**. The **Photo** tab shows a generated picture of you wearing the selected items. Images are cached per combination, so repeating an outfit is free. With *Preview only*, it shows your photo next to the garments instead.

### 9. Logs

**Logs** (top right) shows what the app and the AI tools did, with timings and full error messages. **Copy** puts them on the clipboard for a bug report. They're also printed in the Terminal and saved in `data/logs/app.log`.

## AI engines and settings

Choose engines in the header: **Stylist** does tagging, outfit ideas and *Does it fit?*; **Try-on** makes the *Dress me* photo. Any AI failure falls back to the rules and shows why. You can mix them, for example Claude (subscription) as stylist with Gemini (API key) for try-on.

```mermaid
flowchart TD
    Q{"What do you have?"}
    Q -->|"Nothing, or you want<br/>everything offline"| R["Stylist: Rules or Ollama<br/>Try-on: Preview only"]
    Q -->|"A Claude Pro / Max plan"| C["Stylist: Claude (subscription)"]
    Q -->|"A Google AI Pro / Ultra plan"| G["Stylist: Gemini (subscription)<br/>Try-on: Gemini (subscription, experimental)"]
    Q -->|"An API key"| K["Stylist: Claude or Gemini (API key)<br/>Try-on: Gemini (API key)"]
```

| Engine | What you need | Notes |
|---|---|---|
| **Rules** | Nothing | Colour and category rules. Offline and instant. |
| **Claude (subscription)** | [Claude Code](https://code.claude.com/docs/en/overview) installed and logged in (`claude` once in Terminal) | Runs `claude -p` with your Pro/Max plan; no API key. Counts towards your plan's limits. Set `CLAUDE_CLI_MODEL=haiku` or `sonnet` to use less. |
| **Gemini (subscription)** | Antigravity CLI installed and signed in (`agy` once in Terminal) | For Google AI Pro / Ultra plans; runs `agy -p` with your Google login. Antigravity replaced Gemini CLI for these plans. Try-on through it is experimental and plan image limits are low. |
| **Claude (API key)** | `ANTHROPIC_API_KEY` | Pay per use. |
| **Gemini (API key)** | `GEMINI_API_KEY` | Pay per use; also the most reliable **Dress me** engine. |
| **Ollama** | [Ollama](https://ollama.com) running locally | Stylist uses a vision model (default `qwen2.5vl:7b`). Try-on needs a model that accepts reference images and returns an image. Model names are set in ⚙. |

### `.env` settings

All optional. Copy `.env.example` to `.env` and fill in what you use, then restart.

| Variable | Default | What it does |
|---|---|---|
| `PORT` | `3000` | Port for http://localhost |
| `GEMINI_API_KEY` | | Gemini API key (stylist and try-on) |
| `GEMINI_IMAGE_MODEL` | `gemini-2.5-flash-image` | Gemini model for try-on images |
| `GEMINI_TEXT_MODEL` | `gemini-2.5-flash` | Gemini model for the stylist |
| `ANTHROPIC_API_KEY` | | Claude API key |
| `CLAUDE_MODEL` | `claude-sonnet-4-5` | Claude API model |
| `CLAUDE_BIN` | `claude` | Path to Claude Code if `claude` isn't on your PATH (`which claude`) |
| `CLAUDE_CLI_MODEL` | *(your default)* | `haiku`, `sonnet` or `opus` for Claude (subscription) |
| `AGY_BIN` | `agy` | Path to Antigravity CLI (`which agy`) |
| `AGY_MODEL` | *(your default)* | Model slug from `agy models` |
| `AGY_TRYON_TIMEOUT` | `600` | Seconds allowed for one try-on image via Antigravity |
| `AGY_SKIP_PERMISSIONS` | | `1` lets Antigravity approve all its own actions, shell commands included. Only use it if it keeps failing with permission errors. |
| `OLLAMA_HOST` | `http://127.0.0.1:11434` | Ollama server |
| `OLLAMA_VISION_MODEL` | `qwen2.5vl:7b` | Ollama model for the stylist (also settable in ⚙) |
| `OLLAMA_IMAGE_MODEL` | | Ollama model for try-on (also settable in ⚙) |
| `CUTOUT_ENGINE` | *(AI)* | `simple` skips the AI cut-out models and uses the plain-backdrop method only |

## How the cut-outs work

```mermaid
flowchart TD
    P["Item photo"] --> BG["BiRefNet-lite<br/>removes the background"]
    BG --> SEG["SegFormer-clothes<br/>finds garments and body parts"]
    SEG --> Q{"Is someone<br/>wearing it?"}
    Q -- yes --> W["Keep only this garment<br/>(no arms, face, other clothes)"]
    Q -- no --> N["Keep the object,<br/>trim stray bits like hooks"]
    W --> CL["Drop small specks"]
    N --> CL
    CL --> ST["Paper border with a scissor wobble<br/>→ cork board piece"]
    BG -. "model unavailable" .-> SIMPLE["Simple method:<br/>flood-fill a plain backdrop"]
    SIMPLE -. "busy background" .-> FRAME["Photo in a paper frame"]
    SIMPLE --> ST
```

- **Two models** run on your computer through [Transformers.js](https://huggingface.co/docs/transformers.js), with no account and no API:
  - [BiRefNet-lite](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) removes any background.
  - [SegFormer-b2-clothes](https://huggingface.co/Xenova/segformer_b2_clothes) labels each garment and body part, so a pair of jeans worn by a model comes out without the shirt, hands and shoes.
- **Speed:** about 3–5 seconds per item on a recent laptop. That's why it happens in the background: when you add an item, when the app starts, and after you change an item's category.
- **Cache:** results are saved in `data/cutouts/`. If a cut-out looks wrong, use **✎ → Redo cut-out**, or fix the category first (it decides which garment is kept).

## Architecture

```mermaid
flowchart LR
    subgraph browser["Browser · public/"]
        UI["index.html · app.js · style.css<br/>wardrobe grid, cork board, dialogs"]
    end
    subgraph server["Node.js server · server/ (127.0.0.1 only)"]
        API["index.js<br/>REST API"]
        SC["scrape.js<br/>shop pages"]
        TG["tagging.js · matcher.js<br/>tags, outfit ideas, Does it fit?"]
        CO["cutout.js · segment.js<br/>cut-outs, paper border"]
        TR["tryon.js · board.js<br/>Dress me"]
        LLM["llm.js<br/>AI engines"]
    end
    subgraph disk["data/ (git-ignored)"]
        DB[("wardrobe.db<br/>SQLite")]
        FILES["images · cutouts · models<br/>me · tryon · logs"]
    end
    subgraph ext["Optional AI engines"]
        CLI["Claude Code · Antigravity CLI"]
        APIS["Gemini API · Anthropic API"]
        OL["Ollama"]
    end
    UI <-->|"JSON + images"| API
    API --> SC & TG & CO & TR
    TG --> LLM
    TR --> LLM
    LLM --> CLI & APIS & OL
    API <--> DB
    CO <--> FILES
    TR <--> FILES
```

<details>
<summary><strong>Project layout</strong></summary>

```
wardrobe/
├── public/            browser app (no build step)
│   ├── index.html
│   ├── app.js         UI, cork board, dialogs
│   └── style.css
├── server/
│   ├── index.js       Express routes, start-up pre-cutting
│   ├── db.js          SQLite tables and migrations
│   ├── scrape.js      shop links: image, name, brand, price; colour detection
│   ├── tagging.js     auto-tagging (rules or AI)
│   ├── taxonomy.js    categories, slots, materials
│   ├── matcher.js     outfit ideas and "Does it fit?"
│   ├── cutout.js      cut-out cache, simple method, paper border, face piece
│   ├── segment.js     AI cut-outs (BiRefNet-lite + SegFormer-clothes)
│   ├── tryon.js       Dress me engines
│   ├── board.js       outfit board image sent to image generators
│   ├── llm.js         Claude / Gemini / Ollama / CLI calls
│   ├── log.js         data/logs/app.log
│   └── config.js      .env settings
├── docs/              README images and the demo wardrobe
└── data/              created at runtime, git-ignored: your database, photos, cut-outs, models, logs
```
</details>

<details>
<summary><strong>API endpoints</strong></summary>

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/status` | Engines, options, season, whether a photo/face is set |
| PUT | `/api/settings` | Change engines and Ollama models |
| GET | `/api/items` | All items |
| POST | `/api/items/import` | Add from a shop link `{ url, owned }` |
| POST | `/api/items/upload` | Add from an image (multipart `image`, `owned`, `title`, `url`) |
| PATCH | `/api/items/:id` | Edit tags, status, link, material… |
| POST | `/api/items/:id/link` | Attach a shop link and read name, brand, price |
| POST | `/api/items/:id/retag` | Re-tag with the current stylist |
| DELETE | `/api/items/:id` | Delete an item |
| GET / POST | `/api/me` | Your photo |
| GET / POST / DELETE | `/api/me/face` | Face crop (`?style=sticker` for the cut-out piece) |
| GET / DELETE | `/api/cutout/:id` | Item cut-out (`?style=sticker` for the board piece) / redo it |
| POST | `/api/suggest` | Outfit ideas `{ pinnedIds, season, occasion }` |
| POST | `/api/evaluate` | Does it fit? `{ itemId, season }` |
| POST | `/api/tryon` | Dress me `{ itemIds }` |
| GET / POST / DELETE | `/api/outfits` | Saved outfits |
| GET | `/api/logs` | Last log lines |
</details>

## Privacy

- **Local only:** the server listens on `127.0.0.1`, so only your computer can open it.
- **Your data stays out of git:** `data/` holds your database, photos, face crop, cut-outs and logs, and is listed in `.gitignore` together with `.env`.
- **What goes online:**
  - With **Rules** and **Preview only**, nothing leaves your computer after the one-time model download.
  - With an AI engine, the images and text involved in that request go to that provider: Anthropic (Claude), Google (Gemini, Antigravity), or your own Ollama server.
  - Adding by shop link visits that shop's page.

## Troubleshooting

<details>
<summary><strong>A shop link fails with 403 or 429</strong></summary>

The shop blocks automated requests. Right-click the product image → *Copy Image* and press ⌘V in the app, or drag the image into the drop box. Then paste the link when asked.
</details>

<details>
<summary><strong>A cut-out looks wrong</strong></summary>

Check the item's category first (✎). It decides which garment is kept when someone is wearing it. Then use **Redo cut-out**. **Logs** shows what the cut-out step decided for each item.
</details>

<details>
<summary><strong>The board shows "cutting out…" for a long time</strong></summary>

The first time, the two models (about 140 MB) download. After that each item takes a few seconds and is cached. Items are pre-cut in the background when they're added and when the app starts. Set `CUTOUT_ENGINE=simple` to skip the AI; this only works well on product photos with plain backgrounds.
</details>

<details>
<summary><strong>Claude (subscription) or Gemini (subscription) says "not found"</strong></summary>

Run `which claude` or `which agy` in Terminal and put the path in `.env` as `CLAUDE_BIN` / `AGY_BIN`. Make sure you have logged in once by running `claude` or `agy` on its own.
</details>

<details>
<summary><strong>Dress me through Gemini (subscription) fails</strong></summary>

This one is experimental. Antigravity's image tool accepts at most 3 reference images, so the app sends your photo plus one outfit board, and Google's image service sometimes returns HTTP 500. Try again later, or use **Gemini (API key)**. **Logs** shows Antigravity's full reply.
</details>

<details>
<summary><strong><code>npm install</code> fails on better-sqlite3 or onnxruntime</strong></summary>

These have native parts built for your system. Use Node.js 20.9 or newer, and run `npm install` on the machine that will run the app, not in a container or VM that shares the folder.
</details>

## Credits and licences

- **Cut-out models:**
  - [BiRefNet-lite](https://huggingface.co/onnx-community/BiRefNet_lite-ONNX) (MIT).
  - [SegFormer-b2-clothes](https://huggingface.co/mattmdjaga/segformer_b2_clothes), via [Xenova's ONNX version](https://huggingface.co/Xenova/segformer_b2_clothes). It's based on NVIDIA's SegFormer, whose licence allows **non-commercial use only**. Keep that in mind before using this app commercially.
- **Libraries:** [Transformers.js](https://github.com/huggingface/transformers.js), [sharp](https://sharp.pixelplumbing.com), [Express](https://expressjs.com), [better-sqlite3](https://github.com/WiseLibs/better-sqlite3), [cheerio](https://cheerio.js.org).
- **Demo wardrobe:** the illustrations in `docs/demo-wardrobe/` were drawn for this project and contain no real people.
