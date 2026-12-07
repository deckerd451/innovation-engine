// Connection request notes (migration 20261207_connection_request_note.sql).
//
// A sender may add a short note when asking to connect; only the two members
// on the request can read it, and it never changes after sending. Everything
// here tolerates the column not existing yet (before the migration is
// applied): reads return no notes and a send falls back to a plain request.
(() => {
  'use strict';
  const MAX = 280;
  const esc = (value) => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const clean = (note) => {
    const text = String(note ?? '').replace(/\s+/g, ' ').trim();
    return text ? text.slice(0, MAX) : '';
  };
  const missingColumn = (error) => !!error && (error.code === '42703' || error.code === 'PGRST204' || /request_note/.test(String(error.message || '')));

  // Notes for these connection ids, as a Map(id → note). Empty on any error.
  async function notesFor(ids) {
    const list = [...new Set((ids || []).filter(Boolean).map(String))];
    const out = new Map();
    if (!list.length || !window.supabase?.from) return out;
    try {
      const { data, error } = await window.supabase.from('connections').select('id, request_note').in('id', list);
      if (error) return out;
      (data || []).forEach(row => { if (row?.request_note) out.set(String(row.id), String(row.request_note)); });
    } catch (_) { /* notes are optional */ }
    return out;
  }

  // Inserts a pending request with the note, if any. Before the migration the
  // column is missing; then the request is sent without it and noteDropped
  // says so. Returns { error, noteDropped }.
  async function insertRequest(row, note) {
    const text = clean(note);
    if (!text) return { error: (await window.supabase.from('connections').insert(row)).error, noteDropped: false };
    const first = await window.supabase.from('connections').insert({ ...row, request_note: text });
    if (!missingColumn(first.error)) return { error: first.error, noteDropped: false };
    const second = await window.supabase.from('connections').insert(row);
    return { error: second.error, noteDropped: !second.error };
  }

  // The note as shown to the two members, labelled by who wrote it.
  function html(note, { mine = false, name = '' } = {}) {
    const text = clean(note);
    if (!text) return '';
    const who = mine ? 'Your note' : `${name ? esc(name) + '’s' : 'Their'} note`;
    return `<blockquote class="connection-request-note" data-connection-note><span class="connection-request-note-label">${who}</span><span class="connection-request-note-text">${esc(text)}</span></blockquote>`;
  }

  window.ConnectionNotes = { MAX, clean, notesFor, insertRequest, html, missingColumn };
})();
