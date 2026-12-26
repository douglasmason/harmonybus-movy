/** A bounded, per-tab conversation. Save completed turns only, never a draft. */
export function createAskSession(storage, key) {
  let remember = true;
  let turns = [];

  function restore() {
    try {
      const saved = JSON.parse(storage?.getItem(key) ?? 'null');
      remember = saved?.remember !== false;
      if (!remember || !Array.isArray(saved?.turns)) return;
      turns = saved.turns.slice(-4).filter(row =>
        row && ['local', 'online'].includes(row.source) &&
        typeof row.label === 'string' && row.label.length <= 120 &&
        typeof row.question === 'string' && row.question.length <= 700 &&
        typeof row.answer === 'string' && row.answer.length <= 3200
      );
    } catch {
      // The in-memory session still works when storage is unavailable.
    }
  }

  function save() {
    try {
      storage?.setItem(key, JSON.stringify({remember, turns}));
    } catch {
      try { storage?.removeItem(key); } catch {}
      storage = null;
    }
  }

  function clear(enabled = remember) {
    remember = enabled;
    turns = [];
    save();
  }

  function complete({label, question, answer, source}) {
    if (!remember) return;
    const row = {label:label.slice(0,120), question:question.slice(0,700), answer:answer.slice(0,3200), source};
    turns = [...turns.slice(-3), row];
    save();
  }

  // A local question must stay local even when the next question is online.
  function summary() {
    const online = turns.filter(row => row.source === 'online').slice(-2);
    const excerpt = (value, limit) => {
      const plain = value.replace(/\s+/g, ' ').trim();
      if (plain.length <= limit) return plain;
      return plain.slice(0,limit - 1).replace(/[\ud800-\udbff]$/, '') + '…';
    };
    if (!online.length) return '';
    const latest = online.at(-1);
    const lines = online.map(row => excerpt(row.label, 40) + ' · Q: ' + excerpt(row.question, 105));
    const prefix = lines.join('\n') + '\nA: ';
    return prefix + excerpt(latest.answer, 640 - prefix.length);
  }

  restore();
  return {clear, complete, summary,
    get remember() { return remember; },
    get history() { return turns.slice(); }
  };
}
