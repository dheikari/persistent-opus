// Claude Code runs this before every action of an unattended run. It refuses what the rules in lib.mjs forbid.
// A fault in here refuses the action too (exit code 2). If this file cannot even start, "onFailure": "block" in the
// settings that persistent-opus.mjs writes makes Claude Code refuse the action.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { judge } from './lib.mjs';

try {
  const call = JSON.parse(fs.readFileSync(0, 'utf8'));
  const { PERSISTENT_WORKTREE: worktree, PERSISTENT_RUNDIR: rundir, PERSISTENT_NEVER: never } = process.env;
  if (!worktree || !rundir) throw new Error('the folders of this run are not set');
  const reason = judge(call.tool_name, call.tool_input, {
    cwd: call.cwd || worktree, home: os.homedir(), platform: process.platform, worktree,
    write: [worktree, rundir], temp: [path.join(rundir, 'tmp')], never: JSON.parse(never || '[]'),
  });
  if (reason) {
    const what = call.tool_input?.command ?? call.tool_input?.file_path ?? '';
    fs.appendFileSync(path.join(rundir, 'refused.jsonl'), JSON.stringify({ at: new Date().toISOString(), tool: call.tool_name, what: String(what).slice(0, 400), reason }) + '\n');
    console.log(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny',
      permissionDecisionReason: `Rule of this unattended run: ${reason}. Do not look for a way around it; note it in PROGRESS.md and go on with what is allowed.` } }));
  }
} catch (e) {
  console.error(`The guard failed, so this action is refused: ${e.message}`);
  process.exit(2);
}
