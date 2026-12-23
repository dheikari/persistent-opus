// Proves that the tests can fail: plants one fault at a time in a throwaway copy and expects a failing test each time.
// Run: node test/planted-faults.mjs   (about three minutes; the first line is the control without a fault, which must pass)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PROGRAM = 'persistent-opus.mjs';
const RULES = '^$'; // the fault is in lib.mjs or guard.mjs, whose own tests always run
const faults = [ // name, the program tests it concerns, file, code, faulty code
  ['control, no fault', '.', PROGRAM, '', ''],
  ['paid usage is not noticed', 'paid usage', 'lib.mjs', 'stop: paid || rejected || full.length > 0', 'stop: false'],
  ['no pause at 97 %', '98 %', 'lib.mjs', "w.status === 'rejected' || w.used >= pauseAt", "w.status === 'rejected'"],
  ['a pause starts a new conversation', 'paid usage', PROGRAM, 'if (r.limit) { s.resume = r.sessionId ?? id; return r.limit; }', 'if (r.limit) return r.limit;'],
  ['the reset is not waited for', 'paid usage', PROGRAM, 'const until = (limit.resetsAt ??', 'const until = (null ??'],
  ['it waits for a reset after the stop time', 'after the stop time', PROGRAM, 'if (until >= stopAt)', 'if (false)'],
  ['no check for room at the start', 'at the start', PROGRAM, 'if (limit || first)', 'if (limit)'],
  ['missing plan limits are accepted', 'cannot be seen', PROGRAM, ': !r.seen ?', ': false ?'],
  ['an API key is accepted', 'API key', PROGRAM, "e.apiKeySource && e.apiKeySource !== 'none'", 'false'],
  ['another mode is accepted', 'another mode', PROGRAM, "e.permissionMode !== 'auto'", 'false'],
  ['a stop does not end a run', 'stop time, even|stop command', PROGRAM, 'if (why) end(why);', 'if (false) end(why);'],
  ['programs Claude started live on', 'stop command', PROGRAM, ...(process.platform === 'win32' ? ["'/T', '/F'", "'/F'"] : ['for (const p of all) all.push(', 'for (const p of []) all.push('])],
  ['a new piece starts just before the stop time', 'shortly before', PROGRAM, 'stopAt - Date.now() < lastStart', 'false'],
  ['uncommitted work is left out', 'snapshot', PROGRAM, 'if (files.length) {', 'if (false) {'],
  ['a skipped file is copied', 'snapshot', PROGRAM, "!c.skip || !new RegExp(c.skip, 'i').test(p)", 'true'],
  ['a guard that cannot start lets things through', 'snapshot', PROGRAM, ", onFailure: 'block'", ''],
  ['its own work in main goes unnoticed', 'turns up in main', PROGRAM, 'if (out.length) {', 'if (false) {'],
  ['the work of others goes unnoticed', 'someone else', PROGRAM, 'if (!moved.length) return true;', 'return true;'],
  ['a busy project is started at once', 'not quiet', PROGRAM, 'if (ago >= quiet) return true;', 'return true;'],
  ['the computer may fall asleep', 'awake', PROGRAM, 'awake = keepAwake();', 'awake = null;'],
  ['an old Claude Code is accepted', 'settings at once', PROGRAM, '!atLeast(version, CLAUDE_VERSION)', 'false'],
  ['session variables leak through', RULES, 'lib.mjs', "k === 'CLAUDE_CONFIG_DIR' || !/^(CLAUDE|ANTHROPIC|AI_AGENT)/i.test(k)", 'true'],
  ['a guard with a fault lets things through', RULES, 'guard.mjs', 'process.exit(2)', 'process.exit(0)'],
  ['writing after a move to another folder is allowed', RULES, 'lib.mjs', 'if (outs.some((p) => !isPath(p)) && awayFrom(write)) return refusal;', ''],
  ['sudo is allowed', RULES, 'lib.mjs', '(?:sudo|launchctl', '(?:launchctl'],
  ['the two names of the Mac\'s /tmp are different places', RULES, 'lib.mjs', ".replace(/^\\/private(?=\\/(?:tmp|var)(?:\\/|$))/i, '')", ''],
];
const count = (out, k) => Number(out.match(new RegExp(`^\\S+ ${k} (\\d+)`, 'm'))?.[1] ?? -1);
const tests = (cwd, only) => new Promise((res) => {
  let out = '';
  const c = spawn(process.execPath, ['--test', 'test/lib.test.mjs', ...(only === null ? [] : ['test/runner.test.mjs'])], { cwd, env: { ...process.env, ONLY: only ?? '' } });
  c.stdout.on('data', (d) => { out += d; });
  c.on('close', () => res(out));
});
const RULE_TESTS = count(await tests(ROOT, null), 'tests');

async function plant(i, [name, only, file, from, to]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `fault-${i}-`));
  fs.cpSync(ROOT, dir, { recursive: true, filter: (p) => !/[\\/](runs|work|\.git)([\\/]|$)/.test(p.slice(ROOT.length)) });
  if (from) {
    const p = path.join(dir, file), text = fs.readFileSync(p, 'utf8');
    if (text.split(from).length !== 2) return [name, 'NOT PLANTED'];
    fs.writeFileSync(p, text.replace(from, () => to));
  }
  const out = await tests(dir, only), n = (k) => count(out, k);
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  // Only a finished run that names failing tests counts as caught; a run that was cut off does not.
  return [name, n('tests') <= RULE_TESTS || n('cancelled') !== 0 ? 'DID NOT FINISH' : n('fail') > 0 ? `caught (${n('fail')} failing)` : `passed (${n('pass')})`, i ? '' : [...new Set(out.split('\n').filter((l) => /^\s*✖/.test(l)))].join('\n')];
}
const results = []; const queue = faults.map((f, i) => [i, f]);
await Promise.all(Array.from({ length: 5 }, async () => { for (let j; (j = queue.shift());) results[j[0]] = await plant(...j); }));
for (const [name, r, failed] of results) console.log(`${r.padEnd(22)} ${name}${failed ? `\n${failed}` : ''}`);
const ok = results[0][1].startsWith('passed') && results.slice(1).every((r) => r[1].startsWith('caught'));
console.log(ok ? 'ALL FAULTS CAUGHT' : 'SOMETHING SLIPPED THROUGH');
process.exitCode = ok ? 0 : 1;
