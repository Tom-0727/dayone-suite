import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const home = mkdtempSync('/tmp/dayone-suite-test-');
after(() => rmSync(home, { recursive: true, force: true }));
const root = new URL('../', import.meta.url);
const installed = join(home, '.agents/skills/dayone-suite');
const cli = join(installed, 'scripts/dayone.mjs');
const env = { PATH: process.env.PATH, HOME: home };
function install(from = root.href) {
  execFileSync('sh', [fileURLToPath(new URL('install.sh', root))], {
    cwd: home,
    env: { ...env, DAYONE_SKILL_BASE_URL: from },
    stdio: 'pipe',
  });
}
install();

test('installation has one entry and all linked guides, upgrades survive a failed download', () => {
  const files = readdirSync(installed, { recursive: true });
  assert.deepEqual(
    files.filter((name) => name.endsWith('SKILL.md')),
    ['SKILL.md'],
  );
  const skill = readFileSync(join(installed, 'SKILL.md'), 'utf8');
  for (const [, path] of skill.matchAll(/\]\((references\/[^)]+)\)/g))
    assert.ok(readFileSync(join(installed, path), 'utf8').length, path);
  const prior = join(installed, 'references/projects.md');
  writeFileSync(prior, 'obsolete');
  const entry = join(installed, 'SKILL.md');
  writeFileSync(entry, 'before');
  assert.throws(() => install(root.href + 'missing'));
  assert.equal(readFileSync(entry, 'utf8'), 'before');
  assert.ok(existsSync(prior));
  install();
  assert.equal(readFileSync(entry, 'utf8'), skill);
  assert.equal(existsSync(prior), false);
  const shell = skill.match(/```sh\n([^]+?)\n```/)[1];
  const help = execFileSync('sh', ['-c', shell + '\ndayone todo create --help'], {
    env,
    cwd: home,
    encoding: 'utf8',
  });
  assert.match(help, /--remind/);
  assert.doesNotMatch(help, /folder|progress|todo delete/);
});

const space = randomUUID(),
  member = randomUUID(),
  task = randomUUID(),
  todo = randomUUID();
const identity = {
  accountType: 'agent',
  name: '林',
  timezone: 'Asia/Singapore',
  todoPermission: 'manage',
  spaces: [{ id: space, name: '交付', memberId: member, grants: [] }],
};

async function fixture(t, respond, me = identity) {
  const calls = [];
  const server = createServer(async (req, res) => {
    let input = '';
    for await (const chunk of req) input += chunk;
    const { method, url } = req;
    const path = url.slice('/api/v1'.length);
    const call = {
      method,
      path,
      key: req.headers['idempotency-key'],
      body: input && JSON.parse(input),
    };
    calls.push(call);
    const value = path === '/me' ? me : respond(call, res);
    if (!res.destroyed) res.end(JSON.stringify(value));
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const token = randomUUID();
  function run(args, { fail = false, input = '' } = {}) {
    return new Promise((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [cli, ...args],
        {
          cwd: home,
          env: { ...env, DAYONE_TOKEN: token, DAYONE_URL: origin },
        },
        (error, stdout, stderr) => {
          try {
            assert.equal(error?.code ?? 0, fail ? 1 : 0, stderr);
            assert.equal(fail ? stdout : stderr, '');
            assert.ok(!(stdout + stderr).includes(token));
            resolve(JSON.parse(fail ? stderr : stdout));
          } catch (e) {
            reject(e);
          }
        },
      );
      child.stdin.end(input);
    });
  }
  return { calls, run, origin };
}

test('add-only grant, account time zone, and private receipt with no project context', async (t) => {
  const { run, calls } = await fixture(t, ({ body }) => ({ id: todo, ...body }), {
    ...identity,
    todoPermission: 'add',
  });
  assert.equal((await run(['me', 'todo'])).spaces, undefined);
  const added = await run([
    'todo',
    'create',
    '核对合同',
    '--date',
    '2027-05-03',
    '--remind',
    '15:00',
  ]);
  assert.equal(added.remindAt, '2027-05-03T07:00:00.000Z');
  await run(['todo', 'create', '整理资料']);
  await run(['todo', 'list', 'today'], { fail: true });
  const work = calls.filter((c) => c.path !== '/me');
  assert.deepEqual(
    work.map((c) => c.path),
    ['/todos', '/todos'],
  );
  assert.deepEqual(work[1].body, { title: '整理资料' });
});

test('calendar days and reminders respect skipped and repeated local times', async (t) => {
  const { run, calls } = await fixture(t, (c) => c.body, {
    ...identity,
    timezone: 'America/New_York',
  });
  for (const [date, time] of [
    ['2027-03-14', '02:30'],
    ['2027-11-07', '01:30'],
    ['2027-02-29', '09:00'],
  ])
    await run(['todo', 'create', '提醒', '--date', date, '--remind', time], { fail: true });
  assert.ok(calls.every((c) => c.method === 'GET'));
  const item = await run(['todo', 'create', '提醒', '--date', '2027-03-14', '--remind', '03:30']);
  assert.equal(item.remindAt, '2027-03-14T07:30:00.000Z');
});

test('private links keep the expected set and only accept trusted task URLs', async (t) => {
  const { run, calls, origin } = await fixture(t, (c) => c.body);
  const url = origin + '/tasks/' + task;
  const added = await run(['todo', 'create', '检查', '--task', url]);
  assert.deepEqual(added.taskIds, [task]);
  for (const ref of [
    'https://other.invalid/tasks/' + task,
    url + '?id=1',
    url + '#x',
    origin + '/x/../tasks/' + task,
  ])
    await run(['todo', 'create', '检查', '--task', ref], { fail: true });
  await run(['todo', 'update', todo, '{"taskIds":[]}'], { fail: true });
  const data = { taskIds: [], expectedTaskIds: [task] };
  await run(['todo', 'update', todo, '-'], { input: JSON.stringify(data) });
  assert.deepEqual(
    calls.filter((c) => c.method !== 'GET').map((c) => c.body),
    [added, data],
  );
});

test('summaries omit private details, full and legacy results retain them', async (t) => {
  const rows = [{ id: todo, title: '核对', notes: '仅自己可见', done: false }, { done: true }];
  const { run } = await fixture(t, () => rows);
  assert.deepEqual(await run(['todo', 'list', 'inbox', '--open']), [
    { id: todo, title: '核对', done: false },
  ]);
  assert.deepEqual(await run(['todo', 'list', 'inbox', '--full']), rows);
  assert.deepEqual(await run(['todos', 'inbox', '--json']), rows);
});

test('do not write under a human identity, ambiguous space or ambiguous assignee', async (t) => {
  for (const me of [
    { ...identity, accountType: 'human' },
    { ...identity, spaces: [...identity.spaces, ...identity.spaces] },
    identity,
  ]) {
    const { run, calls } = await fixture(t, () => [{ name: '林' }, { name: '林' }], me);
    const failure = await run(['task', 'create', '交付', '验收', '--assignee', '林'], {
      fail: true,
    });
    if (me === identity) assert.match(failure.error, /成员重名/);
    assert.ok(calls.every((c) => c.method === 'GET'));
  }
});

test('member lookups and assignee filters skip the board export', async (t) => {
  const path = '/spaces/' + space + '/members';
  const people = [{ id: member, name: '林', accountType: 'human', role: 'member' }];
  const { run, calls } = await fixture(t, (c) => (c.path === path ? people : []));
  assert.deepEqual(await run(['space', 'members', '交付']), people);
  assert.deepEqual(await run(['members', space]), people);
  assert.deepEqual(await run(['board', space, '--only', 'members']), people);
  await run(['task', 'list', '交付', '--assignee', '林']);
  const query = '/tasks?spaceId=' + space + '&assigneeId=' + member;
  await run(['task', 'list', '交付', '--assignee', member]);
  assert.deepEqual(
    calls.filter((c) => c.path !== '/me').map((c) => c.path),
    [path, path, path, path, query, query],
  );
});

test('resolve space and member within it, preserve parent and return usable links', async (t) => {
  const { run, calls, origin } = await fixture(t, (c) =>
    c.method === 'GET' ? [{ name: '林', id: member }] : { ...c.body, link: '/tasks/' + task },
  );
  const result = await run([
    'task',
    'create',
    '交付',
    '复核',
    '--assignee',
    '林',
    '--parent',
    origin + '/tasks/' + task,
  ]);
  assert.equal(calls.at(-2).path, '/spaces/' + space + '/members');
  assert.deepEqual(calls.at(-1).body, {
    spaceId: space,
    title: '复核',
    parentId: task,
    assigneeIds: [member],
  });
  assert.equal(result.link, origin + '/tasks/' + task);
  assert.deepEqual(await run(['space', 'members', space]), [{ name: '林', id: member }]);
  assert.equal(
    (await run(['task-create', JSON.stringify({ spaceId: space, title: '复核' })])).link,
    '/tasks/' + task,
  );
});

test('an uncertain publication retries once with identical content and key, never doubles targets', async (t) => {
  let first = true;
  const { run, calls } = await fixture(t, (c, res) => {
    if (first) {
      first = false;
      res.destroy();
    }
    return c.body;
  });
  await run(['progress', 'publish', '完成', '--task', task, '--space', space], { fail: true });
  await run(['progress', 'publish', '完成', '--task', task, '--task', task], { fail: true });
  await run(['progress', 'publish', '完成', JSON.stringify({ taskId: task }), '--space', space], {
    fail: true,
  });
  const result = await run(['progress', 'publish', '完成', '--task', task]);
  assert.deepEqual(result, { text: '完成', taskId: task });
  const writes = calls.filter((c) => c.method === 'POST');
  assert.equal(writes.length, 2);
  assert.ok(writes[0].key);
  assert.deepEqual(writes[0], writes[1]);
});

test('completion is explicit and a version conflict does not trigger a second write', async (t) => {
  const { run, calls } = await fixture(t, (c, res) => {
    res.statusCode = 409;
    return { error: '已更新', latest: { version: 4 } };
  });
  await run(['task', 'update', task, '3', '{"done":true}'], { fail: true });
  const err = await run(['task', 'complete', task, '3', '{"text":"已验收"}'], { fail: true });
  assert.equal(err.latest.version, 4);
  assert.deepEqual(
    calls.filter((c) => c.method === 'PATCH').map((c) => c.body),
    [{ version: 3, done: true, progress: { text: '已验收' } }],
  );
});

test('weekly progress uses the owner’s calendar and open risks stay unbounded', async (t) => {
  const { run, calls } = await fixture(t, () => [], {
    ...identity,
    timezone: 'Pacific/Kiritimati',
  });
  const { today, timezone } = await run(['me', 'project']);
  assert.equal(today, new Intl.DateTimeFormat('sv-SE', { timeZone: timezone }).format(new Date()));
  for (const week of ['this', 'last']) {
    await run(['progress', 'list', '交付', '--week', week]);
    const params = new URL(calls.at(-1).path, 'https://example.org').searchParams;
    const start = Date.parse(params.get('since'));
    const end = Date.parse(params.get('until'));
    const point = Date.parse(today) - (week === 'last' ? 7 : 0) * 86400000;
    assert.equal(new Date(start).getUTCDay(), 1);
    assert.equal(end - start, 6 * 86400000);
    assert.ok(start <= point && point <= end);
  }
  await run(['progress', 'list', '交付', '--week', 'this', '--since', '2027-01-01'], {
    fail: true,
  });
  await run(['progress', 'list', '交付', '--risk', 'open']);
  assert.equal(calls.at(-1).path, '/progress?spaceId=' + space + '&risk=open');
});

test('repeated service failure returns the original retry key and stops', async (t) => {
  const { run, calls } = await fixture(t, (_, res) => {
    res.statusCode = 503;
    return { error: '暂时不可用' };
  });
  const result = await run(['todo', 'create', '合同'], { fail: true });
  const writes = calls.filter((c) => c.method === 'POST');
  assert.equal(writes.length, 2);
  assert.equal(writes[0].key, result.retryKey);
  assert.deepEqual(writes[0], writes[1]);
  assert.ok(result.hint);
});
