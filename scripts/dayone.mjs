#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir, hostname } from 'node:os';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';
import process from 'node:process';
import { URL, URLSearchParams } from 'node:url';

const DEFAULT_URL = 'https://app.dayone.atectix.com';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const dayRe = /^\d{4}-\d{2}-\d{2}$/;
const riskModes = new Set(['open', 'resolved', 'all']);
const boardSections = new Set(['members', 'folders', 'tasks', 'progress']);

function getConfigPath() {
  if (process.env.DAYONE_CONFIG) return process.env.DAYONE_CONFIG;
  const baseDir = process.env.XDG_CONFIG_HOME || join(homedir(), '.config');
  return join(baseDir, 'dayone', 'config.json');
}

function readConfig() {
  const path = getConfigPath();
  if (!existsSync(path)) return {};
  try {
    const data = JSON.parse(readFileSync(path, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) return {};
    return {
      url: typeof data.url === 'string' && data.url.trim() ? data.url.trim() : undefined,
      token: typeof data.token === 'string' && data.token.trim() ? data.token.trim() : undefined,
    };
  } catch {
    return {};
  }
}

function writeConfig(next) {
  const path = getConfigPath();
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify({ url: next.url, token: next.token }, null, 2) + '\n', {
    mode: 0o600,
  });
  try {
    chmodSync(path, 0o600);
  } catch {
    /* ignore platforms where chmod is unsupported */
  }
  return path;
}

function validateBaseUrl(rawUrl) {
  let base;
  try {
    base = new URL(rawUrl);
  } catch {
    throw Error('请设置受信任的 HTTPS 源或本机回环地址');
  }
  if (
    base.username ||
    base.password ||
    base.pathname !== '/' ||
    base.search ||
    base.hash ||
    !(
      base.protocol === 'https:' ||
      (base.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
    )
  ) {
    throw Error('请设置受信任的 HTTPS 源或本机回环地址');
  }
  return base;
}

function defaultAgentName() {
  const host = hostname()
    .replace(/\.local$/i, '')
    .trim();
  const label = host ? `Dayone CLI (${host})` : 'Dayone CLI';
  return label.slice(0, 40);
}

function tryOpenBrowser(url) {
  if (process.env.SSH_CONNECTION || process.env.CI) return false;
  try {
    const [cmd, args] =
      process.platform === 'darwin'
        ? ['open', [url]]
        : process.platform === 'win32'
          ? ['cmd', ['/c', 'start', '', url]]
          : ['xdg-open', [url]];
    const child = spawn(cmd, args, { detached: true, stdio: 'ignore' });
    child.on('error', () => {});
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function id(s) {
  if (typeof s !== 'string' || !uuid.test(s)) throw Error('无效 ID');
  return s;
}

function day(s) {
  if (
    typeof s !== 'string' ||
    !dayRe.test(s) ||
    s < '0001-01-01' ||
    !Number.isFinite(Date.parse(s)) ||
    new Date(s).toISOString().slice(0, 10) !== s
  )
    throw Error('日期须为有效的 YYYY-MM-DD');
  return s;
}

function parseJSON(input) {
  let data;
  try {
    data = JSON.parse(input === '-' ? readFileSync(0, 'utf8') : (input ?? '{}'));
  } catch {
    throw Error('请提供有效的 JSON 对象，复杂内容可用 - 从标准输入读取');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('需要 JSON 对象');
  return data;
}

function taskRef(raw, origin) {
  if (typeof raw !== 'string') throw Error('仅接受任务 UUID 或受信任站点的标准任务 URL');
  if (uuid.test(raw)) return raw;
  let target;
  try {
    target = new URL(raw);
  } catch {
    throw Error('仅接受任务 UUID 或受信任站点的标准任务 URL');
  }
  const parts = target.pathname.split('/');
  if (
    target.origin !== origin ||
    target.username ||
    target.password ||
    target.hash ||
    target.search ||
    parts.length !== 3 ||
    parts[1] !== 'tasks' ||
    raw !== origin + target.pathname
  )
    throw Error('仅接受任务 UUID 或受信任站点的标准任务 URL');
  return id(parts[2]);
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(20000),
    redirect: 'error',
  });
  const text = await response.text();
  let result;
  try {
    result = text ? JSON.parse(text) : {};
  } catch {
    if (response.ok) throw Error('Dayone 返回的结果无法识别');
    result = { error: response.statusText || 'Dayone 服务不可用' };
  }
  return { response, result };
}

async function handleLogin(values, config) {
  const base = validateBaseUrl(values.url || process.env.DAYONE_URL || config.url || DEFAULT_URL);
  const name = (values.name || defaultAgentName()).trim().slice(0, 40);
  const { response: startRes, result: start } = await fetchJson(
    base.origin + '/api/v1/device/start',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    },
  );
  if (!startRes.ok) {
    console.error(JSON.stringify({ ...start, status: startRes.status }));
    process.exitCode = 1;
    return;
  }

  const verification = new URL(start.verificationUrl);
  if (verification.origin !== base.origin || verification.username || verification.password)
    throw Error('授权地址与当前 Dayone 站点不符，请核对配置');
  const opened = values['no-open'] ? false : tryOpenBrowser(verification.href);
  console.log(
    JSON.stringify({
      status: 'pending',
      url: base.origin,
      verificationUrl: start.verificationUrl,
      userCode: start.userCode,
      expiresIn: start.expiresIn,
      browserOpened: opened,
    }),
  );

  const deadline = Date.now() + (start.expiresIn || 600) * 1000;
  const intervalMs = Math.max(1000, (start.interval || 2) * 1000);

  while (Date.now() < deadline) {
    await sleep(intervalMs);
    const { response: pollRes, result: poll } = await fetchJson(
      base.origin + '/api/v1/device/poll',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ deviceCode: start.deviceCode }),
      },
    );
    if (!pollRes.ok) {
      if (pollRes.status === 429) {
        await sleep(intervalMs);
        continue;
      }
      console.error(JSON.stringify({ ...poll, status: pollRes.status }));
      process.exitCode = 1;
      return;
    }
    if (poll.status === 'pending') continue;
    if (poll.status === 'denied') throw Error('授权已被拒绝');
    if (poll.status === 'expired') throw Error('授权已过期，请重新运行 login');
    if (poll.status === 'approved' && poll.token) {
      const configPath = writeConfig({ url: base.origin, token: poll.token });
      console.log(
        JSON.stringify({
          status: 'approved',
          url: base.origin,
          user: poll.user,
          agent: poll.agent,
          configPath,
        }),
      );
      return;
    }
  }
  throw Error('等待授权超时，请重新运行 login');
}

async function handleStatus(config) {
  const configPath = getConfigPath();
  const token = process.env.DAYONE_TOKEN || config.token;
  const source = process.env.DAYONE_TOKEN ? 'env' : config.token ? 'config' : 'none';
  const rawUrl = process.env.DAYONE_URL || config.url || DEFAULT_URL;
  if (!token) {
    console.log(JSON.stringify({ loggedIn: false, source, url: rawUrl, configPath }));
    return;
  }
  const base = validateBaseUrl(rawUrl);
  const { response, result } = await fetchJson(base.origin + '/api/v1/me', {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + token },
  });
  if (!response.ok) {
    console.log(
      JSON.stringify({
        loggedIn: false,
        source,
        url: base.origin,
        configPath,
        status: response.status,
        error: result.error,
      }),
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    JSON.stringify({
      loggedIn: true,
      source,
      url: base.origin,
      configPath,
      user: {
        id: result.userId,
        name: result.name,
        email: result.email,
        timezone: result.timezone,
      },
      accountType: result.accountType,
      todoPermission: result.todoPermission,
      spaces: result.spaces,
      spaceId: result.spaceId,
      memberId: result.memberId,
      agent: result.agent ?? null,
    }),
  );
}

function handleLogout() {
  const configPath = getConfigPath();
  let removed = false;
  if (existsSync(configPath)) {
    unlinkSync(configPath);
    removed = true;
  }
  console.log(JSON.stringify({ ok: true, removed, configPath }));
}

const groups = {
  me: '身份和权限',
  todo: '个人待办',
  task: '项目任务',
  progress: '进展、风险与周报',
  space: '空间成员',
  folder: '文件夹',
  login: '浏览器授权',
  logout: '退出本机登录',
};

// One usage definition drives both local help and argument checks. Brackets are optional.
const commands = {
  me: [
    '[todo|project]',
    '',
    'me todo 或 me project 分别查看个人权限或项目授权，包含用户时区 timezone 和当地日期 today。',
  ],
  login: ['', '--name 名称 --no-open --url 地址', '浏览器授权后保存本机登录。'],
  logout: ['', '', '移除本机登录，环境变量中的凭据仍然生效。'],
  'todo list': [
    '[日期或视图]',
    '--open --full',
    '默认 today。可用 tomorrow、YYYY-MM-DD、inbox、recent、completed 或 cancelled。',
  ],
  'todo get': ['待办ID'],
  'todo create': [
    '标题 [JSON]',
    '--date 日期 --remind HH:MM --task 任务',
    '不传日期放入待办箱。日期支持 today、tomorrow 或 YYYY-MM-DD。提醒按该日用户当地时间。可补充 notes、important、checks、taskIds、remindAt、repeat。repeat 的 frequency 为 daily、weekdays 或 weekly，duration 按天或周，weekly 的 days 用 1 至 7 表示周一至周日。',
  ],
  'todo update': [
    '待办ID [JSON]',
    '--date 日期 --remind HH:MM',
    '可改标题 title、备注 notes、检查项 checks、important、position、date、remindAt、done、cancelled、repeat 和 scope。关联需同时传 taskIds 和 expectedTaskIds。日期或提醒传 null 可清除。',
  ],
  'todo delete': ['待办ID', '--scope once|future', '默认只删除本次。'],
  'task list': [
    '空间',
    '--q 标题 --assignee 成员 --open --full',
    '成员用姓名或空间成员 ID，@agent 仅指当前 Agent。列表包含任务风险标记和原因，--full 还返回描述、完成条件等详情。',
  ],
  'task get': ['任务', '', '读取任务、完成条件、子任务、进展和当前版本。'],
  'task create': [
    '空间 标题 [JSON]',
    '--parent 父任务 --assignee 成员 --from-todo 待办ID',
    '可补充 description、criteria、parentId、folderId、assigneeIds、followerIds、priority (P0 至 P3)、deadline、remindAt、risk、riskNote。--from-todo 同时建立私人关联。',
  ],
  'task update': [
    '任务 版本 JSON',
    '',
    '只传修改的字段，如 title、description、criteria、priority、deadline、assigneeIds、risk、riskNote。使用 task get 读到的版本。',
  ],
  'task complete': [
    '任务 版本 [JSON]',
    '',
    '会同时完成所有未完成子任务。可附一条尚未发布的交付进展，如 {"text":"客户已验收"}。',
  ],
  'task delete': ['任务 版本', '', '删除没有子任务的任务。'],
  'progress list': [
    '空间',
    '--folder 文件夹ID --task 任务 --week this|last --since 起始日 --until 结束日 --risk open|resolved|all',
    '按用户时区，周一至周日。自定义日期范围包含起止两日。--risk all 仅查风险，省略 --risk 查全部进展。',
  ],
  'progress publish': [
    '正文 [JSON]',
    '--task 任务 --folder 文件夹ID --space 空间',
    '必须且只能选一个发布位置。可补充 materials、next、risk。',
  ],
  'progress resolve': ['进展ID 解决说明', '', '解决一条风险记录，任务的风险标记独立维护。'],
  'space members': ['空间', '', '列出姓名、成员 ID、角色及成员身份。'],
  'folder list': ['空间'],
  'folder create': ['空间 名称 [JSON]', '', '可指定 parentId、position。'],
  'folder update': ['文件夹ID 版本 JSON', '', '可修改 name、parentId、position、archived。'],
};

function help(group, command) {
  if (!Object.hasOwn(groups, group)) {
    return [
      'Dayone · 在命令后加 --help 查看该操作',
      ...Object.entries(groups).map(([key, label]) => '  ' + key + '  ' + label),
    ].join('\n');
  }
  const lines = [];
  for (const [name, [args, flags = '', note]] of Object.entries(commands)) {
    if (name.split(' ')[0] !== group || (command && name !== command)) continue;
    lines.push([name, args, flags].filter(Boolean).join('  '));
    if (note && (command || name === group)) lines.push(note);
  }
  if (lines.some((line) => line.includes('JSON'))) lines.push('JSON 位置可用 - 读取标准输入。');
  if (['task', 'progress', 'space', 'folder'].includes(group))
    lines.push('空间用 ID 或完整名称。任务用 ID 或本站标准任务链接。');
  return lines.join('\n');
}

const legacyNames = {
  status: 'status',
  spaces: 'spaces',
  members: 'space members',
  board: 'board',
  folders: 'folder list',
  'folder-create': 'folder create',
  'folder-update': 'folder update',
  tasks: 'task list',
  'task-create': 'task create',
  update: 'task update',
  complete: 'task complete',
  publish: 'progress publish',
  'progress-resolve': 'progress resolve',
  todos: 'todo list',
  create: 'todo create',
  edit: 'todo update',
  api: 'api',
};

function parseCommand() {
  const { positionals, values, tokens } = parseArgs({
    allowPositionals: true,
    tokens: true,
    options: {
      json: { type: 'boolean' },
      key: { type: 'string' },
      help: { type: 'boolean' },
      only: { type: 'string' },
      parent: { type: 'string' },
      q: { type: 'string' },
      assignee: { type: 'string' },
      open: { type: 'boolean' },
      full: { type: 'boolean' },
      folder: { type: 'string' },
      task: { type: 'string' },
      space: { type: 'string' },
      since: { type: 'string' },
      until: { type: 'string' },
      week: { type: 'string' },
      risk: { type: 'string' },
      date: { type: 'string' },
      remind: { type: 'string' },
      scope: { type: 'string' },
      'from-todo': { type: 'string' },
      url: { type: 'string' },
      name: { type: 'string' },
      'no-open': { type: 'boolean' },
    },
  });
  const [group, verb] = positionals;
  // Existing scripts pass one flat command. Keep their request and response formats.
  let legacy = Object.hasOwn(legacyNames, group) ? legacyNames[group] : undefined;
  if (uuid.test(verb) || /^https?:/i.test(verb)) {
    if (group === 'task' || group === 'todo') legacy = group + ' get';
    if (group === 'progress') legacy = 'progress list';
  }
  const single = Object.hasOwn(commands, group);
  const cmd = legacy ?? (single ? group : group + ' ' + verb);
  const args = positionals.slice(single || legacy ? 1 : 2);
  if (!group || values.help || (!legacy && !single && !verb && Object.hasOwn(groups, group))) {
    console.log(
      help(legacy ? cmd.split(' ')[0] : group, Object.hasOwn(commands, cmd) ? cmd : undefined),
    );
    return;
  }
  if (legacy) {
    const flags = {
      'task list': ['q', 'assignee', 'open'],
      'progress list': ['folder', 'task', 'since', 'until', 'risk'],
      board: ['only'],
    };
    for (const key of Object.keys(values)) {
      if (!['json', 'key', ...(flags[cmd] ?? [])].includes(key))
        throw Error('此操作不支持 --' + key);
    }
  } else {
    if (!Object.hasOwn(commands, cmd)) throw Error(help(group));
    const [usage, flags = ''] = commands[cmd];
    const params = usage ? usage.split(' ') : [];
    if (
      args.length < params.filter((p) => !p.startsWith('[')).length ||
      args.length > params.length
    )
      throw Error(help(group, cmd));
    const seen = new Set();
    for (const token of tokens) {
      if (token.kind !== 'option') continue;
      if (seen.has(token.name)) throw Error('重复选项 --' + token.name);
      seen.add(token.name);
      if (!['json', 'key'].includes(token.name) && !flags.split(' ').includes('--' + token.name))
        throw Error('此操作不支持 --' + token.name + '\n' + help(group, cmd));
      if (token.value !== undefined && !token.value.trim())
        throw Error('--' + token.name + ' 不能为空');
    }
  }
  return { cmd, args, values, legacy: Boolean(legacy) };
}

function localDay(raw, timeZone) {
  if (raw !== 'today' && raw !== 'tomorrow') return day(raw);
  if (!timeZone) throw Error('请核对用户时区');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone }).format(new Date());
  return raw === 'today' ? today : shiftDay(today, 1);
}

function shiftDay(from, days) {
  const date = new Date(from);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function reminder(date, time, timeZone) {
  if (!date || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    throw Error('提醒请指定日期和时间，例如 --date tomorrow --remind 15:00');
  const wall = day(date) + 'T' + time;
  const utc = Date.parse(wall + ':00Z');
  const formatter = new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'short',
    hourCycle: 'h23',
  });
  const local = (instant) => formatter.format(instant).replace(' ', 'T');
  // Check offsets on both sides of a clock change. Never guess a skipped or repeated minute.
  const matches = new Set();
  for (const instant of [utc - 86400000, utc + 86400000]) {
    const candidate = utc - (Date.parse(local(instant) + ':00Z') - instant);
    if (local(candidate) === wall) matches.add(candidate);
  }
  if (matches.size !== 1)
    throw Error('该时间不存在或有歧义，请在 JSON 的 remindAt 中指定含时区偏移的时间');
  return new Date([...matches][0]).toISOString();
}

function version(raw) {
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(Number(raw)))
    throw Error('请先查看最新版本号');
  return Number(raw);
}

function fields(raw, required, reserved = []) {
  const data = parseJSON(raw);
  for (const key of [...Object.keys(required), ...reserved])
    if (Object.hasOwn(data, key)) throw Error('请勿在 JSON 中另传 ' + key);
  return { ...data, ...required };
}

function unique(rows, name, label) {
  const found = rows.filter((item) => item.name === name);
  if (found.length !== 1)
    throw Error(label + (found.length ? '重名，请核对后使用 ID' : '未找到，请检查名称和授权范围'));
  return found[0];
}

function client(origin, token, { values, legacy }) {
  return async (path, method = 'GET', body) => {
    const key = method === 'GET' ? undefined : values.key || randomUUID();
    const options = {
      method,
      headers: {
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
        ...(key ? { 'Idempotency-Key': key } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    };
    // Reuse the exact same request once if delivery is uncertain. Never refresh a version here.
    const send = () => fetchJson(origin + '/api/v1' + path, options);
    let reply;
    try {
      if (key && !legacy) {
        reply = await send().catch(() => null);
        if (reply?.response.status >= 500) reply = null;
      }
      reply ??= await send();
    } catch {
      throw Object.assign(
        Error(key ? '写入结果不明，请先核对结果，勿重复提交' : '无法连接 Dayone，请稍后再试'),
        { retryKey: key },
      );
    }
    const { response, result } = reply;
    if (!response.ok) {
      const hint =
        {
          401: '请所有者核对当前 Agent 登录。',
          403: '核对授权范围及负责人，勿切换身份。',
          404: '请核对目标及可见范围。',
          409: '请重读并保留他人的修改。',
        }[response.status] ??
        (key && response.status >= 500 ? '写入结果不明，请先核实，勿重复提交。' : undefined);
      throw Object.assign(Error(result.error || '请求失败'), {
        details: { ...result, status: response.status, retryKey: key, hint },
      });
    }
    return result;
  };
}

function checkTodoAccess(me, op) {
  const required =
    { 'todo create': 'add', 'todo get': 'read', 'todo list': 'read' }[op] ?? 'manage';
  if (me.todoPermission !== 'manage' && me.todoPermission !== required)
    throw Error('当前 Agent 没有此个人待办权限，请核对 dayone me todo');
}

async function run({ cmd, args, values: v, legacy }, origin, request) {
  const [a, b, c] = args;
  if (cmd === 'me') {
    if (a !== undefined && !['todo', 'project'].includes(a)) throw Error(help('me'));
    const me = await request('/me');
    if (!a) return me;
    const { accountType, name, agent, timezone, todoPermission, spaces } = me;
    return {
      accountType,
      name,
      agent,
      timezone,
      today: localDay('today', timezone),
      ...(a === 'todo' ? { todoPermission } : { spaces }),
    };
  }
  const me = legacy ? undefined : await request('/me');
  if (!legacy && me.accountType !== 'agent') throw Error('当前身份不是 Agent，请所有者核对授权');
  if (!legacy && (cmd.startsWith('todo ') || v['from-todo'])) checkTodoAccess(me, cmd);

  const spaceId = (ref) => id(legacy || uuid.test(ref) ? ref : unique(me.spaces, ref, '空间').id);
  const members = (space) => request('/spaces/' + id(space) + '/members');
  async function memberId(space, ref) {
    if (legacy || uuid.test(ref)) return id(ref);
    if (ref === '@agent') {
      const member = me.spaces.find((item) => item.id === space)?.memberId;
      if (!member) throw Error('此空间没有当前 Agent 的成员身份');
      return id(member);
    }
    return id(unique(await members(space), ref, '成员').id);
  }

  switch (cmd) {
    case 'spaces':
      return request('/spaces');
    case 'space members':
      return members(spaceId(a));
    case 'board': {
      if (v.only === 'members') return members(a);
      if (v.only && !boardSections.has(v.only))
        throw Error('only 仅支持 members | folders | tasks | progress');
      const board = await request('/spaces/' + id(a) + '/export');
      return v.only ? board[v.only] : board;
    }
    case 'folder list':
      return request('/spaces/' + spaceId(a) + '/folders');
    case 'folder create':
      return request(
        '/folders',
        'POST',
        legacy ? parseJSON(a) : fields(c, { spaceId: spaceId(a), name: b }),
      );
    case 'folder update': {
      const body = legacy ? parseJSON(b) : fields(c, { version: version(b) });
      if (!Number.isInteger(body.version)) throw Error('请先读取文件夹，再提交 version');
      return request('/folders/' + id(a), 'PATCH', body);
    }
    case 'todo list': {
      const view = a ?? (legacy ? undefined : 'today');
      if (!view) throw Error('缺少日期或视图参数');
      if (v.open && ['completed', 'cancelled'].includes(view))
        throw Error('已完成或已取消视图不能筛选未完成项');
      const filter = ['inbox', 'recent', 'completed', 'cancelled'].includes(view)
        ? 'view=' + view
        : 'date=' + localDay(view, me?.timezone);
      const rows = await request('/todos?' + filter);
      return v.open ? rows.filter((t) => !t.done && !t.cancelled) : rows;
    }
    case 'todo get':
      return request('/todos/' + id(a));
    case 'todo create':
    case 'todo update': {
      const create = cmd === 'todo create';
      const body = legacy ? parseJSON(create ? a : b) : fields(b, create ? { title: a } : {});
      if (!legacy) {
        if (v.date && 'date' in body) throw Error('请只指定一次日期');
        if (v.remind && 'remindAt' in body) throw Error('请只指定一次提醒时间');
        if (v.date) body.date = localDay(v.date, me.timezone);
        if (v.remind) body.remindAt = reminder(body.date, v.remind, me.timezone);
        if (v.task) {
          if ('taskId' in body || 'taskIds' in body) throw Error('请只指定一次关联任务');
          body.taskIds = [taskRef(v.task, origin)];
        }
        if (!Object.keys(body).length) throw Error('请提供需要修改的内容');
        if (
          !create &&
          ('taskId' in body || 'taskIds' in body) &&
          ('taskId' in body || !Array.isArray(body.expectedTaskIds))
        )
          throw Error('请先读取当前关联，再同时提供 taskIds 和 expectedTaskIds');
      }
      return create ? request('/todos', 'POST', body) : request('/todos/' + id(a), 'PATCH', body);
    }
    case 'todo delete': {
      const scope = v.scope ?? 'once';
      if (!['once', 'future'].includes(scope)) throw Error('scope 只支持 once 或 future');
      return request('/todos/' + id(a) + '?scope=' + scope, 'DELETE');
    }
    case 'task list': {
      const space = spaceId(a);
      const params = new URLSearchParams({ spaceId: space });
      if (v.q?.trim()) params.set('q', v.q.trim());
      if (v.assignee) params.set('assigneeId', await memberId(space, v.assignee));
      if (v.open) params.set('done', 'false');
      return request('/tasks?' + params);
    }
    case 'task create': {
      const body = legacy ? parseJSON(a) : fields(c, { spaceId: spaceId(a), title: b });
      if (v.parent) {
        if ('parentId' in body) throw Error('请只指定一次父任务');
        body.parentId = taskRef(v.parent, origin);
      }
      if (v.assignee) {
        if ('assigneeIds' in body || 'assigneeId' in body) throw Error('请只指定一次负责人');
        body.assigneeIds = [await memberId(body.spaceId, v.assignee)];
      }
      const path = v['from-todo'] ? '/todos/' + id(v['from-todo']) + '/create-task' : '/tasks';
      return request(path, 'POST', body);
    }
    case 'task get':
      return request('/tasks/' + taskRef(a, origin));
    case 'task delete':
      return request('/tasks/' + taskRef(a, origin) + '?version=' + version(b), 'DELETE');
    case 'task update':
    case 'task complete': {
      const path = '/tasks/' + taskRef(a, origin);
      const complete = cmd === 'task complete';
      let body;
      if (legacy) body = parseJSON(b);
      else if (complete)
        body = { version: version(b), ...(c === undefined ? {} : { progress: parseJSON(c) }) };
      else body = fields(c, { version: version(b) });
      if (!Number.isInteger(body.version)) throw Error('请先读取任务，再提交 version');
      if (complete) body.done = true;
      else if ('done' in body || 'progress' in body)
        throw Error('提交结果用 progress publish，确认达成用 task complete');
      return request(path, 'PATCH', body);
    }
    case 'progress list': {
      const params = new URLSearchParams({ spaceId: spaceId(a) });
      if (v.folder) params.set('folderId', id(v.folder));
      if (v.task) params.set('taskId', taskRef(v.task, origin));
      if (v.week) {
        if (v.since || v.until) throw Error('请在周次与自定义日期范围中选择一种');
        if (!['this', 'last'].includes(v.week)) throw Error('周次请用 this 或 last');
        const today = localDay('today', me.timezone);
        const weekday = new Date(today).getUTCDay() || 7;
        const monday = shiftDay(today, 1 - weekday - (v.week === 'last' ? 7 : 0));
        params.set('since', monday);
        params.set('until', shiftDay(monday, 6));
      }
      if (v.since) params.set('since', localDay(v.since, me?.timezone));
      if (v.until) params.set('until', localDay(v.until, me?.timezone));
      if (params.has('since') && params.has('until') && params.get('since') > params.get('until'))
        throw Error('起始日不能晚于结束日');
      if (v.risk) {
        if (!riskModes.has(v.risk)) throw Error('risk 仅支持 open | resolved | all');
        params.set('risk', v.risk);
      }
      return request('/progress?' + params);
    }
    case 'progress publish': {
      if (legacy)
        return request('/progress', 'POST', { ...parseJSON(b), taskId: taskRef(a, origin) });
      if ([v.task, v.space, v.folder].filter(Boolean).length !== 1)
        throw Error('请从 --task、--folder 和 --space 中只选一个发布位置');
      const body = fields(b, { text: a }, ['taskId', 'spaceId', 'folderId']);
      if (v.task) body.taskId = taskRef(v.task, origin);
      if (v.space) body.spaceId = spaceId(v.space);
      if (v.folder) body.folderId = id(v.folder);
      return request('/progress', 'POST', body);
    }
    case 'progress resolve':
      return request('/progress/' + id(a), 'PATCH', legacy ? parseJSON(b) : { resolution: b });
    case 'api': {
      if (
        !['GET', 'POST', 'PATCH', 'DELETE'].includes(a) ||
        !/^\/[a-z]+(?:\/[a-z0-9-]+)*(?:\?[^#]*)?$/i.test(b) ||
        b.split('?')[0].endsWith('/events')
      )
        throw Error('无效的 API 操作');
      return request(b, a, ['POST', 'PATCH'].includes(a) ? parseJSON(c) : undefined);
    }
    default:
      throw Error(help());
  }
}

function output(result, { cmd, values, legacy }, origin) {
  if (legacy || cmd === 'me') return JSON.stringify(result);
  if (!values.full && cmd === 'todo list')
    result = result.map(({ id, title, date, done, cancelled, important, remindAt }) => ({
      id,
      title,
      date,
      done,
      cancelled,
      important,
      remindAt,
    }));
  if (!values.full && cmd === 'task list')
    result = result.map(
      ({
        id,
        title,
        done,
        priority,
        deadline,
        assigneeId,
        assigneeIds,
        parentId,
        folderId,
        risk,
        riskNote,
        version,
        link,
      }) => ({
        id,
        title,
        done,
        priority,
        deadline,
        assigneeIds: assigneeIds?.length ? assigneeIds : assigneeId ? [assigneeId] : [],
        parentId,
        folderId,
        risk,
        riskNote: risk ? riskNote : undefined,
        version,
        link,
      }),
    );
  return JSON.stringify(result, (key, value) => {
    if (key === 'avatar' || key === 'authorAvatar') return undefined;
    if (key === 'link' && /^\/(tasks|progress)\/[\da-f-]+$/i.test(value)) return origin + value;
    return value;
  });
}

async function main() {
  const command = parseCommand();
  if (!command) return;
  const { cmd, values } = command;
  if (process.env.DAYONE_TOKEN !== undefined && !process.env.DAYONE_TOKEN.trim())
    throw Error('DAYONE_TOKEN 为空，请检查凭据配置');
  const config = readConfig();
  if (cmd === 'login') return handleLogin(values, config);
  if (cmd === 'status') return handleStatus(config);
  if (cmd === 'logout') return handleLogout();
  const base = validateBaseUrl(process.env.DAYONE_URL || config.url || DEFAULT_URL);
  const token = process.env.DAYONE_TOKEN || config.token;
  if (!token) throw Error('未登录 Dayone。请核对当前 Agent 配置，首次连接请查看授权指南');
  const result = await run(command, base.origin, client(base.origin, token, command));
  console.log(output(result, command, base.origin));
}

main().catch((e) => {
  console.error(JSON.stringify(e.details ?? { error: e.message, retryKey: e.retryKey }));
  process.exitCode = 1;
});
