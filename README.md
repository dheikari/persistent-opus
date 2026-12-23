<p align="center">
  <img src="logo.svg" alt="A purple infinity symbol" width="240">
</p>

<h1 align="center">Persistent Opus</h1>

<p align="center">
  <strong>Keeps Claude Code working through your list of jobs while you sleep. 🌙</strong>
</p>

<p align="center">
  Does one piece of work after another, waits when your usage limit is full, and carries on after the reset.<br>
  On your own computer, with your own Claude plan, in a private copy of your project.
</p>

<p align="center">
  <a href="#installation">Installation</a> &bull;
  <a href="#usage">Usage</a> &bull;
  <a href="#what-it-may-and-may-not-do">Safety</a> &bull;
  <a href="#settings">Settings</a> &bull;
  <a href="#troubleshooting">Troubleshooting</a> &bull;
  <a href="#contributing">Contributing</a>
</p>

<p align="center">
  <a href="#what-you-need"><img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-0078D4" alt="Platform: Windows and macOS"></a>
  <a href="#what-you-need"><img src="https://img.shields.io/badge/Node.js-22%2B-339933" alt="Node.js 22 or newer"></a>
  <a href="#what-you-need"><img src="https://img.shields.io/badge/runs-Claude%20Code-7c3aed" alt="Runs Claude Code"></a>
  <a href="#what-has-been-tested"><img src="https://img.shields.io/badge/status-experimental-F59E0B" alt="Status: experimental"></a>
  <a href="https://github.com/dheikari/persistent-opus/actions/workflows/test.yml"><img src="https://github.com/dheikari/persistent-opus/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-lightgrey" alt="License: MIT"></a>
</p>

---

## What it does

Claude Code normally does one task and then waits for you. Persistent Opus gives it the next piece of work, all night.

- **Goes on by itself.** When a piece is finished, a fresh Claude takes the next one, then the next project.
- **Waits instead of paying.** At 97 % of your plan's limit it pauses, sleeps until the reset and resumes the same
  conversation.
- **Leaves your projects alone.** Claude works in a private copy on its own branch. You decide what to keep.
- **Has a guard.** Pushing, merging, installing, publishing and changing files outside the private copy are refused.
- **Writes a report.** In the morning you see every commit, everything that was refused and what you need to decide.

Example tasks:

> Work through docs/plan.md from step 4, one step and one commit at a time. All tests must pass before each commit.
>
> Review the code in src/. Prove each fault with a test before you fix it, and leave anything that changes how the app
> behaves for me to decide.

It does **not** push, merge or publish anything, and it does not get you more usage than your plan has. It has no
packages to install and is about 600 lines of code you can read.

> [!IMPORTANT]
> This lets an AI run commands on your computer while nobody watches. The guard lowers the risk but does not remove it.
> Read [What it may and may not do](#what-it-may-and-may-not-do) first.

---

## Installation

### What you need

- **Windows 10 or 11, or a Mac**
- **[Claude Code](https://code.claude.com/docs/en/setup) 2.1.295 or newer**, signed in with your own Claude plan. An API
  key is refused, because it is billed by use and has no limit to wait for.
- **[Node.js](https://nodejs.org) 22 or newer**, the program that runs this one
- **[Git](https://git-scm.com)**, which keeps the history of your project. Your project must be a Git project with at
  least one commit.

The commands below are the same in PowerShell on Windows and in Terminal on a Mac.

**1. Clone it:**

```bash
git clone https://github.com/dheikari/persistent-opus.git
cd persistent-opus
```

**2. Make your own settings file:**

```bash
cp config.example.json config.json
```

**3. Fill in `config.json`** in any text editor:

```json
{
  "stopAt": "07:00",
  "jobs": [
    { "repo": "~/projects/my-app", "task": "tasks/my-app.md" }
  ]
}
```

| Setting | What to write |
|---|---|
| `stopAt` | When it should stop. `"07:00"` means the next time the clock shows 07:00 |
| `repo` | The folder of your project. `~` is your home folder. Use `/` on Windows too: `C:/Users/me/my-app` |
| `task` | What Claude should do: a sentence, or the name of a text file ending in `.md` |

**4. Write the task.** Copy [tasks/example.md](tasks/example.md) and change it. A good task is a list of separate
pieces in order, with a way to check each one, and a list of what must never be done.

**5. Switch off paid extra usage** in your Claude account's usage settings, if you have it. The program stops at the
first sign of paid usage, but one request can still be paid before it notices. Switching it off is the only complete
protection.

> [!TIP]
> If your project uses `node_modules` or another folder that Git leaves out, add `"copies": ["node_modules"]` to the
> job. The private copy does not have it otherwise, and installing is refused.

**Updating:**

```bash
git pull
```

---

## Usage

Run these in the `persistent-opus` folder:

```bash
node persistent-opus.mjs         # start
node persistent-opus.mjs stop    # stop, from another terminal (or press Ctrl+C in the first one)
```

Watch the first minute: if something is missing, it says so right away. After that you can leave. Keep the computer
**plugged in, with the lid open and the terminal window open**. The program keeps the computer from falling asleep, but
closing the lid still puts it to sleep.

Try it for an hour in the daytime before you leave it alone for a night.

### In the morning

Open `runs/<date>/REPORT.md`. It is rewritten after every step, so you can also look at it during the night. This one
is from a small trial, slightly shortened:

```markdown
# Persistent Opus, 2026-12-23

Updated 16:12. It ended because every job is finished or waits for you.

- Pauses for the usage limit: 0
- Times paid usage was detected and stopped: 0
- Usage last seen (16:11): five hour 18 %, seven day 2 %

## small-app: finished

subtract(a, b) and multiply(a, b) are both added, tested and committed, and nothing was pushed.

**Commits**

- `c058a54` Add subtract
- `89aef07` Add multiply

**Refused by the guard:** 1
- push, merge and other commands that change shared Git history are left to the owner
```

The work itself is in `work/<project>-<date>`. Run these in **your own project** to look at it, keep it or clear it away:

```bash
git log --oneline main..persistent/<date>-<project>    # list what was done
git merge persistent/<date>-<project>                  # keep all of it

git worktree remove <the folder in work/>              # remove the private copy
git branch -D persistent/<date>-<project>              # remove its branch
```

If the project had uncommitted work when the run started, the branch begins with a commit called "Baseline" that holds
that work. Commit or put away your own copy of it before you merge.

**Merge what you want to keep before the next night.** Each new night starts from your project as it is then, so work
you have not merged may be done again.

---

## What it may and may not do

Claude may read files, change files in its private copy, run your project's tests and commit on its own branch. By
starting the program you allow those commits.

A guard ([guard.mjs](guard.mjs), with its rules in [lib.mjs](lib.mjs)) looks at every action first:

| Refused | For example |
|---|---|
| Changing shared Git history | `git push`, `git merge`, `git reset --hard` |
| Changing files outside the private copy | Your other projects, your settings, your documents |
| Deleting outside its own temporary folder | `rm -rf`, `Remove-Item` |
| Installing, downloading with a command, publishing and sending | `npm install`, `curl`, `ssh`, `gh` |
| Changing the computer's settings | `sudo`, the registry, the Mac's Keychain |
| Connected services | Mail, cloud drives and other connectors are not loaded at all |

If the guard itself breaks, the action is refused. Claude Code's own Auto mode checks come on top, and anything that
would need your answer is refused.

**What the guard cannot do:** it reads commands. It cannot see what a script does once it runs, and an unusual command
can slip past it. Claude can also still read web pages. Do not use it on a computer or project where a mistake would be
a disaster, and keep a backup.

Two more checks stop a job and explain why in the report:

- **Its work turns up elsewhere.** If this run's own commits appear in `main` or anywhere outside its branch.
- **Someone else is working there.** If you or another session changed the project after the copy was made, so that
  nothing is done twice. Start the program again to go on anyway.

### Usage and money

- It uses the plan you are signed in with, through your own Claude Code. It never sees your password or your login.
- A night can use up your 5-hour limit several times and a large part of the weekly one. Lower `pauseAt` to leave some
  for yourself.
- Anthropic says that plan limits [assume ordinary, individual usage](https://code.claude.com/docs/en/legal-and-compliance).
  Whether a use is allowed is between you and Anthropic, so read the rules of your plan.

### Your privacy

Everything stays on your computer, apart from what Claude Code itself sends to Anthropic. `config.json`, `tasks/`,
`runs/` and `work/` hold your settings, full transcripts and copies of your projects. Git leaves them out, so they are
not uploaded with the code. **Do not send anyone the whole folder.**

---

## Settings

| Setting | Default | Meaning |
|---|---|---|
| `stopAt` | | A time, or a full date such as `"2027-01-31T07:00"` |
| `lastStartMinutes` | `30` | Starts no new piece when less than this is left |
| `pauseAt` | `0.97` | How full a limit may get: 0.97 is 97 % |
| `model` | `"claude-opus-5-6"` | The model that does the work |
| `effort` | Claude's own | How hard it thinks: `low`, `medium`, `high`, `xhigh` or `max` |
| `name` | the stop date | Name of the night, used for folders and branches |
| `keepAwake` | `true` | Keeps the computer from falling asleep |
| `claude` | `"claude"` | Full path of Claude Code, if it is not found |
| `jobs` | | The list, most important first |

Each job:

| Setting | Default | Meaning |
|---|---|---|
| `repo`, `task` | | See [Installation](#installation) |
| `name` | the folder's name | Needed when two jobs use the same project |
| `copies` | none | Folders and files Git leaves out but the project needs, as real copies. `{ "name": "data", "skip": "\\.sqlite" }` leaves some out |
| `leaveOut` | none | Uncommitted files that should not come along, as patterns: `["^notes/"]` |
| `readDirs` | none | Other folders Claude should know about |
| `never` | none | Your own forbidden commands, as patterns: `["localhost:4000"]` |
| `quietMinutes` | `10` | Starts only when nothing has changed in the project for this long |
| `maxRuns` | `12` | The most runs for this job in one night |

Patterns are [regular expressions](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions).

---

## Troubleshooting

| What you see | What to do |
|---|---|
| "Claude Code was not found" | Run `claude --version`. If that works, put the full path in `claude` |
| "Auto mode was not available" | Run `claude update`, and check that your plan has [Auto mode](https://code.claude.com/docs/en/permission-modes) |
| "did not report how full your plan is" | Run `claude`, type `/login` and sign in with your plan |
| "not yet. Something changed there" | Normal: it waits until the project has been quiet for 10 minutes |
| "someone else is working in this project" | Compare the two versions first. Then start the program again to go on |
| A Mac asks for access to a folder | Allow it for Terminal, or keep your projects outside Documents and Desktop |
| A job stopped after three runs without a result | Open `runs/<date>/<project>/run-1.jsonl`, the full record of the first run |

---

## What has been tested

| Where | What |
|---|---|
| A whole night, Windows | An earlier version ran from 23:03 to 13:00: 17 runs on four projects. It waited for three resets and carried on after each. Two jobs stopped early because another session had changed the same projects |
| This version, Windows | A small trial with real Claude: two pieces of work done and committed, a `git push` refused |
| The guard | With real Claude: the action is refused when the guard cannot start or hangs |
| macOS | All automatic tests pass on a real Mac at GitHub, with a stand-in for Claude. **Not yet tried with real Claude on a Mac** |

These are single observations, not a guarantee. No independent security review has been done. The program was written
with Claude Code.

```bash
npm test                # the rules for both systems, and the program with a stand-in for Claude
npm run test:faults     # plants faults one at a time and shows that the tests notice each one
```

Neither uses any of your plan. GitHub runs the first one on Windows and on a Mac after every change.

## Project structure

```
persistent-opus/
├── persistent-opus.mjs    # the program: picks jobs, runs Claude, waits for resets, writes the report
├── lib.mjs                # the rules: usage limits, and what the guard refuses
├── guard.mjs              # asks the rules before every action Claude takes
├── keep-awake.ps1         # keeps Windows from falling asleep (a Mac has its own command)
├── config.example.json    # settings to copy
├── tasks/example.md       # a task to copy
└── test/                  # the tests, and the stand-in for Claude
```

## Contributing

Bug reports, small fixes and clearer instructions are welcome, and so is hearing how it went on a Mac. See
[CONTRIBUTING.md](CONTRIBUTING.md) and the [code of conduct](CODE_OF_CONDUCT.md).

Found a way past the guard? Please report it privately, as [SECURITY.md](SECURITY.md) explains, not in a public issue.

---

## Disclaimer

Persistent Opus is an independent project. It is not affiliated with, endorsed by or sponsored by Anthropic. Claude and
Opus are names of Anthropic's products.

The software is provided "as is", without warranty of any kind. By using it, you accept that:

- You use your own Claude account, and following its terms is your responsibility
- You decide what it works on, and you check the work before you keep it
- The author is not liable for what happens on your computer

## License

[MIT](LICENSE). Use, change and share it as you like, as long as you keep the copyright notice.
