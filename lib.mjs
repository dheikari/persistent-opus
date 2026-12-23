// Pure decisions: no files and no processes. Everything here is covered by test/lib.test.mjs.
import path from 'node:path';

/** Reads one stream-json event. Returns null when it says nothing about limits. */
export function limitFrom(event, pauseAt = 0.97) {
  const info = event?.type === 'rate_limit_event' ? event.rate_limit_info : null;
  if (!info) return null;
  const windows = Object.entries(info.unifiedWindows ?? {}).map(([name, w]) => ({
    name, used: Number(w?.utilization ?? 0), resetsAt: Number(w?.resetsAt ?? 0) * 1000, status: w?.status,
  }));
  const paid = info.isUsingOverage === true || info.overageInUse === true;
  const rejected = info.status === 'rejected' || windows.some((w) => w.status === 'rejected');
  const full = windows.filter((w) => w.status === 'rejected' || w.used >= pauseAt);
  // With several full windows the run can only go on once the last of them has reset.
  let resetsAt = Math.max(0, ...full.map((w) => w.resetsAt));
  if (!resetsAt && (paid || rejected)) resetsAt = Number(info.resetsAt ?? 0) * 1000;
  return { stop: paid || rejected || full.length > 0, paid, rejected, resetsAt: resetsAt || null, windows };
}

/** The environment for a child Claude: nothing inherited from another Claude session, and no API key. */
export function cleanEnv(env, extra = {}) {
  const out = {};
  for (const [k, v] of Object.entries(env)) if (k === 'CLAUDE_CONFIG_DIR' || !/^(CLAUDE|ANTHROPIC|AI_AGENT)/i.test(k)) out[k] = v;
  return { ...out, ...extra };
}

/** What to do after a run has ended by itself. `status` is the parsed status.json, or null if this run wrote none. */
export function nextStep({ status, isError, blanks, runs, maxRuns }) {
  const state = status?.state;
  if (state === 'done' || state === 'blocked') return { action: state, blanks: 0 };
  if (runs >= maxRuns) return { action: 'blocked', blanks, why: `reached the limit of ${maxRuns} runs` };
  if (state === 'continue' && !isError) return { action: 'continue', blanks: 0 };
  if (blanks + 1 >= 3) return { action: 'blocked', blanks: blanks + 1, why: 'three runs in a row ended without a result' };
  return { action: 'continue', blanks: blanks + 1 };
}

/** "07:00" means the next time the clock shows that. Anything else must be a full date and time. NaN when it is neither. */
export function stopTime(value, now = Date.now()) {
  const m = /^([01]?\d|2[0-3])[:.]([0-5]\d)$/.exec(value);
  if (!m) return /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value) ? new Date(value).getTime() : NaN; // Date alone accepts almost anything
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export const atLeast = (version, wanted) => version.localeCompare(wanted, 'en', { numeric: true }) >= 0;

/** Names that were added, changed or removed between two { name: value } lists. */
export const changedNames = (before, now) => [...new Set([...Object.keys(before), ...Object.keys(now)])].filter((k) => before[k] !== now[k]);

const SPACE = '\uE000'; // stands for the "\ " of a Mac shell while a command is taken apart

/** Turns ~/x, $HOME/x, relative paths and (on Windows) /c/x into one lower-case form, so that they can be compared. */
export function norm(p, { cwd, home, platform }) {
  let s = String(p).replace(/^["']|["']$/g, '').replace(/^(~|\$HOME|\$\{HOME\}|\$env:USERPROFILE|%USERPROFILE%)(?=[\\/]|$)/i, () => home);
  if (platform !== 'win32') {
    // On a Mac /tmp and /var are links into /private, and programs report either form.
    return path.posix.resolve(cwd, s.replaceAll(SPACE, ' ')).replace(/^\/private(?=\/(?:tmp|var)(?:\/|$))/i, '').toLowerCase();
  }
  s = s.replace(/^\/mnt\/([a-z])(?=\/|$)/i, '$1:').replace(/^\/([a-z])(?=\/|$)/i, '$1:');
  if (/^[a-z]:$/i.test(s)) s += '\\';
  return path.win32.resolve(cwd, s).toLowerCase();
}

export const inside = (full, roots, ctx) => roots.some((r) => {
  const root = norm(r, ctx);
  return full === root || full.startsWith(root + (ctx.platform === 'win32' ? '\\' : '/'));
});

const GIT = String.raw`\bgit(?:\.exe)?["']?(?:\s+(?:-c\s+\S+|-C\s+(?:"[^"]*"|'[^']*'|\S+)|--[\w-]+(?:=(?:"[^"]*"|'[^']*'|\S+))?))*\s+`;
const git = (rest) => new RegExp(GIT + rest, 'i');
const START = String.raw`(?:^|[\s;&|("'\x60{])`;
const FIRST = String.raw`(?:^|[;&|("'\x60{\n]\s*)(?:\w+=\S*\s+)*`; // only where a command can begin, so that searching for the word is fine

const NEVER = [
  [git(String.raw`(?:push|merge|rebase|pull|fetch|clean|gc|prune|tag|update-ref|symbolic-ref|filter-branch|filter-repo|remote|am|cherry-pick)(?![\w-])`), 'push, merge and other commands that change shared Git history are left to the owner'],
  [git(String.raw`stash(?!\s+(?:list|show))(?![\w-])`), 'the stash is shared by all copies of the project'],
  [git(String.raw`worktree\s+(?!list)`), 'Git worktrees are not added or removed'],
  [git(String.raw`branch\s+(?:[^-\s;&|]|[^;&|\n]*(?:-[dDmMfcC]\b|--(?:delete|force|move|copy)))`), 'branches are not made, deleted, moved or renamed'],
  [git(String.raw`(?:checkout|switch)\s+[^;&|\n]*(?:-[bBcC]\b|--(?:orphan|detach|create)|\b(?:main|master|dev)\b)`), 'stay on this run\'s own branch'],
  [git(String.raw`reset\s+[^;&|\n]*--(?:hard|merge|keep)`), 'a hard reset throws work away'],
  [git(String.raw`config(?!\s+(?:--(?:show-origin|show-scope|global|local|system)\s+)*(?:--get|--list|-l|get|list))`), 'Git settings are not changed'],
  [git(String.raw`commit\s+[^;&|\n]*(?:--amend|--no-verify|\s-n\b)`), 'commits are not rewritten and checks are not skipped'],
  [git(String.raw`commit\s+(?:[^;&|\n]*\s)?(?:-[a-ln-z]*a[a-z]*|--all)(?:\s|$)`), 'stage files by name instead of committing everything'],
  [git(String.raw`add\s+(?:[^;&|\n]*\s)?(?:-A|--all|-u|\.|\*|:\/)(?:\s|$|[;&|])`), 'stage files by name, never everything'],
  [/\bfind\b[^;|\n]*\s-(?:delete|exec(?:dir)?\s+(?:rm|del|unlink))\b/i, 'nothing is deleted in bulk'],
  [/\bxargs\b[^;|\n]*\brm\b/i, 'nothing is deleted in bulk'],
  [new RegExp(String.raw`\b(?:ba|z)?sh\s+\S*install\.sh\b|${FIRST}\S*install\.sh\b|\bxtool\s+(?:install|uninstall|launch|run|dev(?!\s+(?:build|generate)))|\bidevice\w*|\bpymobiledevice3\b|\bdevicectl\b|\bios-deploy\b|\badb\s+(?:install|push)\b`, 'i'), 'nothing is installed on this computer or on a phone'],
  [new RegExp(START + String.raw`(?:gh|netlify|supabase|vercel|firebase|wrangler|scp|sftp|ssh)(?:\.exe|\.cmd)?\s`, 'i'), 'nothing is published or sent anywhere'],
  [/\b(?:npm|pnpm|yarn|bun)(?:\.cmd)?\s+(?:publish|install|i|ci|add|update|exec)\b|\b(?:npx|bunx)(?:\.cmd)?\s|\b(?:pip3?|winget|choco|scoop|apt(?:-get)?|brew|port|cargo|gem)(?:\.exe)?\s+(?:install|upgrade|add)\b/i, 'no downloads or installs'],
  [/\btaskkill\b[^;|\n]*\/IM\b|\bStop-Process\b[^;|\n]*-Name\b|\bpkill\b|\bkillall\b|\bwsl(?:\.exe)?\s+--?(?:shutdown|terminate|t|unregister)\b|\b(?:shutdown|logoff|Restart-Computer|Stop-Computer)(?:\.exe)?\b/i, 'only stop programs you started, by their number'],
  [/-e(?:nc|ncodedcommand)?\s+[A-Za-z0-9+/=]{24,}|\bbase64\b[^;\n]*\|\s*(?:ba|z)?sh\b|\bInvoke-Expression\b|\biex\b/i, 'commands must be readable'],
  [/\bschtasks\b|\bRegister-ScheduledTask\b|\bsetx\b|\breg(?:\.exe)?\s+(?:add|delete|import)\b|\bSet-ItemProperty\b|\bNew-Service\b|\bSet-ExecutionPolicy\b|\bnetsh\b|\bicacls\b/i, 'Windows settings are not changed'],
  [new RegExp(FIRST + String.raw`(?:sudo|launchctl|crontab|osascript|pmset|diskutil|csrutil|spctl|tccutil|scutil|networksetup|systemsetup|softwareupdate|defaults\s+(?:write|delete|import|rename))\b`, 'i'), 'Mac settings and administrator rights are off limits'],
  [new RegExp(FIRST + String.raw`security\s+[a-z]`, 'i'), 'the Keychain and its passwords are off limits'],
  [new RegExp(START + String.raw`claude(?:\.exe)?["']?\s`, 'i'), 'no second Claude outside these rules'],
];

const words = (s) => s.match(/"[^"]*"|'[^']*'|[^\s"']+/g) ?? [];
const isPath = (w) => /^["']?(?:[a-z]:[\\/]|\/|~|\\\\|\$HOME|\$\{HOME\}|\$env:|%)|(?:^|["'\\/])\.\.(?:[\\/"']|$)/i.test(w);
const LOCAL = String.raw`(?:localhost|127\.0\.0\.1|\[::1\])`;

function judgeCommand(raw, ctx) {
  const { write, temp, worktree } = ctx;
  for (const p of ctx.never ?? []) if (new RegExp(p, 'i').test(raw)) return `the settings forbid this (${p})`;
  // A commit message may mention any command; a message that itself runs one stays in.
  let cmd = raw.replace(/(\s-m\s+)("(?:[^"`$]|\\.)*"|'[^']*')/g, '$1MSG');
  if (ctx.platform !== 'win32') cmd = cmd.replaceAll('\\ ', SPACE);
  for (const [re, why] of NEVER) if (re.test(cmd)) return why;

  for (const [call] of cmd.matchAll(/\b(?:curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm)(?:\.exe)?\b[^;|&\n]*/gi)) {
    // A local address may come from a name set earlier in the same command, as in B=http://127.0.0.1:80; curl "$B/x".
    const byName = call.includes('$') && new RegExp(LOCAL, 'i').test(cmd) && !new RegExp(String.raw`https?:\/\/(?!${LOCAL})`, 'i').test(cmd);
    if (!byName && !new RegExp(LOCAL, 'i').test(call)) return 'web requests only to this computer';
  }

  const at = (p) => norm(p, ctx);
  const moved = [...cmd.matchAll(/(?:^|[\s;&|(])(?:cd|pushd|Set-Location|Push-Location|sl|-C|--git-dir[= ]|--work-tree[= ])\s*("[^"]*"|'[^']*'|[^\s;&|)]+)/gi)].map((m) => m[1]);
  const awayFrom = (roots) => !inside(at('.'), roots, ctx) || moved.some((p) => /[$%]/.test(p.replace(/^["']?\$(?:HOME|\{HOME\})/, '')) || !inside(at(p), roots, ctx));
  if (git(String.raw`(?:add|commit|apply|checkout|switch|restore|reset|rm|mv|revert)(?![\w-])`).test(cmd) && awayFrom([worktree])) return 'Git changes are only made in this run\'s own copy';

  const refusal = `write only inside ${worktree} or ${temp[0]}`;
  for (const part of cmd.replace(/\bgit\s+(rm|mv)\b/gi, 'git-$1').split(/&&|\|\||[;|\n]/)) {
    const del = part.match(/(?:^|[\s("'`{])(?:rm|rmdir|rd|del|erase|unlink|shred|Remove-Item|ri|Clear-Content)(?:\.exe)?\s+(.*)$/i);
    if (del) {
      const targets = words(del[1]).filter((w) => !/^(-|\d?>)/.test(w) && !(ctx.platform === 'win32' && /^\/[a-z]$/i.test(w)));
      if (!targets.length || targets.some((t) => /[$%*]/.test(t.replace(/^["']?\$(?:HOME|\{HOME\})/, '')) || !inside(at(t), temp, ctx))) return `delete only inside ${temp[0]}, by exact name`;
    }
    const outs = [...part.matchAll(/(?<![<=\-\d])\d?>>?\s*("[^"]*"|'[^']*'|[^\s;&|)]+)/g)].map((m) => m[1]).filter((p) => !/^(&\d?|\/dev\/|\$null|nul$)/i.test(p));
    const copy = part.match(/(?:^|[\s("'`{])(cp|copy|xcopy|robocopy|rsync|ditto|sed(?=\s(?:.*\s)?(?:-[a-z]*i|--in-place))|mv|move|ln|mklink|tee|touch|mkdir|truncate|chmod|chown|Copy-Item|Move-Item|Out-File|Set-Content|Add-Content|New-Item|Rename-Item)(?:\.exe)?\s+(.*)$/i);
    if (copy) {
      // A copy only writes to its last name; the others may move, replace or create every path they name.
      const named = words(copy[2]).filter((w) => !/^-|^\d?>/.test(w));
      outs.push(...(/^(cp|copy|xcopy|rsync|ditto|sed|ln|Copy-Item)$/i.test(copy[1]) ? named.slice(-1) : named));
    }
    if (outs.some((p) => isPath(p) && !inside(at(p), write, ctx))) return refusal;
    if (outs.some((p) => !isPath(p)) && awayFrom(write)) return refusal;
  }
  return null;
}

/** Returns the reason an action is refused, or null when these rules have nothing against it.
 *  ctx: { cwd, home, platform, worktree, write: [folders], temp: [folders], never: [patterns] } */
export function judge(tool, input, ctx) {
  if (/^mcp__/.test(tool)) return 'connected services are off';
  if (/^(Write|Edit|MultiEdit|NotebookEdit)$/.test(tool)) {
    const p = input?.file_path ?? input?.notebook_path;
    if (!p) return 'no file named';
    const full = norm(p, ctx);
    if (!inside(full, ctx.write, ctx)) return `write only inside ${ctx.worktree} or ${ctx.temp[0]}`;
    if (/[\\/]\.git([\\/]|$)/.test(full)) return 'Git\'s own files are not edited';
    return null;
  }
  if (/^(Bash|PowerShell|Monitor)$/.test(tool)) return judgeCommand(String(input?.command ?? ''), ctx);
  if (/^(Agent|Task)$/.test(tool) && /fable/i.test(String(input?.model ?? ''))) return 'Fable can run on paid credits';
  return null;
}
