import {createAskSession} from './studio-session.mjs';

const fields = {
  mode:'Mode', track:'Track', lesson:'Lesson', step:'Step', lastControl:'Last control',
  style:'Layout', versions:'Versions', playing:'Playback', starter:'Starter loop', audio:'Audio'
};

function readScreen(context) {
  const screen = {};
  for (const key of Object.keys(fields)) {
    const value = context?.[key];
    if (typeof value === 'string' && value.trim()) screen[key] = value.trim().slice(0,160);
  }
  return screen;
}

const loop = 'In C major, I, V, vi and IV are C, G, A minor and F. Each numeral names a scale degree. Lowercase vi means a minor chord. Count four beats per chord in the starter loop.';
const melody = 'Choose Normal Play and Track 4. Set Comp source to Follow melody. Try the first, third and fifth pads on the bottom row. Track 3 plays backing chords under the melody.';
const joint = 'In Joint Play, tap the bottom-left pad to set the harmony. Tap the leftmost pad in the second row from the top for a melody note. Try the arrow above it, then return to the note.';
const dials = 'Drag a knob to change the value shown above it on the display. Drag Jog to move between pages, or tap it to select. Turn Volume gently. Hold a track button while turning Volume to adjust that track.';
const audio = 'Tap Enable audio, choose Normal Play and tap a labeled pad on the bottom row. Look for a note under Latest output. If a note appears, check the monitor level under Audio & build and the iPad’s output volume.';

function nextAction(screen) {
  const activity = [screen.step, screen.lesson, screen.mode].filter(Boolean).join(' ');
  if (/enable audio/i.test(screen.step)) return audio;
  if (/stop the loop/i.test(screen.step)) return 'Tap Play / Stop once to stop the clock. The pads still work while playback is stopped.';
  if (/start the loop/i.test(screen.step)) return 'Tap Just play to hear your session. With the starter progression, listen for the chord change at the beginning of each bar.';
  if (/knob|dial|volume|jog/i.test(activity)) return dials;
  if (/joint|both parts/i.test(activity)) return joint;
  if (/melody/i.test(activity)) return melody;
  if (/hear the loop|count four/i.test(activity)) return loop;
  if (/chord play/i.test(screen.mode)) return 'Choose one of the labeled chord steps. In Queued mode, the chord changes at the next boundary. Watch the selected chord and listen for the change.';
  if (/scale finding/i.test(screen.mode)) return 'Tap Start listening and allow microphone access. Play a few different notes, select a candidate scale and tap Copy when you want to apply it.';
  if (/grid sequencer/i.test(screen.mode)) return 'Tap a step to add a note. Hold the step and tap the pads to set pitches. Tap Play / Stop to hear the result.';
  if (/playing|true|^on$|^yes$/i.test(screen.playing)) return melody;
  return 'Tap Just play to hear the current session. To play a note yourself, choose Normal Play and tap a labeled pad in the bottom row. Try the Hear the loop lesson for a guided start.';
}

function builtIn(question, screen) {
  if (/silent|sound|hear|audio|quiet|speaker|mute/i.test(question)) return audio;
  if (/style|surface|layout|icon|look like|device view/i.test(question)) return 'Tap Device at the top for physical-style controls and icons. Tap Studio for the labeled workspace. Both layouts share the same session.';
  if (/tutorial|lessons?|guide me/i.test(question)) return 'Tap Lessons and choose Hear the loop. Follow the highlighted controls. Use Next to move on, Back to repeat a step or Exit to return to playing.';
  if (/fill|starter|preload|load.*loop/i.test(question)) return 'Tap Load I–V–vi–IV to start a fresh session with four bars on Track 1. Tap Just play to listen. ' + loop;
  if (/jog|volume|knob|dial|drag|rotat/i.test(question)) return dials;
  if (/joint|approach|both hands/i.test(question)) return joint;
  if (/melody|comping|accompan|follow/i.test(question)) return melody;
  if (/conductor|track 1|track one/i.test(question)) return 'Track 1 sets the harmony. Track 2 plays bass, Track 3 adds chords and Track 4 plays the melody. ' + loop;
  if (/progression|numeral|minor|four chords|loop|\bvi\b|\bIV\b/i.test(question)) return loop;
  if (/save|export|backup/i.test(question)) return 'Stop playback and release the controls. Open Session files and choose Save in browser. Use Export for a separate backup.';
  if (/color|colour|tint/i.test(question)) return 'Open Appearance and touch the color wheel to tint the controls. Neutral returns the background to grey. Pad colors follow the music.';
  if (/next|start|try|step|this mode|play now/i.test(question)) return nextAction(screen);
  return 'The built-in guide covers the starter loop, tracks, pads, audio, knobs and saving. Here’s one thing to try now. ' + nextAction(screen);
}

function suggestions(screen) {
  const questions = ['What should I try next?'];
  if (/off|disabled|false|^no$/i.test(screen.audio)) questions.push('Why is it silent?');
  if (/knob|volume|jog|dial/i.test(screen.lastControl + ' ' + screen.lesson)) questions.push('How do I turn the dials?');
  if (/joint/i.test(screen.mode)) questions.push('How do I play both hands?');
  if (/melody|4/i.test(screen.track + ' ' + screen.lesson)) questions.push('How do I add accompaniment?');
  questions.push('What does I–V–vi–IV mean?', 'What does the conductor do?');
  return questions.slice(0,3);
}

async function request(controller, payload) {
  const timer = setTimeout(() => controller.abort(), payload ? 30000 : 5000);
  try {
    const response = await fetch('/api/ask', {
      method:payload ? 'POST' : 'GET', signal:controller.signal, cache:'no-store', redirect:'error', mode:'same-origin',
      ...(payload && {headers:{'Content-Type':'application/json'}, body:JSON.stringify(payload)})
    });
    if (!response.ok) throw new Error('Coach unavailable');
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/** Mount once. Call the returned function when the Ask panel opens. */
export function mountAsk(container, getContext) {
  let storage;
  try { storage = window.sessionStorage; } catch {}
  const session = createAskSession(storage, 'hb.studio.ask.v1');
  const root = document.createElement('section');
  root.className = 'studio-ask';
  root.innerHTML = `
    <style>
      .studio-ask{display:grid;gap:12px;min-width:0;overflow-wrap:anywhere}
      .studio-ask [hidden],.studio-ask p:empty{display:none}
      .studio-ask p{margin:0;white-space:pre-wrap;line-height:1.45}
      .studio-ask .ask-meta{font-size:14px;color:var(--ui-muted)}
      .studio-ask .ask-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .studio-ask .ask-row button{flex:1 1 auto}
      .studio-ask label{display:grid;gap:6px}
      .studio-ask textarea{resize:vertical;width:100%;min-width:0;color:var(--ui-fg);background:var(--ui-control);border:1px solid var(--ui-border);border-radius:8px;padding:10px;font:16px/1.4 system-ui;-webkit-user-select:text;user-select:text}
      .studio-ask .ask-check{display:flex;align-items:center;min-height:44px}
      .studio-ask .ask-check input{width:20px;height:20px}
      .studio-ask .ask-result{display:grid;gap:6px;padding:12px;background:var(--ui-panel);border-left:3px solid var(--ui-accent);-webkit-user-select:text;user-select:text}
      .studio-ask details{padding:4px 0}
      .studio-ask summary{padding:10px 0}
      .studio-ask [data-past] p{margin-bottom:10px}
    </style>
    <p class="ask-meta" data-location></p>
    <div class="ask-row" data-suggestions aria-label="Instant answers on this device"></div>
    <div class="ask-result" role="status" aria-atomic="true" hidden>
      <strong></strong><p></p><span class="ask-meta"></span>
    </div>
    <label>Your question<textarea rows="2" maxlength="700" placeholder="How can I play a melody over these chords?"></textarea></label>
    <div class="ask-row">
      <button type="button" data-local>Ask on device</button>
      <button type="button" data-online hidden>Ask AI</button>
    </div>
    <p class="ask-meta" data-status></p>
    <details data-preview hidden><summary>Review what Ask AI shares</summary><p></p></details>
    <div class="ask-row">
      <label class="ask-check"><input type="checkbox">Remember in this tab</label>
      <button type="button" data-clear>Clear conversation</button>
    </div>
    <details data-past hidden><summary>Earlier questions</summary><div></div></details>`;
  container.replaceChildren(root);
  const find = selector => root.querySelector(selector);
  const input = find('textarea');
  const local = find('[data-local]');
  const online = find('[data-online]');
  const remember = find('input');
  const notice = find('[data-status]');
  const result = find('.ask-result');
  const preview = find('[data-preview]');
  const past = find('[data-past]');
  let screen = {}, label = '', pending = null, probe = null;
  remember.checked = session.remember;

  function controls() {
    local.disabled = online.disabled = !!pending || !input.value.trim();
    input.readOnly = !!pending;
    for (const choice of find('[data-suggestions]').children) choice.disabled = !!pending;
  }

  function display(row) {
    result.hidden = !row;
    find('.ask-result strong').textContent = row?.question || '';
    find('.ask-result p').textContent = row?.answer || '';
    find('.ask-result span').textContent = row ? (row.source === 'online' ? 'AI' : 'On device') + ' · ' + row.label : '';
    const earlier = session.history.slice(0,-1).reverse();
    past.hidden = !earlier.length;
    const list = find('[data-past] div');
    list.replaceChildren();
    for (const turn of earlier) {
      const title = document.createElement('strong'), answer = document.createElement('p');
      title.textContent = turn.question;
      answer.textContent = turn.answer;
      list.append(title,answer);
    }
    const lines = Object.entries(screen).map(([key,value]) => fields[key] + ' · ' + value);
    const history = session.summary();
    if (history) lines.push('Recent AI conversation',history);
    find('[data-preview] p').textContent = lines.join('\n');
  }

  function availability(enabled) {
    online.hidden = preview.hidden = !enabled;
    notice.textContent = enabled
      ? 'Ask AI sends your question, screen details' + (session.remember ? ' and recent AI conversation' : '') + '. On-device answers stay here.'
      : 'Use the built-in guide on this device. Live AI is unavailable.';
  }

  function complete(question, answer, source, location = label) {
    const row = {question,answer,source,label:location};
    session.complete(row);
    display(row);
  }

  function askLocal(prompt) {
    const question = prompt || input.value.trim();
    if (!question || pending) return;
    complete(question, builtIn(question,screen), 'local');
    if (!prompt) input.value = '';
    controls();
  }

  online.onclick = async () => {
    const question = input.value.trim();
    if (online.hidden || !question || pending) return;
    const controller = new AbortController();
    pending = controller;
    const context = screen;
    const place = label;
    controls();
    notice.textContent = 'Asking AI…';
    try {
      const data = await request(controller, {question, context, history:session.summary()});
      if (pending !== controller) return;
      if (typeof data?.answer !== 'string' || !data.answer.trim()) throw new Error('Missing reply');
      complete(question, data.answer.trim(), 'online', place);
      input.value = '';
      availability(true);
    } catch {
      if (pending !== controller) return;
      complete(question, builtIn(question,context), 'local', place);
      notice.textContent = 'AI could not reply. Showing the on-device guide. Your question is ready to retry.';
    } finally {
      if (pending === controller) {
        pending = null;
        controls();
      }
    }
  };

  function clear(keepDraft) {
    pending?.abort();
    pending = null;
    session.clear(remember.checked);
    if (!keepDraft) input.value = '';
    display();
    availability(!online.hidden);
    controls();
  }
  remember.onchange = () => clear(true);
  find('[data-clear]').onclick = () => clear(false);
  input.oninput = controls;
  local.onclick = () => askLocal();

  return async function refresh() {
    screen = readScreen(getContext());
    label = [screen.mode,screen.track?'Track '+screen.track:'',screen.lesson,screen.step].filter(Boolean).join(' · ') || 'Studio';
    find('[data-location]').textContent = label;
    const choices = find('[data-suggestions]');
    choices.replaceChildren();
    for (const question of suggestions(screen)) {
      const choice = document.createElement('button');
      choice.type = 'button';
      choice.textContent = question;
      choice.onclick = () => askLocal(question);
      choices.append(choice);
    }
    display(session.history.at(-1));
    controls();
    probe?.abort();
    const controller = new AbortController();
    probe = controller;
    if (!pending) notice.textContent = 'Instant answers are available on this device.';
    let enabled = false;
    try { enabled = (await request(controller))?.enabled === true; } catch {}
    if (probe === controller && !pending) availability(enabled);
  };
}
