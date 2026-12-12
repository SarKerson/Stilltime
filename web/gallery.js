const el = (id) => document.getElementById(id);
export function gallery(photos, select, syncPhotoName, report) {
  function draw() {
    const { active, items, styles, rotate } = photos.library;
    const style = styles[active] || {};
    el('font').value = style.font || 'inter';
    el('weight').value = style.weight || 400;
    el('size').value = style.size || 100;
    el('rotate').checked = rotate;
    el('color').value = style.color || photos.palette[1] || '#fffdf7';
    el('auto').setAttribute('aria-pressed', !style.color);
    el('palette').replaceChildren(
      ...photos.palette.map((color) => {
        const button = document.createElement('button');
        button.style.background = color;
        button.setAttribute('aria-label', color);
        button.onclick = () => edit({ color });
        return button;
      }),
    );
    const sorted = [...items].sort((a, b) => Number(!!b.favorite) - Number(!!a.favorite));
    el('personal').replaceChildren(
      ...sorted.map((item) => {
        const card = document.createElement('div');
        card.className = 'card';
        const pick = document.createElement('button');
        pick.className = 'preset';
        pick.setAttribute('aria-pressed', item.id === active);
        const img = new Image();
        img.src = item.thumb;
        img.alt = item.name;
        pick.append(img);
        pick.onclick = () => select(() => photos.select(item.id));
        const star = document.createElement('button');
        star.textContent = item.favorite ? '★' : '☆';
        star.setAttribute('aria-label', 'Favorite ' + item.name);
        star.setAttribute('aria-pressed', !!item.favorite);
        star.onclick = () => run(photos.favorite(item.id));
        const remove = document.createElement('button');
        remove.textContent = 'Delete';
        remove.onclick = () => {
          if (confirm('Remove ' + item.name + ' from Stilltime?')) run(photos.remove(item.id));
        };
        card.append(pick, star, remove);
        return card;
      }),
    );
  }
  async function run(promise) {
    try {
      await promise;
      syncPhotoName();
    } catch (err) {
      report(err.message);
    }
    draw();
  }
  function edit(patch) {
    const { active, styles } = photos.library;
    const style = {
      font: el('font').value,
      size: +el('size').value,
      weight: +el('weight').value,
      color: styles[active]?.color,
      ...patch,
    };
    run(photos.style(active, style));
  }
  for (const key of ['font', 'size', 'weight']) el(key).onchange = () => edit({});
  el('color').onchange = (e) => edit({ color: e.target.value });
  el('auto').onclick = () => edit({ color: null });
  el('restore').onclick = () => run(photos.style(photos.library.active, {}));
  el('rotate').onchange = (e) => run(photos.rotation(e.target.checked));
  return draw;
}
