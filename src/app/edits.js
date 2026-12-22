// Cambios hechos a mano. Se guardan aparte para que sigan valiendo aunque se muevan los ajustes.
export function createEdits() {
  let state = { changed: new Map(), added: [] };
  let past = [];
  let future = [];
  let nextId = 1;

  const commit = (next) => {
    past.push(state);
    future = [];
    state = next;
  };
  const copy = () => ({ changed: new Map(state.changed), added: [...state.added] });

  return {
    apply: (notes) =>
      [...notes.filter((n) => state.changed.get(n.id) !== null).map((n) => ({ ...n, ...state.changed.get(n.id) })), ...state.added].sort(
        (a, b) => a.time - b.time,
      ),
    update(note, patch) {
      this.batch([[note, patch]]);
    },
    remove(note) {
      this.batch([[note, null]]);
    },
    // Varios cambios que se deshacen de una vez. Cada uno es [nota, cambio]; sin cambio, se borra.
    batch(list) {
      if (!list.length) return;
      const next = copy();
      for (const [note, patch] of list) {
        const manual = next.added.findIndex((n) => n.id === note.id);
        if (manual >= 0) {
          if (patch) next.added[manual] = { ...next.added[manual], ...patch };
          else next.added.splice(manual, 1);
        } else if (patch) {
          const { midi, time, duration, velocity } = { ...note, ...patch };
          next.changed.set(note.id, { midi, time, duration, velocity, outside: false });
        } else next.changed.set(note.id, null);
      }
      commit(next);
    },
    add(note) {
      const id = `m${nextId++}`;
      const next = copy();
      next.added.push({ ...note, id });
      commit(next);
      return id;
    },
    undo() {
      if (!past.length) return;
      future.push(state);
      state = past.pop();
    },
    redo() {
      if (!future.length) return;
      past.push(state);
      state = future.pop();
    },
    reset() {
      state = { changed: new Map(), added: [] };
      past = [];
      future = [];
    },
    dump: () => ({ changed: [...state.changed], added: state.added, nextId }),
    restore(saved) {
      state = { changed: new Map(saved.changed), added: saved.added };
      nextId = saved.nextId;
      past = [];
      future = [];
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
    count: () => state.changed.size + state.added.length,
  };
}
