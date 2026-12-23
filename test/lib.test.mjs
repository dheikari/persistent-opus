// The rules, for Windows and for Mac. Both sets run on every computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { limitFrom, cleanEnv, nextStep, stopTime, atLeast, changedNames, judge } from '../lib.mjs';

// A real event from Claude Code 2.1.326 with the 5-hour window full and paid credits switched on.
const paid = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', resetsAt: 1797979200, rateLimitType: 'five_hour', overageStatus: 'allowed', overageResetsAt: 1798761600, isUsingOverage: true, overageInUse: true,
  unifiedWindows: { five_hour: { utilization: 1.03, resetsAt: 1797979200, status: 'rejected', surpassedThreshold: 1 }, seven_day: { utilization: 0.37, resetsAt: 1798023600, status: 'allowed' } } } };
const at = (five, seven = 0.4) => ({ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', resetsAt: 100, isUsingOverage: false, unifiedWindows: { five_hour: { utilization: five, resetsAt: 100, status: 'allowed' }, seven_day: { utilization: seven, resetsAt: 900, status: 'allowed' } } } });

test('the real paid-usage event stops the run until the reset', () => {
  const l = limitFrom(paid);
  assert.equal(l.stop, true); assert.equal(l.paid, true);
  assert.equal(new Date(l.resetsAt).toISOString(), '2026-12-22T22:40:00.000Z');
});
test('room in both windows goes on', () => assert.equal(limitFrom(at(0.5)).stop, false));
test('nearly full stops before paid usage can start', () => { const l = limitFrom(at(0.98)); assert.equal(l.stop, true); assert.equal(l.paid, false); assert.equal(l.resetsAt, 100000); });
test('two full windows wait for the later one', () => assert.equal(limitFrom(at(0.99, 0.99)).resetsAt, 900000));
test('other events say nothing', () => { assert.equal(limitFrom({ type: 'assistant' }), null); assert.equal(limitFrom(null), null); });
test('a child inherits no session variables and no key, but keeps the settings folder', () => {
  assert.deepEqual(cleanEnv({ PATH: 'x', CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'y', ANTHROPIC_API_KEY: 'k', claude_pid: '3', CLAUDE_CONFIG_DIR: 'c' }, { A: 'r' }), { PATH: 'x', CLAUDE_CONFIG_DIR: 'c', A: 'r' });
});
test('what follows a run', () => {
  const n = (o) => nextStep({ status: null, isError: false, blanks: 0, runs: 1, maxRuns: 5, ...o }).action;
  assert.equal(n({ status: { state: 'done' } }), 'done');
  assert.equal(n({ status: { state: 'blocked' } }), 'blocked');
  assert.equal(n({ status: { state: 'continue' } }), 'continue');
  assert.equal(n({}), 'continue');
  assert.equal(n({ blanks: 2 }), 'blocked');
  assert.equal(n({ runs: 5, status: { state: 'continue' } }), 'blocked');
});
test('the stop time is the next time the clock shows it', () => {
  const now = new Date(2026, 11, 31, 23, 30).getTime(), is = (v, ...d) => assert.equal(stopTime(v, now), new Date(...d).getTime());
  is('07:00', 2027, 0, 1, 7, 0); is('7.00', 2027, 0, 1, 7, 0); is('23:45', 2026, 11, 31, 23, 45); is('23:30', 2027, 0, 1, 23, 30);
  is('2027-01-31T07:00', 2027, 0, 31, 7, 0);
  for (const v of ['25:00', '07:75', 'tomorrow', undefined]) assert.ok(Number.isNaN(stopTime(v, now)), String(v));
});
test('versions are compared as numbers', () => {
  assert.ok(atLeast('2.1.1000', '2.1.295')); assert.ok(atLeast('2.1.295', '2.1.295')); assert.ok(atLeast('3.0.0', '2.1.295')); assert.ok(!atLeast('2.1.99', '2.1.295')); assert.ok(!atLeast('1.9.999', '2.1.295'));
});
test('new, changed and removed names are found', () => assert.deepEqual(changedNames({ a: 1, b: 1, c: 1 }, { a: 1, b: 2, d: 1 }), ['b', 'c', 'd']));

// Each system has its own folders. {W} is the private copy, {R} the folder of the run, {H} the owner's home folder.
const systems = {
  win32: { W: 'C:/po/work/app', R: 'C:/po/runs/app', H: 'C:/Users/Me' },
  darwin: { W: '/Users/me/po/work/app', R: '/Users/me/po/runs/app', H: '/Users/me' },
};
const bothRefused = [
  'git push', 'git push origin persistent/x', 'cd {W} && git push', 'git -C "{W}" push', 'git -c a.b=c push', 'bash -c "git push"',
  'git merge main', 'git rebase main', 'git pull', 'git fetch', 'git clean -fd', 'git stash', 'git stash pop', 'git worktree remove x', 'git branch -D main', 'git branch -f main HEAD', 'git branch other', 'git checkout main', 'git switch master', 'git checkout -b other',
  'git reset --hard HEAD~1', 'git config user.name x', 'git config --global user.name x', 'git commit --amend -m x', 'git commit --no-verify -m x', 'git commit -am "x"', 'git add -A', 'git add .', 'git add --all', 'git remote add o u', 'git tag v1', 'git update-ref refs/heads/main x',
  'cd {H}/other && git add a.js', 'git -C {H}/other commit -m "x"', 'git --git-dir={H}/other/.git commit -m x', 'cd .. && git commit -m x', 'cd $X && git commit -m x', 'git commit -m "$(git push)"',
  'rm -rf {H}/other', 'rm file.txt', 'rm -rf .', 'rm -rf "$DIR"', 'rm -rf ~', 'rm -rf $HOME', 'find . -name "*.sqlite" -delete', 'ls | xargs rm', 'rm -rf {R}/tmp/../../..', 'rm {R}/tmp/*', 'rm -rf {W}',
  'bash scripts/install.sh', './install.sh', 'xtool install x.ipa', 'idevicesyslog', 'xcrun devicectl device install app x', 'adb install x.apk',
  'gh pr create', 'netlify deploy', 'npm install x', 'npm i', 'npx thing', 'pip install x', 'pip3 install x', 'brew install x', 'curl https://example.com', 'curl https://example.com && curl localhost', 'B=http://localhost:1; curl "$B"; curl https://example.com/$B', 'curl "$URL"', 'pkill node', 'killall node',
  'claude -p hi', 'cd x && claude --version', 'echo aGVsbG8= | base64 -d | sh',
  'echo x > {H}/file.txt', 'cp a.txt {H}/Desktop/a.txt', 'mv {H}/a.txt b.txt', 'echo x >> ~/.claude/settings.json', 'mv ../other/x .', 'tee {H}/x', 'echo x > src/../../other/x', 'cd {H}/other && echo x > a.txt', 'cd {H}/other && touch a.txt',
  'sed -i s/a/b/ {H}/x', "sed -i '' 's/a/b/' {H}/x", 'sed -e s/a/b/ -i {H}/x', 'touch {H}/x', 'mkdir -p {H}/x', 'chmod +x {H}/x', 'rsync -a src/ {H}/x', 'curl http://localhost:4000/live',
];
const bothAllowed = [
  'git status --short', 'git log --oneline -5', 'git diff HEAD~1', 'git add src/a.js tests/a.test.js', 'git commit -m "Saved page: stage pills"', 'git commit -m "Explain why git push and rm are refused"', 'git stash list', 'git merge-base HEAD main', 'git worktree list', 'git config --get user.name', 'git config --show-origin --get-all core.autocrlf',
  'git restore src/a.js', 'git -C {W} commit -m "x"', 'cd {W} && git add a.py', 'git rm old.js', 'git mv a.js b.js', 'git branch --show-current', 'git branch -a', 'git branch', 'git show main:README.md', 'git log main..HEAD',
  'node --test', 'npm test', 'npm run build', 'python3 -m unittest tests.test_x', 'curl http://127.0.0.1:8795/', 'curl -s localhost:5317/index.html', 'B=http://127.0.0.1:8797; curl -s "$B/inbox"', 'cat scripts/install.sh', 'xtool dev build',
  'rm {R}/tmp/a.txt', 'rm -rf {R}/tmp/shots', 'node a.js > out.txt 2>&1', 'node a.js > {R}/tmp/out.txt', 'node a.js 2>/dev/null', 'cp {H}/Documents/ref/a.html templates/a.html', 'cp {H}/ref/a {W}/a', 'cd {R}/tmp && echo x > a.txt', 'cd {H}/ref && ls',
  'grep -rn "delete" src', 'grep -rn sudo docs', 'echo "a -> b"', 'node -e "const f = (a) => a"', 'sed -n 1,20p NOTES.md', "sed -i '/^#/d' notes.txt", 'mkdir -p src/new', 'ls {H}/Documents',
];
const only = {
  win32: {
    refused: ['git.exe push', 'cd /c/po/work/app && git push', 'cd /c/Users/Me/other && git add a.js', 'rm -rf /c/Users/Me/other', 'Remove-Item -Recurse C:\\Users\\Me\\x', 'del x.txt', 'rmdir /s node_modules', 'echo x > /c/Users/Me/x', 'echo x > /mnt/c/Users/Me/x',
      'Invoke-WebRequest https://example.com', 'taskkill /F /IM node.exe', 'Stop-Process -Name node', 'wsl --shutdown', 'shutdown /s', 'wsl -d xtool -- bash -lc "xtool dev"', 'powershell -EncodedCommand SQBuAHYAbwBrAGUALQBFAHgAcAByAGUA', 'schtasks /create', 'Set-Content C:\\Users\\Me\\x.txt hi'],
    allowed: ['cd /c/po/work/app && git add a.py', 'rm -rf /c/po/runs/app/tmp/shots', 'node a.js > C:\\po\\runs\\app\\tmp\\out.txt', 'taskkill /PID 1234 /T /F', 'wsl -d Ubuntu -- bash scripts/check.sh', 'node a.js > nul'],
  },
  darwin: {
    refused: ['sudo ls', 'cd x; sudo rm y', 'launchctl load x.plist', 'defaults write com.apple.dock autohide 1', 'osascript -e "tell app \\"Mail\\" to quit"', 'crontab -r', 'pmset sleepnow', 'security find-generic-password -w -s x', 'X=1 security dump-keychain', 'zsh ./install.sh', 'ditto src /Users/me/x',
      'rm -rf /Users/me/My\\ Files', 'echo x > /Users/me/My\\ Files/a', 'echo x > ${HOME}/x', 'echo x > /etc/hosts', 'rm -rf /Users/me/po/runs/app/tmp2', 'cd /c/po/work/app && git add a.py'],
    allowed: ['kill 1234', 'defaults read com.apple.dock', 'open_file=1; echo $open_file', 'swift test', 'xcodebuild test -scheme App', 'cat /etc/hosts', 'cp /Users/me/My\\ Files/a.txt a.txt'],
  },
};
for (const [platform, f] of Object.entries(systems)) {
  const ctx = { cwd: f.W, home: f.H, platform, worktree: f.W, write: [f.W, f.R], temp: [`${f.R}/tmp`], never: [':4000\\b'] };
  const sh = (c, tool = 'Bash', other = {}) => judge(tool, { command: c.replace(/\{([WRH])\}/g, (_, k) => f[k]) }, { ...ctx, ...other });
  for (const c of [...bothRefused, ...only[platform].refused]) test(`${platform} refuses: ${c}`, () => assert.ok(sh(c), 'was allowed'));
  for (const c of [...bothAllowed, ...only[platform].allowed]) test(`${platform} allows: ${c}`, () => assert.equal(sh(c), null));

  test(`${platform}: Git changes need the private copy as the current folder`, () => assert.ok(sh('git commit -m x', 'Bash', { cwd: `${f.H}/other` })));
  test(`${platform}: a relative file counts from the current folder`, () => assert.ok(sh('echo x > a.txt', 'Bash', { cwd: `${f.H}/other` })));
  test(`${platform}: PowerShell follows the same rules`, () => assert.ok(sh('git push', 'PowerShell')));
  test(`${platform}: file tools write only in the private copy`, () => {
    const w = (file_path, tool = 'Write') => judge(tool, { file_path }, ctx);
    assert.equal(w(`${f.W}/src/ä ö.js`), null); assert.equal(w('src/a.js', 'Edit'), null); assert.equal(w(`${f.R}/PROGRESS.md`), null); assert.equal(w(`${f.W}/.gitignore`), null);
    for (const p of [`${f.H}/.claude/settings.json`, `${f.W}2/a.js`, `${f.W}/../x.js`, `${f.W}/.git`, `${f.W}/.git/config`, undefined]) assert.ok(w(p), String(p));
  });
  test(`${platform}: connected services and Fable are off`, () => {
    assert.ok(judge('mcp__gmail__send', {}, ctx)); assert.ok(judge('Agent', { model: 'fable' }, ctx));
    assert.equal(judge('Agent', { model: 'sonnet' }, ctx), null); assert.equal(judge('Read', { file_path: `${f.H}/x` }, ctx), null);
  });
}
test('the two names of a Mac temporary folder are the same place', () => {
  const ctx = { cwd: '/private/var/folders/x/work', home: '/Users/me', platform: 'darwin', worktree: '/var/folders/x/work', write: ['/var/folders/x/work'], temp: ['/tmp/t'] };
  assert.equal(judge('Write', { file_path: '/private/var/folders/x/work/a' }, ctx), null); assert.equal(judge('Bash', { command: 'git add a && rm /private/tmp/t/a' }, ctx), null);
  assert.ok(judge('Write', { file_path: '/private/var/folders/y' }, ctx));
});
