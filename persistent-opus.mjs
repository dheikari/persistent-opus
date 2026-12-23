// Persistent Opus: keeps Claude Code working through a list of jobs, waits out the plan's usage limit and carries on.
// Start: node persistent-opus.mjs [config.json]        Stop: node persistent-opus.mjs stop [config.json]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { limitFrom, cleanEnv, nextStep, stopTime, atLeast, changedNames } from './lib.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WINDOWS = process.platform === 'win32';
const CLAUDE_VERSION = '2.1.295'; // the first one that refuses an action when the guard itself breaks
const args = process.argv.slice(2);
const stopping = args[0] === 'stop';
const CONFIG = path.resolve(args[stopping ? 1 : 0] ?? path.join(HERE, 'config.json'));
const home = (p) => path.resolve(path.dirname(CONFIG), String(p).replace(/^~(?=[\\/]|$)/, () => os.homedir()));
const read = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch { return ''; } };
const readJson = (f) => { try { return JSON.parse(read(f)); } catch { return null; } };
const say = (...lines) => fs.writeSync(1, lines.join('\n') + '\n');
const quit = (...lines) => { say(...lines); process.exit(1); };

if (!fs.existsSync(CONFIG)) quit(`There is no ${CONFIG}.`, 'Copy config.example.json to config.json and fill it in. The README shows how.');
let cfg;
try { cfg = JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch (e) { quit(`${CONFIG} cannot be read: ${e.message}`, 'In folder names, use / and not \\.'); }

const BASE = fs.realpathSync.native(path.dirname(CONFIG));
const STOP = path.join(BASE, 'STOP');
const LOCK = path.join(BASE, 'running.lock');
const other = Number(read(LOCK));
const running = other > 0 && (() => { try { process.kill(other, 0); return true; } catch (e) { return e.code === 'EPERM'; } })();
if (stopping) {
  if (running) fs.writeFileSync(STOP, '');
  say(running ? 'Stopping. It ends within a few seconds, and finished work is kept.' : 'Persistent Opus is not running.');
  process.exit(0);
}
if (running) quit(`It is already running (process ${other}). If that is wrong, delete ${LOCK}.`);

const stopAt = stopTime(cfg.stopAt);
const lastStart = (cfg.lastStartMinutes ?? 30) * 60000;
const model = cfg.model ?? 'claude-opus-5-6';
const pauseAt = cfg.pauseAt ?? 0.97;
const tick = cfg.tickMs ?? 3000;
const claude = [].concat(cfg.claude ?? 'claude');
const day = (t) => new Date(t).toLocaleDateString('sv-SE');
const clock = (t = Date.now()) => new Date(t).toTimeString().slice(0, 5);
const when = (t) => (day(t) === day(Date.now()) ? clock(t) : `${day(t)} ${clock(t)}`);
// The name follows the day it stops, so that a restart after midnight still carries on with the same run.
const NAME = String(cfg.name ?? (Number.isFinite(stopAt) ? day(stopAt) : 'run'));
const RUNS = path.join(BASE, 'runs', NAME);

function git(cwd, list, extraEnv = {}) {
  const r = spawnSync('git', list, { cwd, encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', ...extraEnv }, maxBuffer: 64e6, windowsHide: true });
  if (r.status !== 0) throw new Error(`git ${list[0]}: ${(r.stderr || r.error?.message || '').trim().slice(0, 300)}`);
  return r.stdout;
}

/** Everything that would go wrong later, said now while someone is at the computer. */
function problems() {
  const out = [];
  if (!Number.isFinite(stopAt)) out.push('"stopAt" must be a time such as "07:00", or a full date such as "2027-01-31T07:00".');
  else if (stopAt <= Date.now()) out.push('"stopAt" is in the past.');
  if (!(pauseAt > 0 && pauseAt <= 1)) out.push('"pauseAt" must be between 0 and 1, for example 0.97.');
  const v = spawnSync(claude[0], [...claude.slice(1), '--version'], { encoding: 'utf8', timeout: 60000, windowsHide: true });
  const version = /\d+\.\d+\.\d+/.exec(v.stdout ?? '')?.[0];
  if (!version) out.push('Claude Code was not found. Install it, or write the full path of the program as "claude" in the settings.');
  else if (!atLeast(version, CLAUDE_VERSION)) out.push(`Claude Code ${CLAUDE_VERSION} or newer is needed, and this is ${version}. Run: claude update`);
  if (!Array.isArray(cfg.jobs) || !cfg.jobs.length) { out.push('"jobs" is empty: add at least one.'); return out; }
  const names = new Set();
  for (const job of cfg.jobs) {
    const repo = home(job.repo ?? '');
    job.name = String(job.name ?? path.basename(repo)).replace(/[^\p{L}\p{N}_-]+/gu, '-');
    const bad = (s) => out.push(`${job.name}: ${s}`);
    if (names.has(job.name.toLowerCase())) bad('two jobs have this name. Give one of them another "name".');
    names.add(job.name.toLowerCase());
    if (!job.repo || !fs.existsSync(repo)) { bad(`the folder ${job.repo ? repo : 'in "repo"'} does not exist.`); continue; }
    try { job.repo = path.resolve(git(repo, ['rev-parse', '--show-toplevel']).trim()); } catch { bad(`${repo} is not a Git project. Run "git init" there and make a first commit.`); continue; }
    try { git(job.repo, ['rev-parse', '--verify', 'HEAD']); } catch { bad('the project has no commit yet. Make a first one.'); }
    try { git(job.repo, ['var', 'GIT_COMMITTER_IDENT']); } catch { bad('Git does not know your name yet. Set user.name and user.email with "git config --global".'); }
    if (!job.task || typeof job.task !== 'string') bad('"task" is missing: write what Claude should do, or the name of an .md file that says it.');
    else if (!taskOf(job)) bad(`the task file ${home(job.task)} is missing or empty.`);
    job.copies = (job.copies ?? []).map((c) => (typeof c === 'string' ? { name: c } : c));
    for (const c of job.copies) if (!fs.existsSync(path.join(job.repo, c.name))) bad(`"copies" names ${c.name}, which is not in the project.`);
    for (const p of [...(job.leaveOut ?? []), ...(job.never ?? []), ...job.copies.map((c) => c.skip ?? '')]) { try { new RegExp(p); } catch (e) { bad(e.message); } }
  }
  return out;
}
/** The task is read again for every run, so it can be improved while the program works. */
function taskOf(job) { return (/\.md$/i.test(job.task) ? read(home(job.task)) : job.task).trim(); }

let interrupted = false;
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) { try { process.on(s, () => { interrupted = true; }); } catch { /* not on this system */ } }
const over = () => (interrupted || fs.existsSync(STOP) ? 'you stopped it' : Date.now() >= stopAt ? `it was ${clock(stopAt)}` : null);
/** Waits, but no longer than the program should live. */
async function pause(ms) {
  for (const until = Date.now() + ms; Date.now() < until && !over();) await new Promise((r) => setTimeout(r, Math.min(tick, Math.max(20, until - Date.now()))));
}
const log = (s) => { const line = `${clock()}  ${s}`; console.log(line); fs.appendFileSync(path.join(RUNS, 'log.txt'), line + '\n'); };

const state = { started: Date.now(), waits: [], paid: 0, ended: null, usage: null, awake: null, jobs: {} };
const block = (job, note, short = note) => { const s = state.jobs[job.name]; s.state = 'blocked'; s.notes.push(note); log(`${job.name}: ${short}`); };

// ---------- what others do in the same project ----------
/** Every folder of a project except the private copies made here: the project itself and other worktrees of it. */
const folders = (repo) => git(repo, ['worktree', 'list', '--porcelain']).split('\n\n').filter((b) => b.trim() && !b.includes('\nbranch refs/heads/persistent/') && !/\n(?:bare|prunable)/.test(b))
  .map((b) => b.split('\n')[0].slice('worktree '.length)).filter((d) => fs.existsSync(d));
/** Changed files of a folder, as { status, file, time }. */
const changes = (dir) => git(dir, ['status', '--porcelain', '-z', '-uall', '--no-renames']).split('\0').filter(Boolean).map((l) => {
  const file = l.slice(3); let time = 0;
  try { time = fs.statSync(path.join(dir, file)).mtimeMs; } catch { /* a deleted file */ }
  return { status: l.slice(0, 2), file, time };
});
const refs = (repo) => Object.fromEntries(git(repo, ['for-each-ref', '--format=%(objectname) %(refname)']).split('\n').filter(Boolean).map((l) => [l.slice(l.indexOf(' ') + 1), l.split(' ')[0]]).filter(([n]) => !n.startsWith('refs/heads/persistent/')));

/** A picture of everything others can change here, to be compared with a later one. */
function others(repo) {
  const out = {};
  for (const [name, id] of Object.entries(refs(repo))) if (!name.startsWith('refs/remotes/')) out[name.replace(/^refs\/(?:heads|tags)\//, '')] = id;
  // A new file nobody tracks yet counts once. Its later changes do not: it may be the log of a running program.
  for (const dir of folders(repo)) for (const c of changes(dir)) out[path.relative(repo, path.join(dir, c.file)) || c.file] = c.status === '??' ? c.status : `${c.status} ${c.time}`;
  return out;
}

/** Can this job take its next piece now? A job that others have moved on with is stopped instead of done twice. */
function ready(job) {
  const s = state.jobs[job.name];
  try {
    if (s.prepared) {
      const moved = changedNames(s.others, others(job.repo));
      if (!moved.length) return true;
      block(job, `Stopped before the next piece, because someone else has changed this project since the copy was made: ${moved.slice(0, 3).join(', ')}${moved.length > 3 ? ` and ${moved.length - 3} more` : ''}. Compare the two first, so that nothing is done twice. Starting the program again goes on anyway.`,
        'someone else is working in this project, job stopped');
      return false;
    }
    const quiet = job.quietMinutes ?? 10;
    const commits = git(job.repo, ['for-each-ref', '--format=%(committerdate:unix) %(refname)', 'refs/heads']).split('\n').filter((l) => l && !l.includes(' refs/heads/persistent/')).map((l) => Number(l.split(' ')[0]) * 1000);
    const ago = Math.floor((Date.now() - Math.max(0, ...commits, ...folders(job.repo).flatMap(changes).map((c) => c.time))) / 60000);
    if (ago >= quiet) return true;
    if (!s.reason) log(`${job.name}: not yet. Something changed there ${ago} min ago, and it starts after ${quiet} quiet minutes`);
    s.reason = `the project had not been quiet for ${quiet} minutes`;
  } catch (e) { block(job, `Stopped by a fault: ${e.message}`, e.message); }
  return false;
}

// ---------- one project: a private copy on its own branch ----------
/** Saves the project as it stands, uncommitted work included, as the first commit of a new branch. The project's own
 *  files, index and branches are not touched: the snapshot is made in a separate index file. */
function prepare(job) {
  const s = state.jobs[job.name];
  fs.mkdirSync(path.join(s.dir, 'tmp'), { recursive: true });
  if (!fs.existsSync(s.worktree)) {
    const head = git(job.repo, ['rev-parse', 'HEAD']).trim();
    const files = changes(job.repo).map((c) => c.file).filter((f) => !(job.leaveOut ?? []).some((re) => new RegExp(re).test(f)));
    s.base = head;
    if (files.length) {
      const index = { GIT_INDEX_FILE: path.join(s.dir, 'tmp', 'snapshot-index') };
      git(job.repo, ['read-tree', 'HEAD'], index);
      const list = path.join(s.dir, 'tmp', 'snapshot-files');
      fs.writeFileSync(list, files.join('\0'));
      git(job.repo, ['--literal-pathspecs', 'add', `--pathspec-from-file=${list}`, '--pathspec-file-nul'], index);
      const tree = git(job.repo, ['write-tree'], index).trim();
      s.base = git(job.repo, ['commit-tree', tree, '-p', head, '-m', `Baseline: uncommitted work as it stood on ${day(Date.now())}`]).trim();
    }
    git(job.repo, ['branch', s.branch, s.base]);
    git(job.repo, ['worktree', 'add', s.worktree, s.branch]);
    s.snapshotFiles = files.length;
  }
  // Files Git does not hold but the project needs. Real copies, never links: a link would let a run change the originals.
  // "verbatim" keeps the short links inside node_modules pointing into the copy instead of back at the original.
  for (const c of job.copies) {
    fs.cpSync(path.join(job.repo, c.name), path.join(s.worktree, c.name), { recursive: true, verbatimSymlinks: true, mode: fs.constants.COPYFILE_FICLONE, filter: (p) => !c.skip || !new RegExp(c.skip, 'i').test(p) });
  }
  s.others = others(job.repo);
  s.prepared = true; s.state = 'working';
  const progress = path.join(s.dir, 'PROGRESS.md');
  if (!fs.existsSync(progress)) fs.writeFileSync(progress, `# ${job.name}: progress\n\nNothing done yet.\n\n## For you\n\n`);
  log(`${job.name}: private copy ready on branch ${s.branch}${s.snapshotFiles ? ` (${s.snapshotFiles} uncommitted files included)` : ''}`);
}

/** Names of branches, tags and remote branches that changed since `before` and now hold this job's own work. */
function leaked(job, before) {
  const s = state.jobs[job.name], now = refs(job.repo);
  const own = s.snapshotFiles ? s.base : git(job.repo, ['rev-list', '--reverse', `${s.base}..${s.branch}`]).split('\n')[0];
  return own ? changedNames(before, now).filter((n) => now[n] && spawnSync('git', ['merge-base', '--is-ancestor', own, now[n]], { cwd: job.repo, windowsHide: true }).status === 0) : [];
}

// ---------- one Claude run ----------
const BASIC = ['-p', '--permission-prompts', 'none', '--permission-mode', 'auto', '--strict-mcp-config', '--output-format', 'stream-json', '--verbose'];
const OFF = ['CronCreate', 'RemoteTrigger', 'PushNotification', 'SendToProject', 'SendUserFile', 'EnterWorktree', 'ExitWorktree', 'AskUserQuestion', 'ScheduleWakeup'];

function killTree(pid) {
  if (WINDOWS) { spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }); return; }
  // What Claude started may sit in process groups of its own, so follow the parents instead.
  const pairs = (spawnSync('ps', ['-A', '-o', 'pid=', '-o', 'ppid='], { encoding: 'utf8' }).stdout ?? '').split('\n').map((l) => l.trim().split(/\s+/).map(Number));
  const all = [pid];
  for (const p of all) all.push(...pairs.filter(([, parent]) => parent === p).map(([child]) => child));
  for (const p of all) { try { process.kill(p, 'SIGKILL'); } catch { /* already gone */ } }
}

/** Runs Claude once and watches its output. Ends it at once on a limit, paid usage, a stop or the stop time. */
function run({ args: extra, prompt, cwd, env, raw, expect }) {
  return new Promise((resolve) => {
    const out = { sessionId: null, limit: null, ended: null, result: null, seen: false, problem: null };
    // The advisor is switched off because it can run on a model that costs extra.
    const child = spawn(claude[0], [...claude.slice(1), ...BASIC, ...extra], { cwd, env: cleanEnv(process.env, { CLAUDE_CODE_DISABLE_ADVISOR_TOOL: '1', ...env }), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const sink = raw ? fs.createWriteStream(raw, { flags: 'a' }) : null;
    const answers = new Set();
    let buf = '', err = '', last = Date.now(), finished = false;
    const end = (why, problem) => { if (!out.ended) { out.ended = why; out.problem = problem ?? null; killTree(child.pid); } };
    const timer = setInterval(() => {
      const why = over();
      if (why) end(why);
      else if (Date.now() - last > (cfg.silentMinutes ?? 60) * 60000) end('silent');
    }, tick);
    const line = (l) => {
      if (!l.trim()) return;
      sink?.write(l + '\n');
      let e; try { e = JSON.parse(l); } catch { return; }
      last = Date.now();
      if (e.session_id && !e.parent_tool_use_id) out.sessionId = e.session_id;
      if (e.type === 'system' && e.subtype === 'init') {
        if (e.apiKeySource && e.apiKeySource !== 'none') end('problem', 'Claude Code is signed in with an API key, which is billed by use. Sign in with your Claude plan instead: run claude and type /login');
        if (e.permissionMode !== 'auto') end('problem', `Claude Code's Auto mode was not available (it started in "${e.permissionMode}" mode). Update Claude Code and check that your plan has Auto mode`);
        if (expect && !String(e.model).startsWith(expect)) end('problem', `the model was ${e.model}, not ${expect}`);
      }
      if (e.type === 'assistant') {
        if (/fable/i.test(e.message?.model ?? '')) { state.paid++; end('problem', 'Fable was used, which can run on paid credits'); }
        answers.add(e.message?.id);
        if (!out.seen && answers.size > 5) end('problem', 'Claude Code did not report how full your plan is, so there is no telling when to pause');
      }
      const lim = limitFrom(e, pauseAt);
      if (lim?.windows.length) { out.seen = true; state.usage = { at: Date.now(), windows: lim.windows }; }
      if (lim?.stop) { out.limit = lim; end('limit'); }
      if (e.type === 'result') out.result = e;
    };
    child.stdout.setEncoding('utf8').on('data', (d) => { buf += d; const p = buf.split('\n'); buf = p.pop(); p.forEach(line); });
    child.stderr.setEncoding('utf8').on('data', (d) => { err = (err + d).slice(-2000); });
    child.stdin.on('error', () => {});
    child.stdin.end(prompt);
    const close = () => {
      if (finished) return; finished = true;
      clearInterval(timer); line(buf); sink?.end();
      if (!out.result) out.ended ??= over(); // Ctrl+C on a Mac reaches Claude as well
      if (!out.result && !out.ended) out.problem ??= err.trim() || 'Claude ended without an answer';
      if (!out.limit && out.result?.is_error && /limit/i.test(out.result.result ?? '')) out.limit = { stop: true, paid: false, resetsAt: null, windows: [] };
      resolve(out);
    };
    child.on('error', (e) => { out.problem = e.message; close(); });
    child.on('close', close);
    child.on('exit', () => setTimeout(close, 5000).unref()); // something Claude started can hold the pipe open
  });
}

/** Waits until the plan has room. Asks the cheapest model one tiny question to find out. False when the program should end. */
async function waitForRoom(known) {
  for (let limit = known; !over();) {
    if (limit) {
      if (limit.paid) state.paid++;
      const until = (limit.resetsAt ?? Date.now() + (cfg.retryMs ?? 300000)) + (cfg.graceMs ?? 60000);
      const full = limit.windows.filter((w) => w.resetsAt === limit.resetsAt).map((w) => w.name.replaceAll('_', ' ')).join(', ');
      const what = `Usage limit${full ? ` (${full})` : ''}${limit.paid ? ', paid credits were about to be used' : ''}`;
      if (until >= stopAt) { log(`${what}: it resets at ${when(until)}, after the stop time`); state.ended = `the usage limit resets only at ${when(until)}, after the stop time`; return false; }
      state.waits.push({ from: Date.now(), until });
      log(`${what}: waiting until ${when(until)}`);
      report();
      await pause(until - Date.now());
      if (over()) return false;
    }
    const r = await run({ args: ['--model', cfg.probeModel ?? 'haiku', '--tools', '', '--no-session-persistence'], prompt: 'Reply with the single word OK.', cwd: RUNS });
    if (over()) return false;
    limit = r.limit;
    if (limit) continue;
    const why = r.problem ?? (r.result?.is_error ? String(r.result.result).slice(0, 200) : !r.seen ? 'Claude Code did not report how full your plan is, so there is no telling when to pause. Is it signed in with a Claude plan?' : r.ended);
    if (!why) { if (known) log('There is room again, carrying on'); return true; }
    // At the start someone is there to read it. Later on it may be a short break in the connection.
    if (!known) { log(`Cannot start: ${why}`); state.ended = `it could not start: ${why}`; return false; }
    log(`Could not check the usage (${why}), trying again soon`);
    await pause(cfg.retryMs ?? 300000);
  }
  return false;
}

const promptFor = (job, s) => `This is an unattended run started by Persistent Opus. Nobody can answer questions before it ends at ${when(stopAt)}.

<job>
${taskOf(job)}
</job>

1. Read ${path.join(s.dir, 'PROGRESS.md')} (what earlier runs did) and look at git status: an earlier run may have been cut off in the middle.
2. You are in ${s.worktree} on branch ${s.branch}, a private copy of the project. Do the NEXT unfinished piece of the job, completely: the change itself, its tests and documents, and the checks. Choose a piece that fits in about an hour.
3. Commit it on this branch, naming each file. The owner allows commits on this branch by starting this program. Never push or merge.
4. Update PROGRESS.md: what is done and how it was checked, what was not checked, what comes next, and under the heading "## For you" what the owner must decide or look at, in plain words.
5. Last of all write ${path.join(s.dir, 'status.json')}: {"state": "continue" | "done" | "blocked", "summary": "one plain sentence", "next": "the next piece"}. Then end your turn; a fresh run takes the next piece.

"done" only when every item of the job is finished and you have reread the job and looked once more for faults in the work. "blocked" only when nothing in the job can go on without the owner.
A guard refuses some actions. Never work around a refusal: note it and go on with what is allowed. Do not call the advisor tool or Fable: they can cost money. Temporary files go in ${path.join(s.dir, 'tmp')}. Do not edit memory files or skills; put lessons in PROGRESS.md. Commit finished work as you go, because the run is cut off at the stop time.`;

const quoted = (p) => (WINDOWS ? `"${p}"` : `'${p.replaceAll("'", "'\\''")}'`);

/** One run of one job. Returns the limit it ran into, or null. */
async function work(job) {
  const s = state.jobs[job.name];
  if (!s.prepared) prepare(job);
  const statusFile = path.join(s.dir, 'status.json');
  const resuming = Boolean(s.resume);
  if (!resuming) { s.runs++; s.runStarted = Date.now(); }
  const id = s.resume ?? randomUUID();
  const settings = path.join(s.dir, 'settings.json');
  const guard = { type: 'command', command: `${quoted(process.execPath)} ${quoted(path.join(HERE, 'guard.mjs'))}`, timeout: 30, onFailure: 'block' };
  fs.writeFileSync(settings, JSON.stringify({ hooks: { PreToolUse: [{ matcher: '*', hooks: [guard] }] } }));
  log(`${job.name}: ${resuming ? 'resuming' : 'starting'} run ${s.runs}`);
  report();
  const before = refs(job.repo);
  const r = await run({
    args: ['--model', model, ...(cfg.effort ? ['--effort', cfg.effort] : []), '--settings', settings, '--add-dir', s.dir, ...(job.readDirs ?? []).map(home), '--disallowedTools', OFF.join(','), resuming ? '--resume' : '--session-id', id],
    cwd: s.worktree, env: { PERSISTENT_WORKTREE: s.worktree, PERSISTENT_RUNDIR: s.dir, PERSISTENT_NEVER: JSON.stringify(job.never ?? []) }, raw: path.join(s.dir, `run-${s.runs}.jsonl`), expect: model,
    prompt: resuming ? 'You were paused by a usage limit or a long silence and are now resumed. Check what state the files are in, then carry on with the same piece and finish it as asked.' : promptFor(job, s),
  });
  s.resume = null;
  const out = leaked(job, before);
  if (out.length) { block(job, `STOPPED: ${out.join(', ')} now holds this job's work. If you did not merge or push it yourself, look into it before you go on.`, 'its work turned up outside its own branch, job stopped'); return null; }
  if (r.limit) { s.resume = r.sessionId ?? id; return r.limit; }
  if (r.ended === 'silent' && !s.wasSilent) { s.wasSilent = true; s.resume = r.sessionId ?? id; log(`${job.name}: silent too long, resuming`); return null; }
  if (r.ended === 'problem') { block(job, r.problem); return null; }
  if (r.problem) s.notes.push(r.problem);
  if (r.ended && r.ended !== 'silent') return null; // stopped, or the stop time
  s.wasSilent = false;
  const fresh = fs.existsSync(statusFile) && fs.statSync(statusFile).mtimeMs >= s.runStarted;
  const status = fresh ? readJson(statusFile) : null;
  const n = nextStep({ status, isError: Boolean(r.result?.is_error) || !r.result, blanks: s.blanks, runs: s.runs, maxRuns: job.maxRuns ?? 12 });
  s.blanks = n.blanks; s.summary = status?.summary ?? s.summary;
  if (n.why) s.notes.push(`Stopped: ${n.why}`);
  if (n.action !== 'continue') s.state = n.action;
  log(`${job.name}: run ${s.runs} ended, ${n.action}${status?.summary ? `: ${status.summary}` : ' (no status written)'}`);
  return null;
}

// ---------- the report, rewritten after every step ----------
const STATES = { waiting: 'not started', working: 'in progress', done: 'finished', blocked: 'waits for you' };
function report() {
  const out = [`# Persistent Opus, ${NAME}`, '', `Updated ${when(Date.now())}. ${state.ended ? `It ended because ${state.ended}.` : 'It is still running.'}`, '',
    `- Pauses for the usage limit: ${state.waits.length}${state.waits.map((w) => ` · ${clock(w.from)}–${clock(w.until)}`).join('')}`,
    `- Times paid usage was detected and stopped: ${state.paid}`];
  if (state.usage) out.push(`- Usage last seen (${clock(state.usage.at)}): ${state.usage.windows.map((w) => `${w.name.replaceAll('_', ' ')} ${Math.round(w.used * 100)} %`).join(', ')}`);
  for (const job of cfg.jobs) {
    const s = state.jobs[job.name];
    out.push('', `## ${job.name}: ${STATES[s.state]}`, '');
    if (s.prepared) {
      let commits = '', left = '';
      try { commits = git(s.worktree, ['log', '--reverse', '--format=- `%h` %s', `${s.base}..${s.branch}`]).trim(); left = git(s.worktree, ['status', '--short']).trim(); } catch (e) { left = e.message; }
      out.push(`Branch \`${s.branch}\`, folder \`${s.worktree}\`, ${s.runs} runs.`, '', s.summary ?? 'No summary yet.', '', '**Commits**', '', commits || 'None.');
      if (left) out.push('', `**Not committed:** ${left.split('\n').length} changed files are still in that folder.`);
    } else out.push(s.reason ? `It did not start: ${s.reason}.` : 'Its turn did not come.');
    const refused = read(path.join(s.dir, 'refused.jsonl')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
    if (refused.length) out.push('', `**Refused by the guard:** ${refused.length}`, ...[...new Set(refused.map((x) => x.reason))].map((x) => `- ${x}`));
    if (s.notes.length) out.push('', '**Notes**', '', ...s.notes.map((n) => `- ${n}`));
    const forYou = read(path.join(s.dir, 'PROGRESS.md')).split(/^## For you\s*$/m)[1]?.split(/^## /m)[0].trim();
    if (forYou) out.push('', '**For you**', '', forYou);
  }
  fs.writeFileSync(path.join(RUNS, 'REPORT.md'), out.join('\n') + '\n');
  fs.writeFileSync(path.join(RUNS, 'state.json'), JSON.stringify(state, null, 1));
}

/** Keeps the computer awake for as long as this program lives. The screen may turn off; a closed lid still sleeps. */
function keepAwake() {
  if (cfg.keepAwake === false || !(WINDOWS || process.platform === 'darwin')) return null;
  const helper = WINDOWS
    ? spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'keep-awake.ps1'), String(process.pid)], { stdio: 'ignore', windowsHide: true })
    : spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' });
  helper.on('error', (e) => log(`The computer may fall asleep: ${e.message}`));
  state.awake = helper.pid;
  return helper;
}

async function main() {
  const wrong = problems();
  if (wrong.length) quit('It did not start. Fix these first:', ...wrong.map((p) => `- ${p}`));
  fs.mkdirSync(RUNS, { recursive: true });
  fs.rmSync(STOP, { force: true });
  fs.writeFileSync(LOCK, String(process.pid));
  let awake;
  try {
    const before = readJson(path.join(RUNS, 'state.json'))?.jobs ?? {};
    for (const job of cfg.jobs) {
      const s = state.jobs[job.name] = { runs: 0, blanks: 0, notes: [], state: 'waiting', prepared: false, ...before[job.name],
        dir: path.join(RUNS, job.name), worktree: path.join(BASE, 'work', `${job.name}-${NAME}`), branch: `persistent/${NAME}-${job.name}` };
      // Starting again is the owner's word that a stopped job may go on.
      if (s.state === 'blocked') { s.state = s.prepared ? 'working' : 'waiting'; s.blanks = 0; }
      if (s.prepared) s.others = others(job.repo);
    }
    awake = keepAwake();
    log(`Persistent Opus started: ${cfg.jobs.map((j) => j.name).join(', ')}. It stops at ${when(stopAt)}`);
    let limit = null, first = true;
    while (!over()) {
      if (limit || first) { if (!(await waitForRoom(limit))) break; limit = null; first = false; }
      const open = cfg.jobs.filter((j) => ['waiting', 'working'].includes(state.jobs[j.name].state));
      if (!open.length) { state.ended = 'every job is finished or waits for you'; break; }
      // A paused run is finished before anything else starts. Otherwise the list is in order of importance.
      let job = open.find((j) => state.jobs[j.name].resume);
      if (!job && stopAt - Date.now() < lastStart) { state.ended = `there was too little time left to start another piece (less than ${lastStart / 60000} minutes)`; break; }
      job ??= open.find(ready);
      if (!job) { report(); await pause(cfg.recheckMs ?? 60000); continue; }
      try { limit = await work(job); } catch (e) { block(job, `Stopped by a fault: ${e.message}`, e.message); }
      report();
    }
    state.ended ??= over() ?? 'it finished';
  } finally {
    awake?.kill();
    fs.rmSync(LOCK, { force: true });
    fs.rmSync(STOP, { force: true });
    report();
    log(`Ended: ${state.ended}. Report: ${path.join(RUNS, 'REPORT.md')}`);
  }
}
await main();
