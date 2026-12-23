// Runs the real program against throwaway Git projects with a stand-in for Claude. Each test has its own folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(HERE);
const PROGRAM = path.join(ROOT, 'persistent-opus.mjs');
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const until = async (what, ms = 60000) => { for (const t = Date.now(); Date.now() - t < ms; await new Promise((r) => setTimeout(r, 50))) if (what()) return true; return false; };

const made = [];
const folder = (name) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), name)); made.push(dir); return dir; };
// After a failure the folders stay, so that they can be looked at.
process.on('exit', (code) => { if (!code) for (const dir of made) { try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch { /* still in use */ } } });

function project(repo) {
  fs.mkdirSync(repo);
  git(repo, 'init', '-qb', 'main'); git(repo, 'config', 'user.email', 't@example.test'); git(repo, 'config', 'user.name', 'T');
  fs.writeFileSync(path.join(repo, 'a.txt'), 'one\n'); fs.writeFileSync(path.join(repo, '.gitignore'), 'secret.txt\nnode_modules/\nmedia/\n');
  git(repo, 'add', 'a.txt', '.gitignore');
  execFileSync('git', ['commit', '-qm', 'first'], { cwd: repo, env: { ...process.env, GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z' } });
}
function setup(plan, over = {}, jobOver = {}) {
  const dir = folder('persistent ä-');
  const repo = path.join(dir, 'project'); project(repo);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'two\n'); fs.writeFileSync(path.join(repo, 'uusi tiedosto ö.txt'), 'x\n'); fs.writeFileSync(path.join(repo, 'secret.txt'), 's\n');
  fs.writeFileSync(path.join(dir, 'plan.json'), JSON.stringify(plan));
  const cfg = { name: 't1', stopAt: new Date(Date.now() + 120000).toISOString(), lastStartMinutes: 0, keepAwake: false,
    claude: [process.execPath, path.join(HERE, 'fake-claude.mjs')], tickMs: 100, graceMs: 200, retryMs: 300, recheckMs: 200, jobs: [{ name: 'demo', repo, task: 'Build the thing', quietMinutes: 0, ...jobOver }], ...over };
  const config = path.join(dir, 'config.json');
  fs.writeFileSync(config, JSON.stringify(cfg));
  const start = (env = {}) => {
    const child = spawn(process.execPath, [PROGRAM, config], { env: { ...process.env, FAKE_DIR: dir, CLAUDECODE: '1', ANTHROPIC_API_KEY: 'not-a-key', ...env } });
    let text = ''; child.stdout.on('data', (d) => { text += d; }); child.stderr.on('data', (d) => { text += d; });
    return { child, end: new Promise((res) => child.on('close', (code) => res({ code, text }))) };
  };
  const file = (...f) => path.join(dir, ...f);
  const calls = () => { try { return fs.readFileSync(file('calls.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l)); } catch { return []; } };
  return { dir, repo, cfg, config, start, run: (env) => start(env).end, calls, file, report: (name = 't1') => fs.readFileSync(file('runs', name, 'REPORT.md'), 'utf8'), wt: file('work', 'demo-t1'), has: (f) => fs.existsSync(file(f)) };
}
const more = { state: 'continue', summary: 'half' }, done = { state: 'done', summary: 'all of it' };

test('runner', { concurrency: 10, timeout: 180000 }, async (t) => {
  // ONLY=text runs the matching tests; planted-faults.mjs uses it.
  const T = (name, fn, options = {}) => (new RegExp(process.env.ONLY ?? '.').test(name) ? t.test(name, options, fn) : null);
  await Promise.all([
    T('works piece by piece on a snapshot and leaves the project alone', async () => {
      const s = setup([{ commit: 'b.txt', status: more }, { commit: 'c.txt', status: done }], {}, { leaveOut: ['^scratch'], copies: ['node_modules', { name: 'media', skip: '\\.sqlite' }], never: ['x'] });
      for (const d of ['media', 'node_modules', 'node_modules/tool']) fs.mkdirSync(path.join(s.repo, d));
      for (const f of ['scratch.txt', 'media/v.mp4', 'media/live.sqlite', 'node_modules/tool/run.js']) fs.writeFileSync(path.join(s.repo, f), 'x');
      if (process.platform !== 'win32') fs.symlinkSync('tool/run.js', path.join(s.repo, 'node_modules', 'link'));
      const picture = () => git(s.repo, 'status', '--porcelain') + git(s.repo, 'rev-parse', 'main'), before = picture();
      const r = await s.run();
      assert.equal(r.code, 0, r.text); assert.equal(s.calls().length, 2, r.text); assert.equal(picture(), before);
      const inCopy = (f) => fs.existsSync(path.join(s.wt, f));
      assert.equal(git(s.repo, 'show', 'persistent/t1-demo~2:a.txt').trim(), 'two');
      for (const f of ['uusi tiedosto ö.txt', 'media/v.mp4', 'node_modules/tool/run.js']) assert.ok(inCopy(f), `${f} is missing`);
      for (const f of ['secret.txt', 'scratch.txt', 'media/live.sqlite']) assert.ok(!inCopy(f), `${f} was copied`);
      assert.ok(!fs.lstatSync(path.join(s.wt, 'node_modules')).isSymbolicLink());
      if (process.platform !== 'win32') assert.equal(fs.readlinkSync(path.join(s.wt, 'node_modules', 'link')), 'tool/run.js');
      assert.deepEqual(git(s.repo, 'log', '--format=%s', '-2', 'persistent/t1-demo').trim().split('\n'), ['Add c.txt', 'Add b.txt']);
      assert.match(s.report(), /demo: finished/); assert.match(s.report(), /Add b\.txt/); assert.ok(!s.has('running.lock'));
      const [a, b] = s.calls(); assert.deepEqual(a.leaked, []); assert.equal(a.advisorOff, '1'); assert.match(a.prompt, /Build the thing/); assert.equal(a.args[a.args.indexOf('--model') + 1], 'claude-opus-5-6');
      assert.ok(a.args.includes('--session-id')); assert.ok(!b.args.includes('--resume')); assert.equal(fs.realpathSync.native(a.cwd), fs.realpathSync.native(s.wt));
      // The guard is wired in, blocks when it breaks, and its command line works in a real shell.
      const [hook] = a.settings.hooks.PreToolUse[0].hooks; assert.equal(a.settings.hooks.PreToolUse[0].matcher, '*'); assert.equal(hook.onFailure, 'block');
      const g = spawnSync(hook.command, { shell: true, encoding: 'utf8', input: JSON.stringify({ tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: s.wt }), env: { ...process.env, PERSISTENT_WORKTREE: s.wt, PERSISTENT_RUNDIR: s.dir } });
      assert.match(g.stdout, /"deny"/, g.stderr);
    }),
    T('stops at paid usage, waits for the reset and resumes the same conversation', async () => {
      const s = setup([{ do: 'limit', resetIn: 8 }, { status: done }]);
      const r = await s.run(); const [a, b] = s.calls();
      assert.equal(s.calls().length, 2, r.text); assert.ok(!s.has('KEPT-RUNNING'), 'Claude kept running on paid credits');
      assert.equal(b.args[b.args.indexOf('--resume') + 1], a.args[a.args.indexOf('--session-id') + 1]);
      assert.ok(b.at >= Number(fs.readFileSync(s.file('full-until'), 'utf8')) * 1000, 'resumed before the reset');
      // One pause that ends at the reset, not many short ones that keep asking.
      assert.match(s.report(), /Pauses for the usage limit: 1 /); assert.match(s.report(), /Times paid usage was detected and stopped: 1/); assert.match(s.report(), /demo: finished/);
    }),
    T('pauses at 98 %, before paid usage starts', async () => {
      const s = setup([{ do: 'limit', used: 0.98, paid: false }, { status: done }]);
      const r = await s.run();
      assert.equal(s.calls().length, 2, r.text); assert.ok(!s.has('KEPT-RUNNING')); assert.match(s.report(), /Pauses for the usage limit: 1/);
    }),
    T('a full window at the start is waited out before any real run', async () => {
      const s = setup([{ status: done }]); const reset = Math.ceil(Date.now() / 1000) + 6; fs.writeFileSync(s.file('full-until'), String(reset));
      await s.run(); assert.equal(s.calls().length, 1); assert.ok(s.calls()[0].probed, 'started without a check'); assert.ok(s.calls()[0].at >= reset * 1000);
    }),
    T('does not wait for a reset that comes after the stop time', async () => {
      const s = setup([{ do: 'limit', resetIn: 3600 }], { stopAt: new Date(Date.now() + 60000).toISOString() }); await s.run();
      assert.match(s.report(), /resets only at .* after the stop time/);
    }),
    T('ends at the stop time, even in the middle of a run', async () => {
      const s = setup([{ do: 'hang' }], { stopAt: new Date(Date.now() + 15000).toISOString() });
      const t0 = Date.now(); await s.run(); assert.ok(Date.now() - t0 < 45000); assert.match(s.report(), /It ended because it was/); assert.match(s.report(), /in progress/);
    }),
    T('the stop command ends it, with everything Claude started', async () => {
      const s = setup([{ do: 'hang' }]); const { end } = s.start(); assert.ok(await until(() => s.has('helper')));
      const helper = Number(fs.readFileSync(s.file('helper'), 'utf8')); assert.ok(alive(helper));
      const stop = () => spawnSync(process.execPath, [PROGRAM, 'stop', s.config], { encoding: 'utf8' }).stdout;
      const t0 = Date.now(); assert.match(stop(), /Stopping/); await end;
      assert.ok(Date.now() - t0 < 40000); assert.match(s.report(), /you stopped it/); assert.ok(await until(() => !alive(helper), 10000), 'a program Claude started is still running');
      assert.match(stop(), /not running/); assert.ok(!s.has('STOP'));
    }),
    T('Ctrl+C ends Claude too', async () => {
      const s = setup([{ do: 'hang' }]); const { child, end } = s.start(); assert.ok(await until(() => s.has('helper')));
      child.kill('SIGINT'); await end; assert.match(s.report(), /you stopped it/); assert.ok(await until(() => !alive(Number(fs.readFileSync(s.file('helper'), 'utf8'))), 10000));
    }, { skip: process.platform === 'win32' && 'Windows cannot send Ctrl+C to another program' }),
    T('a job without results is given up after three runs, and the next job still runs', async () => {
      const s = setup([{ do: 'crash' }, {}, {}, { status: done }]);
      s.cfg.jobs.push({ ...s.cfg.jobs[0], name: 'second' }); fs.writeFileSync(s.config, JSON.stringify(s.cfg));
      const r = await s.run(); assert.equal(s.calls().length, 4, r.text); assert.match(s.report(), /demo: waits for you/); assert.match(s.report(), /second: finished/); assert.match(s.report(), /boom/);
    }),
    T('stops the job when its work turns up in main', async () => {
      const s = setup([{ commit: 'b.txt', moveMain: true, status: more }, { status: done }]);
      await s.run(); assert.equal(s.calls().length, 1); assert.match(s.report(), /STOPPED: refs\/heads\/main now holds this job's work/);
    }),
    T('does not repeat what someone else is doing: a commit', async () => {
      const s = setup([{ commit: 'b.txt', otherCommit: true, status: more }, { status: done }]);
      await s.run(); assert.equal(s.calls().length, 1); assert.match(s.report(), /someone else has changed this project since the copy was made: main\./); assert.match(s.report(), /demo: waits for you/);
      await s.run(); assert.equal(s.calls().length, 2, 'starting again should go on'); assert.match(s.report(), /demo: finished/);
    }),
    T('does not repeat what someone else is doing: an edited file', async () => {
      const s = setup([]); fs.writeFileSync(s.file('plan.json'), JSON.stringify([{ commit: 'b.txt', otherEdit: path.join(s.repo, 'a.txt'), status: more }, { status: done }]));
      await s.run(); assert.equal(s.calls().length, 1); assert.match(s.report(), /since the copy was made: a\.txt\./);
    }),
    ...[['another mode', { mode: 'default' }, /Auto mode was not available/], ['another model', { model: 'claude-haiku-5-5' }, /the model was claude-haiku-5-5/], ['an API key', { key: 'ANTHROPIC_API_KEY' }, /billed by use/]]
      .map(([what, step, says]) => T(`refuses ${what}`, async () => { const s = setup([{ do: 'hang', ...step }]); await s.run(); assert.match(s.report(), says); assert.equal(s.calls().length, 1); })),
    T('does not start when the plan limits cannot be seen', async () => {
      const s = setup([{ status: done }]); fs.writeFileSync(s.file('no-limits'), 'x');
      await s.run(); assert.equal(s.calls().length, 0); assert.match(s.report(), /did not report how full your plan is/);
    }),
    T('starts nothing new shortly before the stop time', async () => {
      const s = setup([{ status: done }], { lastStartMinutes: 5, name: undefined });
      await s.run(); assert.equal(s.calls().length, 0); assert.match(s.report(new Date(s.cfg.stopAt).toLocaleDateString('sv-SE')), /too little time left/);
    }),
    T('a project that is not quiet yet lets the next one go first, then takes its turn', async () => {
      const s = setup([{ status: done }, { status: done }]); const busy = s.file('busy'); project(busy);
      fs.writeFileSync(path.join(busy, 'a.txt'), 'three\n'); const almost = Date.now() / 1000 - 35; fs.utimesSync(path.join(busy, 'a.txt'), almost, almost);
      s.cfg.jobs.unshift({ ...s.cfg.jobs[0], name: 'first', repo: busy, quietMinutes: 1 }); fs.writeFileSync(s.config, JSON.stringify(s.cfg));
      const r = await s.run(); assert.match(r.text, /first: not yet/);
      assert.deepEqual(s.calls().map((c) => path.basename(c.cwd)), ['demo-t1', 'first-t1']); assert.match(s.report(), /first: finished/); assert.match(s.report(), /demo: finished/);
    }),
    T('says everything that is wrong with the settings at once', async () => {
      const s = setup([], { stopAt: 'later' }, { copies: ['nothing-here'], leaveOut: ['('] });
      s.cfg.jobs.push({ repo: s.file('gone'), task: 'x' }, { repo: s.repo, task: 'missing.md' }, { repo: s.repo }); fs.writeFileSync(s.config, JSON.stringify(s.cfg));
      const r = await s.run({ FAKE_VERSION: '2.1.99' }); assert.equal(r.code, 1);
      for (const says of [/"stopAt" must be/, /this is 2\.1\.99/, /nothing-here, which is not/, /Invalid regular expression/, /gone does not exist/, /missing\.md is missing/, /"task" is missing/, /two jobs have this name/]) assert.match(r.text, says);
      assert.ok(!s.has('runs')); assert.ok(!s.has('running.lock'));
    }),
    T('keeps the computer awake while it runs, and only then', async () => {
      const s = setup([{ do: 'hang' }], { keepAwake: true }); const { end } = s.start(); assert.ok(await until(() => s.has('helper')));
      const { awake } = JSON.parse(fs.readFileSync(s.file('runs', 't1', 'state.json'), 'utf8')); assert.ok(alive(awake), 'the helper is not running');
      fs.writeFileSync(s.file('STOP'), ''); await end; assert.ok(await until(() => !alive(awake), 10000), 'the helper is still running');
    }, { skip: !['win32', 'darwin'].includes(process.platform) && 'only for Windows and Mac' }),
  ]);
});

test('the guard as Claude Code calls it', async (t) => {
  const dir = folder('guard-');
  const call = (input, env = {}) => spawnSync(process.execPath, [path.join(ROOT, 'guard.mjs')], { input, encoding: 'utf8', env: { ...process.env, PERSISTENT_WORKTREE: dir, PERSISTENT_RUNDIR: dir, ...env } });
  const bash = (command) => JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: fs.realpathSync(dir) });
  await t.test('refuses and writes it down', () => {
    assert.equal(JSON.parse(call(bash('git push')).stdout).hookSpecificOutput.permissionDecision, 'deny'); assert.match(fs.readFileSync(path.join(dir, 'refused.jsonl'), 'utf8'), /git push/);
  });
  await t.test('follows the owner\'s own rules', () => assert.match(call(bash('curl localhost:4000'), { PERSISTENT_NEVER: '[":4000"]' }).stdout, /"deny"/));
  await t.test('stays silent on what is allowed', () => { for (const c of ['node --test', 'git add a.txt', `rm "${path.join(dir, 'tmp', 'x')}"`]) { const r = call(bash(c)); assert.equal(r.status, 0); assert.equal(r.stdout, '', c); } });
  await t.test('refuses when it is broken', () => { assert.equal(call('not json').status, 2); assert.equal(call(bash('ls'), { PERSISTENT_WORKTREE: '' }).status, 2); assert.equal(call(bash('ls'), { PERSISTENT_NEVER: '["("]' }).status, 2); });
});
