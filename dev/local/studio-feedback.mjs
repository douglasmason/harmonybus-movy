/** Private studio feedback. Only the fields offered for review accompany a note. */
const topics = new Map([
  ['bug', 'Something broke'], ['question', 'I need help'],
  ['idea', 'Suggestion'], ['other', 'Other feedback'],
]);
const fields = {
  mode: 'Mode', track: 'Track', lesson: 'Tutorial', step: 'Step',
  lastControl: 'Last control', style: 'Style', versions: 'Software',
};
const localPrefix = 'hb.studio.feedback.v1.';

function contextFields(context) {
  return Object.entries(fields).flatMap(([key, label]) => {
    const value = context?.[key];
    return typeof value === 'string' && value.trim() ? [[key, label, value.trim().slice(0, 160)]] : [];
  });
}

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function button(label, onClick) {
  const control = node('button', label);
  control.type = 'button';
  control.onclick = onClick;
  return control;
}

function dateLabel(time) {
  return new Date(time).toLocaleString(undefined, {dateStyle:'medium', timeStyle:'short'});
}

// crypto.randomUUID requires a secure context. LAN companions also support getRandomValues.
function feedbackId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

async function request(method, payload) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch('/api/feedback', {
      method, signal:controller.signal, cache:'no-store', mode:'same-origin', redirect:'error',
      ...(payload && {headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)}),
    });
    if (!response.ok) throw new Error('Feedback request failed');
    const data = await response.json();
    if (method === 'GET' && Array.isArray(data?.items)) return data.items;
    if (payload && data?.item?.id === payload.id) return data.item;
    throw new Error('Unexpected feedback response');
  } finally {
    clearTimeout(timeout);
  }
}

function exportNotes(items) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({items}, null, 2)], {type:'application/json'}));
  const download = node('a');
  download.href = url;
  download.download = 'HarmonyBus-feedback.json';
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

/** Mount once and call the returned refresh function each time the panel opens. */
export function mountFeedback(container, getContext) {
  const root = node('section', '', 'studio-feedback');
  root.innerHTML = `
    <style>
      .studio-feedback{display:grid;gap:12px;min-width:0;overflow-wrap:anywhere}
      .studio-feedback .fb-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .studio-feedback .fb-row button{flex:1 1 auto}
      .studio-feedback [aria-pressed=true]{border-color:var(--ui-accent)}
      .studio-feedback .fb-stack{display:grid;gap:10px;min-width:0}
      .studio-feedback [hidden],.studio-feedback p:empty{display:none}
      .studio-feedback label{display:grid;gap:6px;font-weight:550}
      .studio-feedback select,.studio-feedback textarea{width:100%;min-width:0;background:var(--ui-control);color:var(--ui-fg);border:1px solid var(--ui-border);padding:10px;border-radius:8px;font:400 16px/1.4 system-ui;user-select:text;-webkit-user-select:text}
      .studio-feedback textarea{resize:vertical}
      .studio-feedback label.fb-check{display:flex;align-items:center;gap:8px;min-height:40px;font-weight:400}
      .studio-feedback input[type=checkbox]{flex:none;width:20px;height:20px;margin:0}
      .studio-feedback summary{padding:9px 0;line-height:1.4}
      .studio-feedback details{padding:4px 0}
      .studio-feedback p{margin:0;line-height:1.45;white-space:pre-wrap}
      .studio-feedback .fb-muted{font-size:14px;color:var(--ui-muted)}
      .studio-feedback .fb-warning{color:var(--ui-warning)}
      .studio-feedback ol{padding-inline-start:20px;margin:4px 0 8px}
    </style>
    <div class="fb-row">
      <button type="button" aria-pressed="true">Write feedback</button>
      <button type="button" aria-pressed="false">My feedback</button>
    </div>
    <p class="fb-muted" data-storage></p>
    <p role="status" aria-live="polite"></p>
    <div class="fb-stack" data-write>
      <label>Type<select></select></label>
      <label>What would you like to share?
        <textarea rows="4" maxlength="1600" placeholder="I was trying to…" required></textarea>
      </label>
      <details><summary>Review screen details</summary></details>
      <button type="button" disabled>Save feedback</button>
    </div>
    <div class="fb-stack" data-list hidden></div>`;
  container.replaceChildren(root);
  const [write, mine, submit] = root.querySelectorAll('button');
  const editor = root.querySelector('[data-write]');
  const list = root.querySelector('[data-list]');
  const status = root.querySelector('[role=status]');
  const storage = root.querySelector('[data-storage]');
  const kind = editor.querySelector('select');
  const message = editor.querySelector('textarea');
  const review = editor.querySelector('details');
  for (const [value, label] of topics) kind.add(new Option(label, value));

  const local = new Map();
  const remote = new Map();
  let connected = false, busy = false;
  let selectedFields = [];
  let openId;
  let editing;

  function capture() {
    const summary = review.querySelector('summary');
    review.replaceChildren(summary);
    selectedFields = contextFields(getContext()).map(([key, label, value]) => {
      const row = node('label', '', 'fb-check');
      const checkbox = node('input');
      checkbox.type = 'checkbox';
      checkbox.checked = true;
      row.append(checkbox, node('span', label + ' · ' + value));
      review.append(row);
      return {key, value, checkbox};
    });
    review.hidden = !selectedFields.length;
    function describe() {
      const count = selectedFields.filter(field => field.checkbox.checked).length;
      summary.textContent = count ? 'Review screen details (' + count + ')' : 'Screen details omitted';
    }
    review.onchange = describe;
    describe();
  }

  function readLocal() {
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(localPrefix)) continue;
        try {
          const item = JSON.parse(localStorage.getItem(key));
          if (item?.id && key === localPrefix + item.id) local.set(item.id, item);
        } catch { /* Other entries can still be read. */ }
      }
    } catch { /* Storage is optional on a private tab. */ }
  }

  function saveLocal(item) {
    local.set(item.id, item);
    try {
      localStorage.setItem(localPrefix + item.id, JSON.stringify(item));
      return 'Saved on this device only. Open My feedback to retry or export.';
    } catch {
      return 'Kept in this tab only. Export from My feedback before closing.';
    }
  }

  function accept(item) {
    remote.set(item.id, item);
    if (local.delete(item.id)) {
      try { localStorage.removeItem(localPrefix + item.id); } catch { /* Prefer confirmed receipt. */ }
    }
  }

  function showList(active) {
    editor.hidden = active;
    list.hidden = !active;
    write.setAttribute('aria-pressed', String(!active));
    mine.setAttribute('aria-pressed', String(active));
  }

  function updateControls() {
    submit.textContent = connected ? 'Save feedback' : 'Save on this device';
    storage.className = connected ? 'fb-muted' : 'fb-warning';
    storage.textContent = connected ? 'Private to your studio.' : 'Private site unavailable. New feedback stays on this device.';
    submit.disabled = busy || !message.value.trim();
    write.disabled = Boolean(editing);
    for (const action of list.querySelectorAll('button')) {
      action.disabled = Boolean(editing) && !action.closest('.fb-edit');
    }
  }

  async function perform(action) {
    if (busy) return;
    busy = true;
    root.setAttribute('aria-busy', 'true');
    const controls = root.querySelectorAll('button,textarea,input,select');
    for (const control of controls) control.disabled = true;
    try {
      await action();
    } catch {
      status.textContent = 'Couldn’t confirm the save. Your changes are here. Retry when connected.';
    } finally {
      for (const control of controls) control.disabled = false;
      root.removeAttribute('aria-busy');
      busy = false;
      updateControls();
    }
  }

  function renderList() {
    const combined = new Map([...remote, ...local]);
    const items = [...combined.values()].sort((left, right) => right.updated - left.updated);
    list.replaceChildren();
    const actions = node('div', '', 'fb-row');
    actions.append(button('Refresh', refresh));
    if (items.length) actions.append(button('Export feedback', () => exportNotes(items)));
    list.append(actions);
    if (!items.length) list.append(node('p', connected ? 'Your saved feedback will appear here.' : 'No feedback saved on this device.'));
    for (const item of items) {
      const onDevice = local.has(item.id);
      const resolved = item.status === 'resolved';
      const entry = node('details');
      const title = [onDevice && 'Local only', resolved ? 'Resolved' : 'Open', topics.get(item.kind) || 'Feedback'].filter(Boolean);
      const heading = node('summary', title.join(' · '));
      heading.append(node('p', item.text.slice(0, 92) + (item.text.length > 92 ? '…' : ''), 'fb-muted'));
      const body = node('div', '', 'fb-stack');
      body.append(node('p', item.text), node('p', dateLabel(item.created), 'fb-muted'));
      const context = contextFields(item.context);
      if (context.length) {
        const details = node('details');
        details.append(node('summary', 'Screen details'));
        for (const [, label, value] of context) details.append(node('p', label + ' · ' + value));
        body.append(details);
      }
      const history = node('details');
      const timeline = node('ol');
      history.append(node('summary', 'Status history'), timeline);
      for (const change of item.history ?? []) timeline.append(node('li', dateLabel(change.at) + ' · ' + change.text));
      body.append(history);
      const buttons = node('div', '', 'fb-row');
      buttons.append(button('Edit feedback', () => edit(item, body, buttons)),
        button(resolved ? 'Reopen' : 'Mark resolved', () => changeItem(item, {status:resolved ? 'open' : 'resolved'})));
      if (onDevice) buttons.append(button('Retry sync', () => retry(item)));
      body.append(buttons);
      entry.append(heading, body);
      entry.open = openId === item.id;
      list.append(entry);
    }
  }

  function edit(item, body, actions) {
    if (editing) {
      editing.closest('details').open = true;
      editing.focus();
      return;
    }
    const draft = node('textarea');
    draft.rows = 4;
    draft.maxLength = 1600;
    draft.value = item.text;
    draft.setAttribute('aria-label', 'Edit feedback');
    editing = draft;
    const cancel = () => {
      editing = null;
      draft.remove();
      controls.remove();
      actions.hidden = false;
      updateControls();
    };
    const controls = node('div', '', 'fb-row fb-edit');
    controls.append(button('Save changes', () => {
      if (!draft.value.trim()) return draft.focus();
      if (draft.value.trim() === item.text) return cancel();
      changeItem(item, {text:draft.value.trim()});
    }), button('Cancel', cancel));
    actions.hidden = true;
    body.append(draft, controls);
    updateControls();
    draft.focus();
  }

  function changeItem(item, changes) {
    return perform(async () => {
      const text = changes.text ? 'Feedback edited' : changes.status === 'open' ? 'Reopened' : 'Marked resolved';
      if (local.has(item.id)) {
        const updated = Date.now();
        status.textContent = saveLocal({...item, ...changes, updated, history:[...item.history, {at:updated, text}]});
      } else {
        accept(await request('PATCH', {id:item.id, ...changes}));
        connected = true;
        status.textContent = text + '.';
      }
      editing = null;
      openId = item.id;
      renderList();
    });
  }

  function retry(item) {
    return perform(async () => {
      const {id, kind, text, context} = item;
      let receipt = remote.get(id) || await request('POST', {id, kind, text, context});
      if (receipt.status !== item.status || receipt.text !== text) {
        receipt = await request('PATCH', {id, text, status:item.status});
      }
      accept(receipt);
      connected = true;
      openId = id;
      status.textContent = 'Saved to your private studio.';
      renderList();
    });
  }

  function refresh() {
    if (editing) return;
    if (!message.value.trim()) capture();
    return perform(async () => {
      status.textContent = '';
      storage.textContent = 'Checking your private studio…';
      readLocal();
      try {
        const items = await request('GET');
        remote.clear();
        for (const item of items) {
          const pending = local.get(item.id);
          if (pending?.text === item.text && pending.status === item.status) accept(item);
          else remote.set(item.id, item);
        }
        connected = true;
      } catch { connected = false; }
      renderList();
    });
  }

  write.onclick = () => showList(false);
  mine.onclick = () => showList(true);
  message.oninput = updateControls;
  submit.onclick = () => perform(async () => {
    const text = message.value.trim();
    if (!text) return;
    const context = Object.fromEntries(selectedFields.filter(field => field.checkbox.checked).map(field => [field.key, field.value]));
    const data = {id:feedbackId(), kind:kind.value, text, context};
    if (connected) {
      try {
        accept(await request('POST', data));
        status.textContent = 'Saved to your private studio.';
      } catch { connected = false; }
    }
    if (!connected) {
      const created = Date.now();
      status.textContent = saveLocal({...data, status:'open', created, updated:created, history:[{at:created, text:'Saved locally'}]});
    }
    message.value = '';
    openId = data.id;
    review.open = false;
    capture();
    renderList();
    showList(true);
  });
  return refresh;
}
