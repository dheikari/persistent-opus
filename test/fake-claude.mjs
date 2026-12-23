// Stands in for Claude in the tests. Each start takes the next step of the script in FAKE_DIR/plan.json.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';

const dir = process.env.FAKE_DIR, args = process.argv.slice(2);
if (args.includes('--version')) { console.log(`${process.env.FAKE_VERSION ?? '2.1.326'} (Claude Code)`); process.exit(0); }
const has = (a) => args.includes(a), val = (a) => args[args.indexOf(a) + 1];
const say = (o) => process.stdout.write(JSON.stringify({ session_id: has('--resume') ? val('--resume') : val('--session-id'), ...o }) + '\n');
const until = path.join(dir, 'full-until');
const fullUntil = fs.existsSync(until) ? Number(fs.readFileSync(until, 'utf8')) : 0;
const event = (used, reset, over = false) => say({ type: 'rate_limit_event', rate_limit_info: { status: over ? 'rejected' : 'allowed', resetsAt: reset, isUsingOverage: over, overageInUse: over, unifiedWindows: { five_hour: { utilization: used, resetsAt: reset, status: over ? 'rejected' : 'allowed' } } } });
const prompt = fs.readFileSync(0, 'utf8');

if (has('haiku')) {
  fs.writeFileSync(path.join(dir, 'probed'), 'x');
  say({ type: 'system', subtype: 'init', model: 'haiku', permissionMode: 'auto', apiKeySource: 'none' });
  if (Date.now() < fullUntil * 1000) { event(1.02, fullUntil, true); setTimeout(() => {}, 60000); }
  else { if (!fs.existsSync(path.join(dir, 'no-limits'))) event(0.01, 9999999999); say({ type: 'result', is_error: false, result: 'OK' }); }
} else {
  const planFile = path.join(dir, 'plan.json');
  const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'));
  const step = plan.shift() ?? { do: 'nothing' };
  fs.writeFileSync(planFile, JSON.stringify(plan));
  fs.appendFileSync(path.join(dir, 'calls.jsonl'), JSON.stringify({ args, prompt, cwd: process.cwd(), settings: JSON.parse(fs.readFileSync(val('--settings'), 'utf8')), probed: fs.existsSync(path.join(dir, 'probed')), leaked: Object.keys(process.env).filter((k) => /^(CLAUDE|ANTHROPIC)/i.test(k) && k !== 'CLAUDE_CODE_DISABLE_ADVISOR_TOOL'), advisorOff: process.env.CLAUDE_CODE_DISABLE_ADVISOR_TOOL, at: Date.now() }) + '\n');
  say({ type: 'system', subtype: 'init', model: step.model ?? val('--model'), permissionMode: step.mode ?? 'auto', apiKeySource: step.key ?? 'none' });
  if (step.commit) {
    fs.writeFileSync(step.commit, 'made by the run\n');
    execFileSync('git', ['add', step.commit]); execFileSync('git', ['commit', '-qm', `Add ${step.commit}`]);
  }
  if (step.moveMain) execFileSync('git', ['update-ref', 'refs/heads/main', 'HEAD']);
  // Stands for another session: a new commit on main that has nothing to do with this run.
  if (step.otherCommit) execFileSync('git', ['update-ref', 'refs/heads/main', execFileSync('git', ['commit-tree', 'main^{tree}', '-p', 'main', '-m', 'by someone else'], { encoding: 'utf8' }).trim()]);
  if (step.otherEdit) fs.writeFileSync(step.otherEdit, 'edited by someone else\n');
  if (step.status) fs.writeFileSync(path.join(process.env.PERSISTENT_RUNDIR, 'status.json'), JSON.stringify(step.status));
  if (step.do === 'limit') {
    const reset = Math.ceil(Date.now() / 1000) + (step.resetIn ?? 2);
    fs.writeFileSync(until, String(reset)); event(step.used ?? 1.01, reset, step.paid ?? true);
    setTimeout(() => fs.writeFileSync(path.join(dir, 'KEPT-RUNNING'), 'x'), 1500);
  } else if (step.do === 'hang') {
    // Something Claude started, in a process group of its own, must not outlive it either.
    const helper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 90000)'], { detached: true, stdio: 'ignore', windowsHide: true });
    fs.writeFileSync(path.join(dir, 'helper'), String(helper.pid));
    setTimeout(() => {}, 60000); // longer than the tests accept, shorter than their time limit
  } else if (step.do === 'crash') { process.stderr.write('boom'); process.exitCode = 3; }
  else say({ type: 'result', is_error: false, result: 'ok' });
}
