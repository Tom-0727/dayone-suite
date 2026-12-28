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

const help = `node dayone.mjs COMMAND [ARGS] [--key KEY]

登录与全局配置（默认接入 ${DEFAULT_URL}，凭据保存在 ~/.config/dayone/config.json）:
  login [--name 名称] [--url URL] [--no-open]
  status
  logout

身份与空间（me 返回 todoPermission、各空间的 memberId 和 grants）:
  me
  spaces
  members SPACE_ID
  folders SPACE_ID
  board SPACE_ID [--only members|folders|tasks|progress]
  folder-create '{"spaceId":"UUID","name":"目录名","parentId":null}'
  folder-update FOLDER_ID '{"version":1,"name":"新目录名","archived":false}'

项目任务（TASK_REF 支持任务 UUID 或同源 /tasks/{UUID} 完整 URL）:
  tasks SPACE_ID [--q 关键词] [--assignee MEMBER_ID] [--open]
  task TASK_REF
  task-create '{"spaceId":"UUID","title":"任务名","priority":"P1","deadline":"2027-05-10"}'
  update TASK_REF '{"version":1,"priority":"P1","risk":true,"riskNote":"阻塞原因"}'
  complete TASK_REF '{"version":1,"progress":{"text":"客户确认"}}'

项目进展:
  publish TASK_REF '{"text":"结果","materials":"设计稿 https://…","next":"…"}'
  progress SPACE_ID [--folder UUID] [--task UUID] [--since YYYY-MM-DD] [--until YYYY-MM-DD] [--risk open|resolved|all]
  progress-resolve PROGRESS_ID '{"resolution":"已处理说明"}'

个人 Todo:
  todos YYYY-MM-DD | inbox | recent | completed
  todo UUID
  create '{"title":"一条 Todo"}'
  edit UUID '{"done":true}'

兜底原始接口:
  api GET|POST|PATCH|DELETE /path [JSON]

JSON 参数可写 - 从标准输入读取。输出始终为 JSON。`;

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
  if (typeof s !== 'string' || !dayRe.test(s)) throw Error('日期格式须为 YYYY-MM-DD');
  return s;
}

function parseJSON(input) {
  const data = JSON.parse(input === '-' ? readFileSync(0, 'utf8') : (input ?? '{}'));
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
    result = { error: text || response.statusText };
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

  const opened = values['no-open'] ? false : tryOpenBrowser(start.verificationUrl);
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

let retryKey;

async function main() {
  const {
    positionals: [cmd, arg, input, payload],
    values,
  } = parseArgs({
    allowPositionals: true,
    options: {
      json: { type: 'boolean' },
      key: { type: 'string' },
      help: { type: 'boolean' },
      only: { type: 'string' },
      q: { type: 'string' },
      assignee: { type: 'string' },
      open: { type: 'boolean' },
      folder: { type: 'string' },
      task: { type: 'string' },
      since: { type: 'string' },
      until: { type: 'string' },
      risk: { type: 'string' },
      url: { type: 'string' },
      name: { type: 'string' },
      'no-open': { type: 'boolean' },
    },
  });
  if (!cmd || values.help) return console.log(help);

  // A missing injected secret must never fall back to another Agent's credentials.
  if (process.env.DAYONE_TOKEN !== undefined && !process.env.DAYONE_TOKEN.trim())
    throw Error('DAYONE_TOKEN 为空，请检查凭据配置');
  const config = readConfig();
  if (cmd === 'login') return await handleLogin(values, config);
  if (cmd === 'status') return await handleStatus(config);
  if (cmd === 'logout') return handleLogout();

  const base = validateBaseUrl(process.env.DAYONE_URL || config.url || DEFAULT_URL);
  const token = process.env.DAYONE_TOKEN || config.token;
  if (!token)
    throw Error(
      '未登录 Dayone，请先运行: node ~/.agents/skills/dayone-suite/scripts/dayone.mjs login',
    );

  let path,
    body,
    selectSection,
    method = 'GET';

  if (cmd === 'me') {
    path = '/me';
  } else if (cmd === 'spaces') {
    path = '/spaces';
  } else if (cmd === 'folders') {
    path = '/spaces/' + id(arg) + '/folders';
  } else if (cmd === 'members' || cmd === 'board') {
    if (cmd === 'board' && values.only) {
      if (!boardSections.has(values.only))
        throw Error('only 仅支持 members | folders | tasks | progress');
      selectSection = values.only;
    } else if (cmd === 'members') {
      selectSection = cmd;
    }
    path = '/spaces/' + id(arg) + '/export';
  } else if (cmd === 'folder-create') {
    method = 'POST';
    path = '/folders';
    body = parseJSON(arg);
  } else if (cmd === 'folder-update') {
    method = 'PATCH';
    path = '/folders/' + id(arg);
    body = parseJSON(input);
    if (!Number.isInteger(body.version)) throw Error('请先读取文件夹，再提交 version');
  } else if (cmd === 'tasks') {
    const params = new URLSearchParams({ spaceId: id(arg) });
    if (values.q !== undefined && values.q.trim()) params.set('q', values.q.trim());
    if (values.assignee !== undefined) params.set('assigneeId', id(values.assignee));
    if (values.open) params.set('done', 'false');
    path = '/tasks?' + params.toString();
  } else if (cmd === 'task-create') {
    method = 'POST';
    path = '/tasks';
    body = parseJSON(arg);
  } else if (['task', 'publish', 'complete', 'update'].includes(cmd)) {
    const task = taskRef(arg, base.origin);
    path = '/tasks/' + task;
    if (cmd === 'publish') {
      method = 'POST';
      path = '/progress';
      body = { ...parseJSON(input), taskId: task };
    } else if (cmd !== 'task') {
      method = 'PATCH';
      body = parseJSON(input);
      if (!Number.isInteger(body.version)) throw Error('请先读取任务，再提交 version');
      if (cmd === 'complete') body.done = true;
      else if ('done' in body || 'progress' in body)
        throw Error('提交结果用 publish，确认达成用 complete');
    }
  } else if (cmd === 'progress') {
    const params = new URLSearchParams({ spaceId: id(arg) });
    if (values.folder) params.set('folderId', id(values.folder));
    if (values.task) params.set('taskId', id(values.task));
    if (values.since) params.set('since', day(values.since));
    if (values.until) params.set('until', day(values.until));
    if (values.risk) {
      if (!riskModes.has(values.risk)) throw Error('risk 仅支持 open | resolved | all');
      params.set('risk', values.risk);
    }
    path = '/progress?' + params.toString();
  } else if (cmd === 'progress-resolve') {
    method = 'PATCH';
    path = '/progress/' + id(arg);
    body = parseJSON(input);
  } else if (cmd === 'todos') {
    if (!arg) throw Error('缺少日期或视图参数');
    path =
      '/todos?' +
      (['inbox', 'recent', 'completed'].includes(arg) ? 'view=' : 'date=') +
      encodeURIComponent(arg);
  } else if (cmd === 'todo' || cmd === 'edit') {
    path = '/todos/' + id(arg);
    if (cmd === 'edit') {
      method = 'PATCH';
      body = parseJSON(input);
    }
  } else if (cmd === 'create') {
    path = '/todos';
    method = 'POST';
    body = parseJSON(arg);
  } else if (cmd === 'api') {
    method = arg;
    path = input;
    if (
      !['GET', 'POST', 'PATCH', 'DELETE'].includes(method) ||
      typeof path !== 'string' ||
      !/^\/[a-z]+(?:\/[a-z0-9-]+)*(?:\?[^#]*)?$/i.test(path) ||
      path.endsWith('/events')
    )
      throw Error('无效的 API 操作');
    if (['POST', 'PATCH'].includes(method)) body = parseJSON(payload);
  } else {
    throw Error(help);
  }

  const headers = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  if (method !== 'GET') {
    retryKey = values.key || randomUUID();
    headers['Idempotency-Key'] = retryKey;
  }

  const { response, result } = await fetchJson(base.origin + '/api/v1' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (!response.ok) {
    console.error(JSON.stringify({ ...result, status: response.status, retryKey }));
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify(selectSection ? result[selectSection] : result));
}

main().catch((e) => {
  console.error(JSON.stringify({ error: e.message, retryKey }));
  process.exitCode = 1;
});
