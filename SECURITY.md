# Security policy

Persistent Opus lets an AI run commands while nobody watches, so ways around its guard matter.

## Report it privately

Use [GitHub's private vulnerability reporting](https://github.com/dheikari/persistent-opus/security/advisories/new).
Only you and the maintainer can see the report.

If that page does not work, open a normal issue that says only that you want to report something privately. Leave the
details out.

## What to report

- A command or file change that the README says is refused, but that the guard lets through
- An action that goes through because the guard crashed, hung or did not start
- Work that ends up outside the private copy, or in `main`
- Paid usage or an API key used without the program stopping
- Private content that ends up in a place Git would upload
- The program ending or deleting something it did not start or create

## Known limits

These are described in the README and are not secret, so a normal issue is fine:

- The guard reads commands. It cannot see what a script does once it runs.
- An unusual enough way of writing a command can slip past it. Please still report the ones you find.
- Claude can read web pages, and a page can try to mislead it.

Problems in Claude Code itself belong to
[Anthropic](https://code.claude.com/docs/en/security), not to this project.

## What to include

- The command, and whether it was Windows or a Mac
- What you expected, and what happened
- The version you have, from `git log -1 --format=%h`, and Claude Code's, from `claude --version`

**Do not run a dangerous command to prove your point.** Add it to the list of refused commands in
[test/lib.test.mjs](test/lib.test.mjs) and run `node --test test/lib.test.mjs`. That only asks the guard; the command is
never run.

Do not send transcripts, keys or copies of your projects, not even in a private report.

## What happens next

This is a hobby project, so there is no promised response time. I will try to repeat the problem, fix it, add a test for
it and tell you when it is out. You are welcome to be named in the fix, or not.

Only the newest version on `main` gets fixes. Update with `git pull`.
