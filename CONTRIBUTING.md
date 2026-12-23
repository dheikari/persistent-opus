# Contributing

Thank you for helping. Persistent Opus is a small hobby project, so answers may take a while and some ideas will get a
friendly no.

## What helps most

- **How it went on a Mac.** The automatic tests pass there, but it has hardly been used with real Claude on one.
- **Commands the guard gets wrong**, above all harmless ones it refuses. If it lets through something it should refuse,
  follow [SECURITY.md](SECURITY.md) instead of opening an issue.
- **Bugs**, with the exact message the program showed.
- **Clearer instructions.** If a step in the README confused you, it will confuse others too.

For a new feature or setting, please [open an issue](https://github.com/dheikari/persistent-opus/issues/new/choose)
before you write it. The program is small on purpose: people should be able to read all of it before they let it run at
night. It has no packages to install, and it should stay that way.

## Set up

You need [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22 or newer. You do not need Claude Code or a
Claude plan for the tests: they use a stand-in for Claude, in throwaway projects.

Press **Fork** on GitHub to get your own copy, then:

```bash
git clone https://github.com/<your-name>/persistent-opus.git
cd persistent-opus
npm test
```

There is nothing to install. The tests take about a minute.

## Test your change

```bash
npm test                          # everything, about a minute
node --test test/lib.test.mjs     # only the rules, a few seconds
npm run test:faults               # shows that the tests can fail, about three minutes
```

To run only the program tests whose name contains a word, such as `snapshot`:

```powershell
$env:ONLY = "snapshot"; node --test test/runner.test.mjs; $env:ONLY = $null    # Windows
```

```bash
ONLY=snapshot node --test test/runner.test.mjs                                 # Mac
```

| If you change | Then also |
|---|---|
| What the guard refuses (`lib.mjs`) | Add the command to the right list in [test/lib.test.mjs](test/lib.test.mjs): one that must be refused, and a similar harmless one that must be allowed. The tests only ask the guard about these commands and never run them |
| How the program runs, waits or stops (`persistent-opus.mjs`) | Add a test to [test/runner.test.mjs](test/runner.test.mjs) |
| A safety check | Add a fault to [test/planted-faults.mjs](test/planted-faults.mjs) that breaks it, and see that a test notices |
| A setting, or a message people see | Update the README |

## Rules that stay

- It never pushes, merges or publishes, and never changes the owner's own copy of the project.
- If a safety check breaks, the action is refused.
- It never pays for extra usage on purpose, and never tries to get around a usage limit.
- Every rule works on both Windows and Mac.

## Send a pull request

1. Keep it to one thing, and leave out unrelated clean-up.
2. Say what was wrong or missing, what happens now, and how you checked it.
3. GitHub runs the tests on Windows and on a Mac. For your first pull request, they start once I have approved them.

Using AI to write the change is fine. Read it, run it and understand it before you send it.

Your change is shared under the project's [MIT license](LICENSE).

## Keep private things private

Issues and pull requests are public. Before you paste anything, take out names, project names, folder paths and keys.
Never attach `config.json`, your own tasks, or anything from `runs/` or `work/`: they hold full transcripts and copies
of your projects. A few lines are enough.

Please also follow the [code of conduct](CODE_OF_CONDUCT.md).
