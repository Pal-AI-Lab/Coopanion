## Unreleased

- The Persona page has a `self-description` panel for other programs, with no tab of its own: `list` gives the shipped self-descriptions in the deployment's language and which one the workspace has, `apply` puts one of them there. The desktop pet's introduction asks through it.
- Runs from an extensions directory under Cortico's own launcher: name the package in `deployment.json`. Cormini comes from `cortico/bots/cormini/`, which Cortico has from 0.3.0 on (`engines.cortico`); the Persona and Memory pages use its panels.
- `CoopanionPersona` is a class; `coopanionPersona(Base)` is gone.
- The round caps have a config group of their own on the Persona page.
- A workspace without a self-description gets Coo's when the bot is built, and one still as shipped follows the deployment's `language` while the bot runs. The app did both before.
- The workspace snapshot at start no longer holds the start up: once the workspace has a repository and the partner notes are in place, its Git calls run beside the rest of the start, and a tool that writes waits for them. It takes 3 to 6 Git processes; it took 12 and two more for every version tag.
- When a World's own process or device drops its connection, and when it is back, the bot is told so, with the number of events kept and lost in between; both used to read as a restart.
- The line that opens a delivered batch gives its times in the UTC offset the pet's events carry (`meta.utcOffset`), where they do; Core's timezone is from when it started.


## 0.1.0

- Coo's Persona, its defaults, the six self-descriptions and the avatar, taken out of Coopanion's `core/` as a bot package (bot contract 7). Needs a Cortico that carries `bots/cormini`.
