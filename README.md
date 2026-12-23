<p align="center">
  <img src="logo.svg" width="180" alt="A purple infinity symbol">
</p>

<h1 align="center">Persistent Opus</h1>

<p align="center">Keeps Claude Code working through your list of jobs while you sleep.<br>When the usage limit is full, it waits for the reset and carries on.</p>

---

Claude Code normally does one task and then waits for you. Persistent Opus is a small program that gives it the next
piece of work, all night long, and leaves you a report for the morning.

- **It goes on by itself.** When a piece is finished, a fresh Claude takes the next one, then the next project.
- **It waits instead of paying.** At 97 % of your plan's limit it pauses, sleeps until the reset and resumes the same
  conversation.
- **It leaves your projects alone.** Claude works in a private copy on its own branch. You decide what to keep.
- **It has a guard.** Pushing, merging, installing, publishing and deleting outside its own folder are refused.

It needs no other packages and is about 600 lines of code you can read.

> [!IMPORTANT]
> This lets an AI run commands on your computer while nobody watches. The guard lowers the risk but does not remove it.
> Read [What it may and may not do](#what-it-may-and-may-not-do) first.

## What you need

- **Windows 10 or 11, or a Mac**
- **[Claude Code](https://code.claude.com/docs/en/setup) 2.1.295 or newer**, signed in with your own Claude plan. A plan
  is needed because the program watches the plan's limits. It refuses to start with an API key, which is billed by use.
- **[Node.js](https://nodejs.org) 22 or newer**, the program that runs this one
- **[Git](https://git-scm.com)**, which keeps the history of your project. Your project must be a Git project with at
  least one commit.

## Set it up

**1. Get it.** Open a terminal (PowerShell on Windows, Terminal on a Mac) and download this project:

```sh
git clone https://github.com/dheikari/persistent-opus.git
cd persistent-opus
```

**2. Make your own settings** from the example. This command is the same on both systems:

```sh
cp config.example.json config.json
```

**3. Open `config.json`** in any text editor and fill in three things:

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
| `stopAt` | When it should stop. `"07:00"` means the next time the clock shows 7.00 |
| `repo` | The folder of your project. `~` is your home folder. Use `/` on Windows too: `C:/Users/me/my-app` |
| `task` | What Claude should do: a sentence, or the name of a text file ending in `.md` |

**4. Write the task.** Copy [tasks/example.md](tasks/example.md) and change it. A good task is a list of separate
pieces in order, with a way to check each one, and a list of what must never be done. The clearer the list, the better
the night.

> [!TIP]
> If your project uses `node_modules` or another folder that Git leaves out, add `"copies": ["node_modules"]` to the
> job. The private copy does not have it otherwise, and installing is refused.

**5. Switch off paid extra usage** in your Claude account's usage settings, if you have it. The program stops at the
first sign of paid usage, but one request can still be paid before it notices. Switching it off is the only complete
protection.

## Use it

| What | Command, in the `persistent-opus` folder |
|---|---|
| Start | `node persistent-opus.mjs` |
| Stop | Press `Ctrl+C`, or run `node persistent-opus.mjs stop` in another terminal |
| See how it goes | Open `runs/<date>/REPORT.md`. It is rewritten after every step |

Watch the first minute: if something is missing, it says so right away. After that you can leave. Keep the computer
**plugged in, with the lid open and the terminal window open**. The program keeps the computer from falling asleep, but
a closed lid still puts it to sleep.

Try it for an hour in the daytime before you leave it alone for a night.

## In the morning

Read `runs/<date>/REPORT.md`. It lists every commit, what was refused, and what you need to decide.

Look at the work in its folder, `work/<project>-<date>`, or as a list of changes:

```sh
git log --oneline main..persistent/<date>-<project>
```

To keep all of it, run this in your project. To keep nothing, skip it:

```sh
git merge persistent/<date>-<project>
```

If the project had uncommitted work when the run started, the branch begins with a commit called "Baseline" that holds
that work. Commit or put away your own copy of it before you merge.

When you no longer need the private copy, these two remove it. Run them in your project:

```sh
git worktree remove <the folder in work/>
git branch -D persistent/<date>-<project>
```

**Merge what you want to keep before the next night.** Each new night starts from your project as it is then, so work
you have not merged may be done again.

## What it may and may not do

Claude may read files, change files in its private copy, run your project's tests and commit on its own branch. By
starting the program you allow those commits.

A guard ([guard.mjs](guard.mjs), with the rules in [lib.mjs](lib.mjs)) looks at every action first and refuses:

- push, merge and everything else that changes shared Git history
- changing files outside the private copy
- deleting anything outside its own temporary folder
- installing, downloading with a command, publishing and sending
- changing Windows or Mac settings, `sudo`, and the Mac's Keychain
- connected services such as mail and cloud drives, which are not loaded at all

If the guard itself breaks, the action is refused. Claude Code's own Auto mode checks come on top, and anything that
would need your answer is refused.

**What the guard cannot do:** it reads commands. It cannot see what a script does once it runs, and an unusual command
can slip past it. Claude can also still read web pages. Do not use it on a computer or project where a mistake would be
a disaster, and keep a backup.

There is a second check. If this run's own work turns up in `main` or anywhere else outside its branch, the job stops
and the report says so.

**It also avoids double work.** Before each new piece it looks at your project. If you or another session have changed
it since the copy was made, the job stops, and the report says what changed. Start the program again to go on anyway.

## Usage and money

- It uses the plan you are signed in with, through your own Claude Code. It never sees your password or your login.
- A night can use up your whole 5-hour limit several times and a large part of the weekly one. Lower `pauseAt` to leave
  some for yourself.
- Anthropic says that plan limits [assume ordinary, individual usage](https://code.claude.com/docs/en/legal-and-compliance).
  Whether a use is allowed is between you and Anthropic, so read the rules of your plan.

## All settings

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
| `repo`, `task` | | See above |
| `name` | the folder's name | Needed when two jobs use the same project |
| `copies` | none | Folders and files Git leaves out but the project needs, as real copies. `{ "name": "data", "skip": "\\.sqlite" }` leaves some out |
| `leaveOut` | none | Uncommitted files that should not come along, as patterns: `["^notes/"]` |
| `readDirs` | none | Other folders Claude should know about |
| `never` | none | Your own forbidden commands, as patterns: `["localhost:4000"]` |
| `quietMinutes` | `10` | Starts only when nothing has changed in the project for this long |
| `maxRuns` | `12` | The most runs for this job in one night |

Patterns are [regular expressions](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Guide/Regular_expressions).

## If something goes wrong

| What you see | What to do |
|---|---|
| "Claude Code was not found" | Run `claude --version`. If that works, put the full path in `claude` |
| "Auto mode was not available" | Run `claude update`, and check that your plan has [Auto mode](https://code.claude.com/docs/en/permission-modes) |
| "did not report how full your plan is" | Run `claude`, type `/login` and sign in with your plan |
| "not yet. Something changed there" | Normal: it waits until the project has been quiet for 10 minutes |
| A Mac asks for access to a folder | Allow it for Terminal, or keep your projects outside Documents and Desktop |
| A job stopped after three runs without a result | Open `runs/<date>/<project>/run-1.jsonl`, the full record of the first run |

## Your privacy

Everything stays on your computer, apart from what Claude Code itself sends to Anthropic. `config.json`, `tasks/`,
`runs/` and `work/` hold your settings, full transcripts and copies of your projects. Git leaves them out, so they are
not uploaded with the code. **Do not send anyone the whole folder.**

## Tests

```sh
npm test
npm run test:faults
```

The first tests the rules for both systems and runs the program with a stand-in for Claude, so it uses none of your
plan. The second plants faults one at a time and shows that the tests notice each one. GitHub runs the first on Windows
and on a Mac after every change.

## Licence

[MIT](LICENSE): use, change and share it as you like, as long as you keep the copyright notice. There is no warranty.

This is an independent project. It is not made, endorsed or supported by Anthropic. Claude and Opus are names of
Anthropic's products.
