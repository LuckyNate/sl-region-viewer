// ---------------------------------------------------------------------------
// The landmark directory, in the inventory sheet.
//
// A landmark is made from the map and kept in the inventory, so the sheet is
// where they are listed rather than the menu that made one: the sheet's head is
// inventory's own, and this draws a directory of its own inside it — one row per
// landmark, newest first, and a tap goes there.
//
// The rows are read from the store rather than held here, so the directory
// cannot list a landmark that is no longer kept.
// ---------------------------------------------------------------------------

export function createLandmarkDirectory({ store, panel, onGo }) {
  const section = document.createElement('div');
  section.className = 'invsect';

  function row(at) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = at.name;
    b.addEventListener('click', () => onGo?.(at));
    return b;
  }

  // Rebuilt when the store changes rather than polled every frame: there are a
  // handful of rows and they change when one is made, not when the world does.
  function paint() {
    section.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'invdir';
    head.textContent = 'landmarks';
    section.append(head);
    if (!store.list.length) {
      const none = document.createElement('div');
      none.className = 'invnone';
      none.textContent = 'no landmarks yet — hold the map to make one';
      section.append(none);
      return;
    }
    for (const at of store.list) section.append(row(at));
  }

  store.watch(paint);
  paint();
  panel?.append(section);

  return { paint };
}
