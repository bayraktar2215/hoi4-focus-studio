# HOI4 Focus Studio

[Türkçe](README.tr.md)

A focus tree and event editor for Hearts of Iron IV mods that runs in your browser. It starts a small server on your computer; you can also connect from a phone or tablet and design the tree by dragging.

- Reads your mod folder and its git branches live: focuses, events, `.dds` icons and leader portraits
- **Play** tab: try your mod without opening the game. Only what the mod and you do happens, and you can poke at everything from the building slots of a state to its wars
- **Scenarios**: tests made of steps and expectations. They run by themselves when the mod changes and show what broke
- **Ready-made world**: play any country from 1936 or 1939 without the game installed, even without a mod
- **Observer mode**: the AI plays every country and you watch on the map; the great turning points come on screen as **super events**
- Keeps drafts in a separate `drafts/` folder and **never writes to your mod's files**
- AND/OR prerequisites, mutually exclusive focuses, conditions, rewards, AI priority and search filters
- **Quick Find** (`Ctrl+K`), ready-made effects and conditions, **Auto Arrange**, undo, and it reopens where you left off
- **Check** finds overlapping focuses, broken links and focuses that wait for each other, and repairs most of them with one button
- Select several focuses and move them together; drop `.txt`, `.json` and image files on the page
- Imports `.txt` trees and creates game-ready `.txt` + `.yml` files for `focus_tree`, `shared_focus` and `joint_focus`
- If the same draft changes on two devices, it asks which one to keep and backs up the other
- Connects to your mod's **GitHub repository** and keeps its copy up to date; it only reads, and sends nothing there
- Runs on your computer, on a [Windows server](#on-a-windows-server) or in [Google Colab](#in-google-colab), and updates itself with one button
- English and Turkish interface

## Requirements

- Python 3.10 or newer
- Optional: `git` (to read branches and to connect a GitHub repository), `pip install pillow` (smaller icons and PNG/JPG → DDS conversion)

## Start

1. Download this repository.
2. On Windows, double-click `run_studio.cmd`. On other systems, run `python launch.py --open` in a terminal.
3. The mods on your computer are listed. Type a number, or the address of your mod on GitHub; your choice is saved to `config.json`. Press Enter instead to try the demo mod.
4. The studio opens in your browser. A help window explains the rest the first time; press `?` to see it again.

`launch.py` (which `run_studio.cmd` starts) also restarts the server if it stops, and after an update.

### Connect your mod's GitHub

The cloud button at the top right takes the address of the repository, such as `github.com/you/your-mod`. The studio downloads a copy into `mods/`, shows every branch, and looks for changes every five minutes while you use it. Nothing is ever sent to the repository.

A private repository also needs a GitHub key:

- **Your own repository, or your own fork:** a [fine-grained key](https://github.com/settings/personal-access-tokens/new). Choose only that repository, and under Permissions > Contents choose Read-only.
- **Somebody else's repository that you may contribute to:** a [classic key](https://github.com/settings/tokens/new) with the `repo` scope. GitHub offers nothing narrower for this, and such a key opens every repository you can reach, so give it an end date.

The key stays on the computer the studio runs on, in the file `.github_key`. It is never shown again, and it is used only for the repository you connected.

### Update the studio

When there is a new version, an **Update** button appears at the top. One click installs it and starts the studio again; drafts, settings and the connected mod stay. If the new version does not start, the old one comes back by itself and the window says why. If you changed the studio's own files, it leaves them alone and tells you.

### On a Windows server

The studio then runs day and night and opens from your phone too. On the server, open PowerShell with **Run as administrator** and paste:

```
irm https://raw.githubusercontent.com/bayraktar2215/hoi4-focus-studio/main/install_vds.ps1 | iex
```

It installs the studio into `C:\FocusStudio` with its own Python and git, starts it together with Windows, and prints a link with your access key. How that link opens from outside depends on what you have:

- **A domain name:** point it to the server first, then type it when you are asked. HTTPS is set up by itself with [Caddy](https://caddyserver.com). If your provider has a firewall of its own, open ports 80 and 443 there.
- **No domain name:** install [Tailscale](https://tailscale.com/download) on the server and on your devices, sign in on all of them, and run the command again. The link opens only on your own devices.
- **Neither:** the link opens only on the server itself, over Remote Desktop.

The same command repairs an installation and adds a domain name later. To take the studio off the server, download `install_vds.ps1` and run it with `-Remove`; your drafts stay in the folder.

### In Google Colab

[![Open in Colab](https://colab.research.google.com/assets/colab-badge.svg)](https://colab.research.google.com/github/bayraktar2215/hoi4-focus-studio/blob/main/colab.ipynb)

Run the cell of the notebook; the studio opens below it. Drafts are kept in your Google Drive, and the key of a private mod goes into Colab's **Secrets** as `GITHUB_KEY`. On the free plan Google [does not allow](https://research.google.com/colaboratory/faq.html) using a notebook mainly for a web interface and may end the session without warning; the paid plans lift this. For steady use a server is the better place.

## Play without the game

The **Play** tab (key `5`) runs the tree of the mod or of your draft on the game's calendar. Changes you make to the draft reach the running game at once. Without a mod, **Ready** plays the country you choose with the studio's own focus tree.

Two buttons at the top decide how the world behaves:

- **Quiet** (the default): a place for testing. No country does anything by itself. Every change you see comes from your mod or from you.
- **Living**: the other countries form factions, produce and fight. A running game goes from one to the other and is not lost.

In both worlds only what is written in your mod plays: the game's own events, decisions, focuses, advisors and the course of history stay out. Only the rules come from the game: states, laws, technologies, equipment.

- If your mod calls an event or a decision of the game, it does not happen; its name goes into the log and the **Report**.
- If the game is installed, events, decisions and `on_actions` parts that were copied into your mod unchanged are left out too. If it is not, you can switch such files off yourself under **Report > Event files**.
- If you want all of it, turn on **Include content from outside the mod** in the **Report**. Without the game installed, **New Game** has the same switch.

- Double-click a focus to start it, or choose **Play up to here** and the way there is taken for you.
- Events open in a window like the game's; answer with a click or `1`…`9`. `Space` starts and stops time, `→` goes on to the next thing that happens, `←` goes back to before your last move.
- Political power, stability, war support, manpower, party support, spirits, laws, leaders, variables, flags, factories, states and wars change as the scripts say. Decisions and missions run too.
- **Continuous focuses** (`common/continuous_focus`): open once ten focuses are done, go on until you give them up, and cost Political Power every day. Starting another focus ends them. If your mod has none, the ready-made ones come only with **Include content from outside the mod** turned on.
- **Shared focuses**: a `shared_focus` or `joint_focus` shows up in every tree that takes it in, whatever file it is written in. When a `joint_focus` is done, each country that takes part gets its own reward. One file may hold several trees; a country gets the one with the highest weight in `country = { … }`.
- **All modifiers** in the **Country** screen says where every number comes from: which spirit, law, technology, advisor or focus adds how much. Those that are not computed, or only roughly, are marked.
- **Government**: appoint and dismiss advisors, change laws, choose designers. The offices, prices, traits and conditions come from the files.
- **Map** (`M`): the states with their owners, drawn from the mod's or the game's `map/provinces.bmp`. It follows the game as states change hands, and can show the war, relations, ideologies, cores, industry, resources and population. Towns appear as you zoom in. `Ctrl+F` finds a state, country or town, `W` `A` `S` `D` move about. Pick a state to see and build in it; a focus shows the states it speaks of. The server only packs the picture once; the browser keeps it and draws the map on the graphics card, or without one in the background.
- **Economy**: consumer goods, the construction queue, resources and research with its bonuses.
- **Production**: lines with their efficiency and missing resources, the stockpile, and resources bought on the market.
- **Army**: division templates, training with men and equipment, and the divisions you have. Effects that give or take equipment and units count here, and so do conditions that ask about them.
- **War**: divisions stand in the states of the map, get their supplies, fight, fall back and take ground. In the war view, pick your troops, then **Give an order** and the target (or right-click it), or leave it to the generals and only choose how each front behaves. Terrain, forts, supply, equipment and sea landings count. A country that has lost too much gives up, and you divide its land at the peace table. If your mod sets prices and wishes for it (`common/peace_conference`), they count there.
- **Air and sea**: planes fly over regions and ships sail on seas. Who is stronger there decides how battles go, whether convoys arrive and whether a landing is possible. Bombers hit factories, submarines hunt convoys. The computer spreads your forces, or you say how much goes where. Two map views show who is ahead.
- **Fuel, commanders, doctrines**: tanks, ships and planes burn fuel, which is made from oil. Generals, field marshals and admirals lead a front or the fleet and learn as they fight. Doctrines are bought with the experience of wars and exercises.
- **Diplomacy**: a page for every country with its strength, wars and opinion of you. Justify and declare wars, form or join factions, guarantee, offer pacts and peace; what cannot be done says why. Other countries form factions and fight each other too, and write you letters. This can be switched off. The diplomatic actions of your mod (`common/scripted_diplomatic_actions`) stand among the others, with their price, their condition and the reasons why the other country says yes or no.
- **Screens**: windows that the mod adds itself (`common/scripted_guis` with their `.gui` and `.gfx` files) are drawn and their buttons work, also lists that scroll. Windows that belong to a chosen country or state open from its page. **All together** shows every open window where it stands in the game. Balances of power are shown too.
- **Several players**: choose **I play this country too** on the page of a country. Its events, decisions and windows then ask you as well, and you change seats with a click. This is for what your mod does between people, such as letters, trades or games.
- **Songs and sounds**: `play_song` and `sound_effect` play the files of your mod (`music/` and `sound/`). **Hush** stops a song; the switch on the **Super** page turns all sound off.
- Appointments, construction, production, training and research can each be left to the computer.
- **AI trial** in the report plays the tree up to hundreds of times with the AI's weights and shows how often, and when, each focus is taken. It finds focuses that are never reached.
- **Comparison**: every trial plays the same games with the same luck, so a difference between two trials comes from your change alone. Keep one trial to compare with, change your mod and try again; or try two paths with **Go to this focus first**. You see side by side what became of the focuses, events, spirits, factories and variables.
- **Occupation**: the people of taken land go along or resist as time passes. Compliance keeps the factories running, resistance stops them; a restless state without troops can rise up and go over to its country while that still fights. The **Resistance** view of the map shows it in colours. Effects and conditions on `compliance` and `resistance` work on the same numbers.
- **Intervene**: on the page of a country you can strengthen or weaken it, change its government, send it to war, make peace, add it to an alliance or split it in two. `←` takes it back. This is for trying how your mod behaves in a different world.
- **Civil war**: `start_civil_war` breaks a country in two; land, army, planes and ships are shared out. The winner gets the whole country.

### Observer mode and super events

The **Observer mode** card where you choose a country, or the **Observer** button at the top, gives you no country at all. Every country runs its focuses, events, decisions, laws, advisors, production and wars with the AI.

- **Camera** (`C`) follows the events and the fronts. If you move the map yourself, it waits a while and then goes on.
- The **World** page has a chart of the powers over the years, both sides of every war, and the alliances. Touch a country to see its focus, advisors and decisions; **Open its tree** shows how far it is in its focus tree. The **Alliances** view of the map colours the blocs.
- **Super events**: a world war, the fall of a great country or a capital, a civil war, a new alliance, a great encirclement, an atomic bomb, peace and the like come on screen with a picture and music of their own. `Space` goes on to the next one, `Esc` closes them all. The **Super** page keeps them; there you choose whether all of them or only the greatest come on screen, and turn the sound off. Pictures and sounds are made in the browser, none is taken from the game.
- **The super events of your mod** open in the same window: events with `super_event` or `superevent` in their id, picture or title key count as such.
- **Skip** runs to the next super event and the calendar to a day you choose, as fast as the computer can. `←` goes back.
- **World film** (`F`): plays how the map changed from the first day until now. Choose the speed, go to any day, and save it as a video file with **Video**. It works while you play a country too.
- To have the others play their trees while you play a country yourself, turn on **Full AI** when you choose it. With **Play my drafts too** the AI plays the countries that have a draft with your draft.

Even with the historical course every game ends differently: Germany is sometimes beaten in 1944 and sometimes never. With the game installed, only countries that have a tree in your mod play one.

### Try your mod

The **Testing** button (`T`) opens a laboratory with three pages:

- **State**: shows the building slots of a state one by one: filled, damaged, under construction, empty and locked. Tap a slot to add, remove, damage, repair or convert a building. It lists where the number of slots comes from: state category, technology, law, modifier. You can also change the category, population, resources, cores, owner, flags, variables and modifiers.
- **Scenarios**: write tests such as "finish this focus, let 30 days pass, stability has to be above 0.5". The studio can also write one from what you did, from a focus or from a decision. Most of what you do with a click becomes a line as well: giving up a focus, advisors, traits of organizations, special projects, production, trade, doctrines. What cannot be written stays as a comment. All of them run again when a file changes. They are kept in `drafts/`; your mod stays as it is.
- **Tools**: ignore conditions, make everything free, research at once, build at once.

- **Mod check**: the **Report** reads the files of your mod and lists mistakes with file and line: brackets or quotes that never close, names of focuses, events or spirits that do not exist, ids defined twice, a missing `add_namespace`, texts that were never written, names of commands and modifiers that do not exist, commands in the wrong scope (a state command run on a country, say), commands written where a condition belongs, one-sided `mutually_exclusive`, events that nothing calls, shared focuses that no tree takes in. If a similar name exists, it is suggested. Entries marked "maybe" are not in your mod; they are fine if the game has them.
- **Debugger** (calendar button):
  - **Trace**: writes down every script that runs, line by line: what each line changed, which `if` branch was taken and why, what a `random_list` drew, what called an event, and why an event that was called did not fire. **With problems** shows only what did not work.
  - **Watched**: type a variable, a value or a condition (`my_money`, `stability`, `has_war = yes`) and see when it changed and by which line.
  - **Stops**: the game halts when a condition such as `my_money > 100` comes true, or when the event, focus or decision that you named happens.
  - **Where**: lists every line of your mod with a name, its file and the blocks around it.
- **How much is computed**: the gauge in the Report says how many of the commands, conditions, modifiers and `on_actions` that your mod uses are computed, and how many only roughly. The rest is listed with file and line; those are what you still have to try in the game.
- **Institutions** (`K`): runs the military industrial organizations, special projects, intelligence agency and faction goals of your mod. You choose the traits and policies of organizations, the prototype rewards of projects, the upgrades of the agency and the faction templates on screen. Each has a second button that gives it at once, whatever its conditions are.
- **Agents and operations** (`K` > Intelligence): once the agency stands, agents come in. You give each a country and a mission: they build networks, spread propaganda or do counterintelligence. The operations of your mod ask for a network, agents, equipment and conditions, and bring leaks and results. **Start it for the trial** skips all of that.
- **Volunteers and attachés**: on the **World** screen you can send divisions or an attaché to a country at war. The divisions come home when the war ends. In the living world the great powers send them too.
- **Coverage** (on the Scenarios screen): lists the focuses, event choices and decisions of your mod that neither your game nor the scenarios nor the automatic games have ever touched. **Write scenarios for what is not touched** fills the gaps by itself.
- **Automatic games** are played in the world you chose: in the quiet one only your mod and your country, in the living one everybody.
- **Another tree**: `load_focus_tree` really changes to the new tree, on screen as well. `←` brings the old one back.
- **Try everything**: runs every focus reward, decision and event option once on a copy of the game and finds misspelt commands. Your running game stays as it is.
- **Command line**: under **World**, page **Testing**, type the game's script (`add_stability = 0.05`) and press `Enter`. What it changed is listed below. There are short commands too, such as `day 30`.
- **Live reload**: save a file in your own editor. If the studio is in view it notices within a few seconds, and the game goes on from where it was with the new files.

Simplified: fights are computed for whole states, not for provinces. Planes and ships are counted by region and sea, not as wings and task forces, and commanders have no special abilities to trigger. There are no garrison templates; the troops in a state hold resistance down. Other countries play their focus trees only with **Full AI** on or in observer mode. The AI trial does not fight wars.

Not simulated: raids. A condition that depends on them is shown as unknown and you choose its answer. Numbers that the files of a mod do not hold, such as the funds an organization needs to grow or the time it takes to set up a project, are estimates of the studio and are marked as such on screen. The report lists every command the studio does not know, so nothing is skipped silently.

### The ready-made world

When the game's files are not found, the studio uses a world of its own (the folder `world/`). Your mod's files lie over it: whatever state, country, technology or law the mod changes, the mod's version counts. The ready-made focuses, advisors and course of history only play when no mod is open or **Include content from outside the mod** is on. With the game installed, its files are read and the ready-made world is not used (see `gamePath`).

- All 1081 states of the game, each under its own number, and 81 countries, starting in 1936 or 1939. Germany, the Soviet Union, the United Kingdom, the USA, France, Italy, Japan, China, Poland and Turkey have focuses of their own; all countries share a common tree.
- 118 technologies, 80 kinds of equipment, laws, advisors, divisions and armies.
- **History**: the Anschluss, the invasion of Poland, Barbarossa and the like happen on their days and are told as headlines. Spain breaks in two in 1936. The decisions of your own country are yours. Turn it off under **World**, or when you choose a country, and everyone goes their own way.
- Without any mod, start with `python server.py --no-mod`, or type `0` in the list at the start.

It contains none of the game's files. The map is drawn from the public-domain data of [Natural Earth](https://www.naturalearthdata.com/) with the borders of 1936. Populations, factories, armies and technologies are the studio's own estimates and differ from the game's numbers. The effects of the laws were written from memory to be close to the game's. The states carry the numbers of the game (64 for Berlin, say) and lie where the game has them, but their borders are drawn anew and differ in detail. The provinces inside them have numbers of their own: a script that names a province of the game finds its state only where your mod's `history/states` lists it. `tools/world/build.py` makes this world anew.

<details>
<summary>Rules used</summary>

- A focus takes cost × 7 days and costs 1 political power a day. The base gain is 2 a day.
- Stability changes the political power gain: −50% at 0% stability, nothing at 50%, +20% at 100%.
- The ruling party's support adds up to 15% stability. War takes 20%.
- `bypass` completes a focus without its reward. `cancel_if_invalid`, `continue_if_invalid`, `allow_branch`, `cancelable`, `available_if_capitulated` and `bypass_if_unavailable` are followed. What the last three mean was taken from their names. The field names of continuous focuses were written from memory.
- The AI multiplies each focus's `ai_will_do` by a random number and takes the highest; a focus right after the last one counts 1.5 times.
- Numbers that the game keeps in `common/defines` (days of a focus, speed of factories, efficiency, research...) are read from there, first the game's and then the mod's. The usual values below are used where neither has them.
- Taken from memory or from guides on the web, not checked against the current game version:
  - A civilian factory gives 5 production a day, at most 15 work on one building, and each level of infrastructure makes construction 20% faster. Without the game's files, the building costs are from memory too.
  - A military factory gives 4.5 production a day times the efficiency of its line, which starts at 10% and grows to 50%. A dockyard gives 2.5; each missing unit of a resource takes 5%.
  - One civilian factory buys 8 units of a resource. Other countries offer half of what they have.
  - A division joins when its days of training are over and all of its equipment is there.
  - A battle is lost by the side whose organisation is used up first; attack, defense, breakthrough, organisation and strength come from the battalions and their equipment. A state counts as several provinces deep, so it falls slower than a single province.
  - A country gives up when it has lost 80% of its victory points, earlier when its war support is below 50%. How countries judge each other, form factions and choose wars is the studio's own estimate, not the game's AI.
  - A technology takes 100 days × `research_cost`. Every year ahead of its time makes it 200% slower. Sub-technologies are researched after their parent.
  - Scripted windows for the player's country, a chosen country or state, a decision category or the focus screen are drawn. Animations and the `ai_` blocks are left out.
  - At the peace table the price multipliers of a mod are multiplied with each other and its wishes for the computer are added up. ROOT is who takes something, FROM who gets it, FROM.FROM the loser and FROM.FROM.FROM the state. In a diplomatic action ROOT is who sends it; everything else is asked of the country that gets it.
  - Improving relations adds 10 a month and costs 0.2 to 0.4 political power a day.
  - An ideology of a mod is judged like the one that its `ai_democratic`, `ai_fascist`, `ai_communist` or `ai_neutral` names.
  - Events with `mean_time_to_happen` are drawn every 20 days.

The rules are in `sim.js`. If something runs differently in the game, trust the game and open an issue.

</details>

## Settings

All of them are optional and live in `config.json`. See `config.example.json` for an example.

| Setting | Meaning |
| --- | --- |
| `modPath` | The mod folder, the one that contains `common/national_focus`. On Windows use `/`, or write `\\`. |
| `modRepo` | The mod's repository on GitHub, written by the cloud button: `{"repo": "you/your-mod", "branch": "main", "auto": true}`. It comes before `modPath`; `auto: false` stops the regular look for changes. |
| `updateCheck` | `false`: the studio does not ask GitHub for new versions by itself. |
| `gamePath` | The folder of the installed game, used by the **Play** tab. Empty: Steam's folders are searched. `false`: the game's files are not read. They are never changed. |
| `readyWorld` | `false` turns the ready-made world off: without the game, the studio only knows what your mod contains. |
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

You can also use `--mod`, `--no-mod`, `--mod-repo`, `--mod-branch`, `--config`, `--data`, `--host`, `--port` and `--open` on the command line.

## Security

- The access key is written to `.studio_token` on the first start. Anyone who knows it, or has a link that contains it, can use the whole studio: read and change the drafts, connect another mod and install updates. To renew it, delete the file and restart the server.
- The server does not encrypt. To reach it over the internet, use a tool that provides HTTPS, such as Tailscale or Caddy (`install_vds.ps1` sets up either); don't open the port directly.
- On a Windows server the studio runs under an account without rights on the rest of the server, and only administrators and that account can read its folder.
- `config.json`, `drafts/`, `mods/`, `.studio_token` and `.github_key` are never added to git.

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

The page is tested in a real browser. That needs `npm install --no-save playwright` and `npx playwright install chromium`, and is skipped without them. The rules of the **Play** tab are tested with Node.js (`node tests/sim_checks.js`).

---

## Legal notice

- This is an unofficial, free fan project. It is not affiliated with, sponsored, endorsed or approved by Paradox Interactive. Hearts of Iron IV and Paradox Interactive are trademarks of their owner and are named here only to say what the tool is for.
- The repository contains no files from the game: no pictures, sounds, fonts, texts or scripts. The pictures of the demo mod were drawn for this project, and the map of the ready-made world comes from Natural Earth.
- If the game is installed, the studio reads its files on your own computer only. Do not add them to this repository or pass them on.
- The names used in scripts (`civilian_economy`, `infantry_equipment_1` and so on) are the ones that mods have to use. The names shown on the screen were written for this project; ordinary terms such as "Light Tank I" can still be the same.
- Mods that you make with the studio fall under Paradox's [User Agreement](https://legal.paradoxplaza.com/eula): they have to be free and non-commercial.
- The [MIT licence](LICENSE) covers this project's own code and data. It gives no rights to the game.
