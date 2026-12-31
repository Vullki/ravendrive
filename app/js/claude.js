// The Claude Code panel: a real chat with your own Claude Code, kept between visits.
// "Ask" runs here: reading and web search are free, anything else it wants to run is shown to you for approval.
// "Inspect" and "Fix" open Claude Code in its own terminal with the same context, for long hands-on work.
import { host, P, run, runPs, findClaude, hasClaude, readJson, writeJson } from './host.js';
import { S, summary, saveSettings } from './store.js';
import { h, $, btn, label, icon, openDrawer, toast, ago } from './ui.js';

const FREE_TOOLS = 'Read,Glob,Grep,WebSearch,WebFetch';
const DAY = 86400e3;
const QUICK = {
  driver: ["Is there a newer driver on the maker's own site than the one I have? Give me the version, date and the official link.", 'What does this device do, in plain words?', 'Is anything wrong with this driver?'],
  update: ['Is this update safe to install, and what does it change?', 'Do I need this one at all?'],
  audio: ['Read my audio setup and tell me what could cause crackles or dropouts.', 'Is my playback format set up well for music?'],
  link: ['My wireless headset crackles when I move. Read the link data and rank the likely causes.', 'Which USB port should the headset dongle be in?'],
  ghost: ['Is it safe to remove the ones I selected?', 'Which of these leftovers should I keep?'],
  general: ['What should I fix first on this PC?', 'Read the last scan and tell me what stands out.'],
};
const MODES = {
  ask: { name: 'Ask', hint: 'Answers here. Reading and web search are free. If it wants to run a command, it asks you here first.', send: 'Send' },
  inspect: { name: 'Inspect', hint: 'Opens Claude Code in its own terminal with this loaded, to look into your PC and report.', send: 'Open in a terminal' },
  fix: { name: 'Fix', hint: 'Opens Claude Code in its own terminal with this loaded, to find the cause and fix it, asking you as usual.', send: 'Open in a terminal' },
};

// Which model answers and how hard it thinks. The values are Claude Code's own (--model, --effort);
// "Default" passes nothing, so Claude Code uses whatever it is set to on this PC.
const MODELS = [['', 'Default'], ['fable', 'Fable'], ['opus', 'Opus'], ['sonnet', 'Sonnet'], ['haiku', 'Haiku']];
const EFFORTS = [['', 'Default'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['xhigh', 'Extra high'], ['max', 'Max']];
const chosen = (list, key) => (list.some(([v]) => v && v === S.settings[key]) ? S.settings[key] : '');
/** The --model and --effort arguments for the choices in the panel (none for "Default"). */
function tuning() {
  const model = chosen(MODELS, 'claudeModel'), effort = chosen(EFFORTS, 'claudeEffort');
  return { model, effort, args: [...(model ? ['--model', model] : []), ...(effort ? ['--effort', effort] : [])] };
}

// Files that go with a message. They are copied into Claude Code's workspace folder, and Claude Code is
// told where they are: its own Read tool opens text, pictures and PDFs, and needs no approval.
const MAX_FILES = 8, MAX_BYTES = 10 * 1024 * 1024;
let attached = [];         // waiting for the next message: { name, size, type, data (base64) }
const sizeText = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);
const safeName = (name) => {
  const n = String(name || 'file').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(-80) || 'file';
  return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n) ? `_${n}` : n;
};
const toBase64 = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).split(',')[1] || '');
  r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});
async function addFiles(list) {
  for (const f of [...list]) {
    if (attached.length >= MAX_FILES) { toast(`Up to ${MAX_FILES} files go with one message.`); break; }
    if (f.size > MAX_BYTES) { toast(`${f.name} is over 10 MB and was left out.`); continue; }
    try { attached.push({ name: safeName(f.name), size: f.size, type: f.type || '', data: await toBase64(f) }); }
    catch { toast(`${f.name} could not be read (a folder cannot be attached).`); }
  }
  drawAttached();
}
function drawAttached() {
  if (!ui?.files) return;
  ui.files.hidden = !attached.length;
  ui.files.replaceChildren(...attached.map((f, i) => h('span.file', { title: `${f.name} · ${sizeText(f.size)}` }, icon('clip'),
    h('span.ellipsis', { text: f.name }), h('span.dim', { text: sizeText(f.size) }),
    h('button.file__x', { type: 'button', 'aria-label': `Remove ${f.name}`, on: { click: () => { attached.splice(i, 1); drawAttached(); } } }, icon('x')))));
}
/** Copies the files into the workspace, under this chat. Returns what was stored, with the path Claude Code will read. */
async function storeFiles(chat, files) {
  if (!files.length) return [];
  const dir = P(host.base, 'workspace', 'attachments', chat.id);
  await host.d.fs.mkdir(dir, { recursive: true });
  const used = new Set(chat.messages.flatMap((m) => m.files || []));
  const out = [];
  for (const f of files) {
    let name = f.name;
    for (let n = 2; used.has(name); n++) name = f.name.replace(/(\.[^.]*)?$/, ` (${n})$1`);
    used.add(name);
    await host.d.fs.writeFile(P(dir, name), f.data, 'base64');
    out.push({ name, size: f.size, type: f.type, rel: `attachments/${chat.id}/${name}` });
  }
  return out;
}
const filesNote = (stored) => (stored.length
  ? `\n\nThe user attached ${stored.length === 1 ? 'this file' : 'these files'} (in this folder; open ${stored.length === 1 ? 'it' : 'them'} with the Read tool before you answer):\n` +
    stored.map((f) => `- ${f.rel} (${f.type || 'type not given'}, ${sizeText(f.size)})`).join('\n')
  : '');

// A file dropped on the panel is attached. (main.js stops a drop anywhere else from opening the file in the window.)
let dropWired = false;
function wireDrop() {
  if (dropWired) return;
  dropWired = true;
  const d = $('#drawer');
  const mine = (e) => !!ui && ui.thread.isConnected && [...(e.dataTransfer?.types || [])].includes('Files');
  const mark = (on) => { d.classList.toggle('is-drop', on); if (ui) ui.input.placeholder = on ? 'Drop to attach' : PLACEHOLDER; };
  d.addEventListener('dragover', (e) => { if (!mine(e)) return; e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = 'copy'; mark(true); });
  d.addEventListener('dragleave', (e) => { if (!d.contains(e.relatedTarget)) mark(false); });
  d.addEventListener('drop', (e) => { if (!mine(e)) return; e.preventDefault(); e.stopPropagation(); mark(false); addFiles(e.dataTransfer.files); });
}
const PLACEHOLDER = 'Ask, or follow up...  Enter sends, Shift+Enter starts a new line';

let chats = null;          // every saved chat, newest first
let cur = null;            // the chat on screen
let ui = null;             // the panel's nodes while it is open
let mode = 'ask';
const live = new Map();    // chat id -> the turn in flight: { proc, parts, status, pending, sawDelta }

const chatsFile = () => P(host.base, 'chats.json');
async function loadChats() { if (!chats) chats = await readJson(chatsFile(), []); return chats; }
function saveChats() {
  for (const gone of chats.slice(40)) host.d.fs.rm(P(host.base, 'workspace', 'attachments', gone.id), { recursive: true }).catch(() => {});   // its files go with it
  chats = chats.slice(0, 40);
  writeJson(chatsFile(), chats.map(({ id, at, kind, title, sessionId, messages }) => ({ id, at, kind, title, sessionId, messages: messages.slice(-80) }))).catch(() => {});
}
const newChat = (kind, title) => ({ id: 'c' + Date.now().toString(36), at: new Date().toISOString(), kind, title, sessionId: null, messages: [] });
const isOpen = (chat) => !!ui && cur === chat && ui.thread.isConnected && $('#drawer').classList.contains('is-open');

function context(chat) {
  const scan = S.scan, sum = scan ? summary(scan) : null;
  const focus = typeof chat.focus === 'function' ? chat.focus() : chat.focus;
  return {
    about: 'Written by RavenDrive, a driver tool, for Claude Code.',
    looking_at: { kind: chat.kind, title: chat.title, data: focus || null },
    system: scan?.sys || null,
    last_scan: scan ? { at: scan.at, drivers: sum.total, updates: scan.updates, problems: sum.problemList, switched_off: sum.off.map((d) => d.name), ghosts: sum.ghosts } : null,
    audio: S.audio || null,
    link: S.link || null,
  };
}

/** Text with **bold**, `code` and https links, built as nodes (nothing is parsed as markup). */
function rich(el, text) {
  el.replaceChildren();
  const re = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https:\/\/[^)\s]+\)|https:\/\/[^\s)\]]+)/g;
  let last = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > last) el.append(text.slice(last, m.index));
    const t = m[0];
    if (t.startsWith('**')) el.append(h('strong', { text: t.slice(2, -2) }));
    else if (t.startsWith('`')) el.append(h('code', { text: t.slice(1, -1) }));
    else if (t.startsWith('[')) { const mm = /^\[([^\]]+)\]\((https:\/\/[^)]+)\)$/.exec(t); el.append(h('a', { href: mm[2], target: '_blank', rel: 'noopener', text: mm[1] })); }
    else el.append(h('a', { href: t, target: '_blank', rel: 'noopener', text: t }));
    last = m.index + t.length;
  }
  if (last < text.length) el.append(text.slice(last));
}

/* ── What a tool call looks like in the thread ───────────────────── */
function toolLine(name, input = {}) {
  if (name === 'Bash' || name === 'PowerShell') return String(input.command || name);
  if (name === 'Read') return `read ${String(input.file_path || '').split(/[\\/]/).pop()}`;
  if (name === 'WebSearch') return `searched the web: ${input.query || ''}`;
  if (name === 'WebFetch') return `opened ${String(input.url || '').replace(/^https?:\/\//, '').split('/')[0]}`;
  if (name === 'Glob' || name === 'Grep') return `looked for ${input.pattern || ''}`;
  return name;
}
const toolStatus = (name) => (name === 'WebSearch' || name === 'WebFetch' ? 'Checking the web...' : name === 'Bash' || name === 'PowerShell' ? 'Preparing a command...' : 'Reading the scan...');

/* ── Drawing ─────────────────────────────────────────────────────── */
function bubble(m) {
  if (m.role === 'user') return h('div.msg.msg--you.selectable', null, m.text,
    m.files?.length ? h('div.msg__files', null, m.files.map((n) => h('span.file.file--sent', null, icon('clip'), h('span.ellipsis', { text: n })))) : null);
  if (m.role === 'note') return h('div.msg.msg--note.selectable', null, h('span.dim', { text: '› ' }), m.text);
  const box = h('div.answer'); rich(box, m.text); return box;
}

function approval(chat, st) {
  const { req } = st.pending;
  const what = req.tool_name === 'Bash' || req.tool_name === 'PowerShell' ? String(req.input?.command || '') : `${req.tool_name} ${JSON.stringify(req.input || {}).slice(0, 400)}`;
  const answer = (ok, all) => () => { if (all) chat.allowAll = true; respond(chat, st, ok); };
  return h('div.approve', null,
    label('Claude Code asks'), h('div.approve__title', { text: req.tool_name === 'Bash' || req.tool_name === 'PowerShell' ? 'May it run this command?' : `May it use ${req.tool_name}?` }),
    req.description && h('div.item__meta', { text: req.description }),
    h('pre.approve__cmd.selectable', { text: what }),
    h('div.row', { style: { flexWrap: 'wrap' } },
      btn('Allow', { kind: 'metal', small: true, ic: 'check', onClick: answer(true) }),
      btn('Allow all in this chat', { small: true, onClick: answer(true, true) }),
      btn('No', { small: true, ic: 'x', onClick: answer(false) })));
}

function drawLive(chat) {
  if (!isOpen(chat)) return;
  const st = live.get(chat.id);
  ui.live.replaceChildren();
  if (st) {
    for (const p of st.parts) ui.live.append(bubble({ role: p.type === 'note' ? 'note' : 'claude', text: p.text }));
    if (st.pending) ui.live.append(approval(chat, st));
    ui.live.append(h('div.answer__status', null, h('span.pulse'), h('span', { text: st.pending ? 'Waiting for your OK' : st.status })));
  }
  ui.send.replaceChildren(icon(st ? 'stop' : 'spark'), st ? 'Stop' : MODES[mode].send);
  ui.body.scrollTop = ui.body.scrollHeight;
}

function draw() {
  if (!ui) return;
  const chat = cur;
  ui.thread.replaceChildren(...chat.messages.map(bubble));
  ui.quick.hidden = chat.messages.length > 0 || live.has(chat.id);
  ui.quick.replaceChildren(...(QUICK[chat.kind] || QUICK.general).map((q) =>
    h('button.chip', { type: 'button', text: q.length > 46 ? q.slice(0, 44) + '...' : q, title: q, on: { click: () => { ui.input.value = q; ui.input.focus(); } } })));
  ui.ctxTitle.textContent = chat.title;
  ui.ctxKind.textContent = chat.kind;
  drawLive(chat);
}

function drawHistory() {
  const list = chats.filter((c) => c.messages.length);
  ui.history.replaceChildren(
    list.length ? h('div.list', null, list.map((c) => h('button.item', { type: 'button', on: { click: () => { cur = c; ui.history.hidden = true; ui.main.hidden = false; draw(); } } },
      h('div', { style: { minWidth: 0 } }, h('div.item__name.ellipsis', { text: c.title }),
        h('div.item__meta.ellipsis', { text: (c.messages.find((m) => m.role === 'user')?.text || '').slice(0, 90) })),
      h('span.dim.small', { text: live.has(c.id) ? 'working...' : ago(c.at) }))))
      : h('p.muted.small', { text: 'No earlier chats yet.' }));
}

/* ── A turn ──────────────────────────────────────────────────────── */
function respond(chat, st, ok) {
  const { id, req } = st.pending;
  const response = ok ? { behavior: 'allow', updatedInput: req.input || {} } : { behavior: 'deny', message: 'The user said no in RavenDrive.' };
  st.proc.write(JSON.stringify({ type: 'control_response', response: { subtype: 'success', request_id: id, response } }) + '\n');
  if (!ok) st.parts.push({ type: 'note', text: 'you said no' });
  st.pending = null; st.status = ok ? 'Running it...' : 'Carrying on without it...';
  drawLive(chat);
}

function onEvent(chat, st, o) {
  const ev = o.event;
  const addText = (t) => { const last = st.parts[st.parts.length - 1]; if (last?.type === 'text') last.text += t; else st.parts.push({ type: 'text', text: t }); };
  if (o.session_id && (o.type === 'system' || o.type === 'result')) chat.sessionId = o.session_id;
  if (o.type === 'stream_event' && ev?.type === 'content_block_delta' && ev.delta?.type === 'text_delta') { st.sawDelta = true; addText(ev.delta.text); st.status = 'Answering...'; }
  else if (o.type === 'stream_event' && ev?.type === 'content_block_start' && ev.content_block?.type === 'tool_use') st.status = toolStatus(ev.content_block.name);
  else if (o.type === 'assistant') {
    for (const c of o.message?.content || []) {
      if (c.type === 'tool_use') st.parts.push({ type: 'note', text: toolLine(c.name, c.input) });
      else if (c.type === 'text' && !st.sawDelta) addText(c.text);
    }
  } else if (o.type === 'control_request' && o.request?.subtype === 'can_use_tool') {
    st.pending = { id: o.request_id, req: o.request };
    if (chat.allowAll) return respond(chat, st, true);
    if (!isOpen(chat)) toast('Claude Code is waiting for your OK. Open the Claude Code panel.', 9000);
  } else if (o.type === 'result') {
    if (o.is_error && !st.parts.some((p) => p.type === 'text')) addText(String(o.result || 'Claude Code reported a problem.'));
    st.proc.end();
  } else return;
  drawLive(chat);
}

async function ask(chat, q, files = []) {
  const exe = await findClaude();
  if (!exe) { chat.messages.push({ role: 'note', text: 'Claude Code was not found on this PC (looked for "claude" on the PATH and in .local\\bin).' }); return draw(); }
  if (!chats.includes(chat)) chats.unshift(chat);
  const first = !chat.sessionId;
  const stored = await storeFiles(chat, files);
  chat.messages.push({ role: 'user', text: q, ...(stored.length ? { files: stored.map((f) => f.name) } : {}) }); chat.at = new Date().toISOString();
  const st = { parts: [], status: 'Starting Claude Code...', pending: null, sawDelta: false, proc: null };
  live.set(chat.id, st);
  draw();
  const ws = P(host.base, 'workspace');
  try {
    await writeJson(P(ws, 'context.json'), context(chat));
    if (S.scan) await writeJson(P(ws, 'scan.json'), S.scan);
  } catch { /* Claude Code will say what is missing */ }
  const prompt = first
    ? 'You were opened by RavenDrive, the driver tool on this Windows PC. In this folder: context.json (what is on screen right now, with a summary of the PC) ' +
      'and scan.json (the last full driver scan). Read context.json first.\n' +
      "You answer inside RavenDrive's chat panel. Reading files and searching the web need no approval. Any other tool is shown to the user in this panel for approval before it runs, " +
      'so prefer read-only commands and say in a few words why you need one.\n' +
      'Keep answers short and plain. When you name a device or a driver package, use its exact name as listed in context.json and say which part of RavenDrive it is in ' +
      '(for leftovers: the "Ghost devices" tab or the "Driver packages" tab), so the user can find it. If you name a driver version or a download, give the official source link.\n\n' +
      `About: ${chat.title}\nQuestion: ${q}${filesNote(stored)}`
    : `(RavenDrive refreshed context.json. On screen now: ${chat.title}.)\n\n${q}${filesNote(stored)}`;
  const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    '--permission-prompt-tool', 'stdio', '--allowedTools', FREE_TOOLS, ...tuning().args];
  if (chat.sessionId) args.push('--resume', chat.sessionId);
  st.proc = run(exe, args, { cwd: ws, onLine: (o) => onEvent(chat, st, o) });
  st.proc.write(JSON.stringify({ type: 'user', message: { role: 'user', content: prompt }, parent_tool_use_id: null }) + '\n');
  const r = await st.proc.done;
  if (!st.parts.some((p) => p.type === 'text')) st.parts.push({ type: 'text', text: r.err?.trim() ? `Claude Code said: ${r.err.trim().slice(0, 600)}` : 'No answer came back.' });
  for (const p of st.parts) chat.messages.push({ role: p.type === 'note' ? 'note' : 'claude', text: p.text });
  live.delete(chat.id);
  chat.at = new Date().toISOString();
  saveChats();
  if (cur === chat) draw();
  if (!isOpen(chat)) toast(`Claude Code answered about ${chat.title}.`, 7000);
}

async function handOff(chat, q, files = []) {
  const ws = P(host.base, 'workspace');
  const stored = await storeFiles(chat, files);
  const rules = mode === 'inspect'
    ? 'Mode: INSPECT. Look into it on this machine with read-only commands, then report what you found and what you would do. Change nothing.'
    : 'Mode: FIX. Find the cause and fix it. Say what you are about to change before you change it. Before replacing a driver, back the current one up with `pnputil /export-driver`. Finish by saying what changed and how to undo it.';
  await writeJson(P(ws, 'context.json'), context(chat));
  if (S.scan) await writeJson(P(ws, 'scan.json'), S.scan);
  await host.d.fs.writeFile(P(ws, 'task.md'),
    `# RavenDrive task\n\nYou were opened by RavenDrive, the driver tool on this Windows PC.\n\nFiles in this folder:\n- \`context.json\`: what was on screen and a summary of the PC\n- \`scan.json\`: the last full driver scan\n\n${rules}\n\n**About:** ${chat.title}\n\n**Request:** ${q}\n${stored.length ? `\n**Attached by the user (in this folder):**\n${stored.map((f) => `- \`${f.rel}\``).join('\n')}\n` : ''}`, 'utf8');
  const { model, effort } = tuning();
  const r = await runPs('claude-term.ps1', ['-Dir', ws, ...(model ? ['-Model', model] : []), ...(effort ? ['-Effort', effort] : [])]).done;
  const ok = r.lines.some((l) => l.t === 'opened');
  if (!chats.includes(chat)) chats.unshift(chat);
  chat.messages.push({ role: 'user', text: q, ...(stored.length ? { files: stored.map((f) => f.name) } : {}) }, { role: 'note', text: ok ? `opened in a Claude Code terminal (${MODES[mode].name.toLowerCase()}); it carries on there` : `the terminal did not open. ${r.err?.trim().slice(0, 200) || ''}` });
  chat.at = new Date().toISOString();
  saveChats(); draw();
}

async function submit() {
  const chat = cur;
  const st = live.get(chat.id);
  if (st) { st.proc?.kill(); return; }                       // the button reads "Stop" while a turn runs
  const files = attached;
  const q = ui.input.value.trim() || (files.length ? (files.length === 1 ? 'Look at the attached file.' : 'Look at the attached files.') : '');
  if (!q) { ui.input.focus(); return; }
  ui.input.value = '';
  attached = []; drawAttached();
  try { if (mode === 'ask') await ask(chat, q, files); else await handOff(chat, q, files); }
  catch (e) { live.delete(chat.id); chat.messages.push({ role: 'note', text: `that did not start: ${e.message}` }); draw(); }
}

/* ── The panel ───────────────────────────────────────────────────── */
export async function openClaude({ focus = null, kind = 'general', title = 'This PC', question = '', mode: wanted = 'ask' } = {}) {
  if (!hasClaude()) return;                                   // not installed: there is no panel to open
  await loadChats();
  // Coming back to the same thing within a day returns to the same chat.
  let chat = chats.find((c) => c.kind === kind && c.title === title && Date.now() - new Date(c.at).getTime() < DAY) || newChat(kind, title);
  chat.focus = focus;
  cur = chat;
  mode = wanted;

  const input = h('textarea.ask', { placeholder: PLACEHOLDER, value: question, spellcheck: false, rows: 3 });
  const picker = h('input', { type: 'file', multiple: true, hidden: true });
  picker.addEventListener('change', () => { addFiles(picker.files); picker.value = ''; });
  const files = h('div.files', { hidden: true });
  input.addEventListener('paste', (e) => { if (e.clipboardData?.files?.length) { e.preventDefault(); addFiles(e.clipboardData.files); } });   // a copied picture or file
  const hint = h('p.small.muted', { style: { margin: 0 } });
  const send = h('button.btn-metal', { type: 'button', on: { click: submit } });
  const seg = h('div.seg', { role: 'group', 'aria-label': 'What Claude Code should do' },
    Object.entries(MODES).map(([key, m]) => h('button', { type: 'button', text: m.name, on: { click: () => setMode(key) } })));
  const pick = (list, key, name) => {
    const sel = h('select.select', { 'aria-label': name, title: `${name}. "Default" is whatever your Claude Code is set to.` }, list.map(([v, t]) => h('option', { value: v, text: t })));
    sel.value = chosen(list, key);
    sel.addEventListener('change', () => { S.settings[key] = sel.value; saveSettings(); });
    return sel;
  };
  const picks = h('div.picks', null, label('Model', true), pick(MODELS, 'claudeModel', 'Model'), label('Effort', true), pick(EFFORTS, 'claudeEffort', 'Effort'));
  const top = h('div.row', null, seg, h('span.grow'),
    btn('Attach', { small: true, ic: 'clip', title: 'Attach files. You can also drop them on this panel, or paste a picture.', onClick: () => picker.click() }), picker);
  function setMode(key) {
    mode = key;
    [...seg.children].forEach((b, i) => b.setAttribute('aria-pressed', String(Object.keys(MODES)[i] === key)));
    hint.textContent = MODES[key].hint;
    drawLive(cur);
  }
  const ctxTitle = h('span.grow.ellipsis'), ctxKind = h('span.label.label--dim');
  const main = h('div.stack', { style: { gap: '14px' } });
  const history = h('div.stack', { hidden: true, style: { gap: '12px' } });
  const thread = h('div.thread'), liveEl = h('div.thread'), quick = h('div.quick');
  main.append(thread, liveEl, quick);
  const bar = h('div.row', null,
    h('div.ctx.grow', null, icon(kind === 'general' ? 'pc' : 'chip'), ctxTitle, ctxKind),
    btn('History', { small: true, ic: 'clock', onClick: () => { const show = history.hidden; history.hidden = !show; main.hidden = show; if (show) drawHistory(); } }),
    btn('New', { small: true, title: 'Start a new chat about this', onClick: () => { const c = newChat(cur.kind, cur.title); c.focus = cur.focus; cur = c; history.hidden = true; main.hidden = false; draw(); input.focus(); } }));

  const d = openDrawer({ eyebrow: 'Claude Code', title: 'Claude Code', body: [bar, main, history], foot: [top, picks, hint, files, input, send] });
  ui = { thread, live: liveEl, quick, input, send, files, ctxTitle, ctxKind, history, main, body: d.querySelector('.drawer__body') };
  wireDrop();
  drawAttached();
  // Enter sends, Shift+Enter starts a new line. While an answer is coming, Enter does nothing: the button is "Stop" then,
  // and a stray Enter must not cut the answer off.
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing) return;
    e.preventDefault();
    if (!live.has(cur.id)) submit();
  });
  setMode(mode);
  draw();
  setTimeout(() => input.focus(), 350);
}

/** A small "send to Claude Code" button for rows, or nothing when Claude Code is not installed. `focus` may be a function, read when the button is pressed. */
export const claudeBtn = (opts, text = 'Claude Code') => hasClaude() && btn(text, { ic: 'spark', small: true, onClick: (e) => { e.stopPropagation(); openClaude(typeof opts === 'function' ? opts() : opts); } });
