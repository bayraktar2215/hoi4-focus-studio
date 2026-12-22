# HOI4 Focus Studio

[Türkçe](README.tr.md)

A focus tree and event editor for Hearts of Iron IV mods that runs in your browser. It starts a small server on your computer; you can also connect from a phone or tablet and design the tree by dragging.

- Reads your mod folder and its git branches live: focuses, events, `.dds` icons and leader portraits
- Keeps drafts in a separate `drafts/` folder and **never writes to your mod's files**
- AND/OR prerequisites, mutually exclusive focuses, conditions, rewards, AI priority and search filters
- **Quick Find** (`Ctrl+K`), ready-made effects and conditions, **Auto Arrange**, undo, and it reopens where you left off
- **Check** finds overlapping focuses, broken links and focuses that wait for each other, and repairs most of them with one button
- Select several focuses and move them together; drop `.txt`, `.json` and image files on the page
- Imports `.txt` trees and creates game-ready `.txt` + `.yml` files for `focus_tree`, `shared_focus` and `joint_focus`
- If the same draft changes on two devices, it asks which one to keep and backs up the other
- English and Turkish interface

## Requirements

- Python 3.10 or newer
- Optional: `git` (to read branches), `pip install pillow` (smaller icons and PNG/JPG → DDS conversion)

## Start

1. Download this repository.
2. On Windows, double-click `run_studio.cmd`. On other systems, run `python server.py --open` in a terminal.
3. The mods on your computer are listed. Type a number; your choice is saved to `config.json`. Press Enter instead to try the demo mod.
4. The studio opens in your browser. A help window explains the rest the first time; press `?` to see it again.

`run_studio.cmd` also restarts the server if it stops.

## Settings

All of them are optional and live in `config.json`. See `config.example.json` for an example.

| Setting | Meaning |
| --- | --- |
| `modPath` | The mod folder, the one that contains `common/national_focus`. On Windows use `/`, or write `\\`. |
| `language` | `auto` (the browser's language), `en` or `tr`. Everyone can pick their own language at the top right. |
| `host`, `port` | Address to listen on. Set `host` to `0.0.0.0` to connect from the local network. |
| `openBrowser` | Set it to `false` to stop `run_studio.cmd` from opening the browser. |
| `countries` | TAG → name shown in the list, for example `{"DMO": "Demo Republic"}`. Can stay empty; TAGs are read from the mod. |
| `defaultTag`, `defaultDraftTag`, `defaultEventTag` | Countries selected on the first visit |
| `title`, `localLabel` | Window title and the name of the local files |
| `iconFilters` | TAG buttons in the icon gallery |
| `leaderCrops` | TAG → `[x0, y0, x1, y1]`, the face area cut from a portrait |
| `promptRules` | A rules file to mention in the summary of changes in the **Export** window |
| `storageKey` | The name drafts are kept under in the browser. Don't change it later. |

You can also use `--mod`, `--config`, `--data`, `--host`, `--port` and `--open` on the command line.

## Security

- The access key is written to `.studio_token` on the first start. Anyone who knows it can read and change the drafts. To renew it, delete the file and restart the server.
- The server does not encrypt. To reach it over the internet, use a tool that provides HTTPS, such as Tailscale; don't open the port directly.
- `config.json`, `drafts/` and `.studio_token` are never added to git.

## Good to know

- Exported trees contain absolute coordinates instead of `relative_position_id`, and comments are not carried over.
- Focuses with an empty reward are exported with a `# TODO: reward not written` line.
- Exported files are in `drafts/exports/<TAG>/`; check them before copying them into your mod.

## Add a language

Copy `lang/en.json` under a two-letter language code (for example `lang/de.json`) and translate the texts on the right. It appears in the list after a restart of the server.

## Tests

```
python -m unittest discover tests
```

The page is tested in a real browser. That needs `npm install --no-save playwright` and `npx playwright install chromium`, and is skipped without them.

---

Hearts of Iron IV is a trademark of Paradox Interactive. This project is unofficial and contains no files from the game.
