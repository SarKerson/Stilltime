// Map a screen rectangle through the centered object-fit: cover crop.
export function sourceRegion(width, height, frame, target) {
  if (!width || !height || !frame.width || !frame.height) return null;
  const scale = Math.max(frame.width / width, frame.height / height);
  const left = Math.max(0, target.left - frame.left);
  const top = Math.max(0, target.top - frame.top);
  const right = Math.min(frame.width, target.left - frame.left + target.width);
  const bottom = Math.min(frame.height, target.top - frame.top + target.height);
  if (right <= left || bottom <= top) return null;
  return {
    x: (width - frame.width / scale) / 2 + left / scale,
    y: (height - frame.height / scale) / 2 + top / scale,
    width: (right - left) / scale,
    height: (bottom - top) / scale,
  };
}

function linear(value) {
  const v = value / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

function luminance(r, g, b) {
  return linear(r) * 0.2126 + linear(g) * 0.7152 + linear(b) * 0.0722;
}

const hex = (rgb) => '#' + rgb.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

export function contrastStyle(rgba, color) {
  const mean = [0, 0, 0];
  for (let i = 0; i < rgba.length; i += 4) {
    for (let j = 0; j < 3; j++) mean[j] += (rgba[i + j] * 4) / rgba.length;
  }
  // Retain the local hue while moving the tint towards paper or charcoal.
  const tint = (base, amount) => base.map((v, i) => Math.round(v * (1 - amount) + mean[i] * amount));
  const custom =
    /^#[0-9a-f]{6}$/i.test(color) &&
    color
      .slice(1)
      .match(/../g)
      .map((v) => parseInt(v, 16));
  const deep = custom || tint([16, 19, 22], 0.17);
  const pale = custom || tint([255, 253, 248], 0.18);
  const darkLuminance = luminance(...deep);
  const lightLuminance = luminance(...pale);
  const tones = [];
  for (let i = 0; i < rgba.length; i += 4) {
    tones.push(luminance(rgba[i], rgba[i + 1], rgba[i + 2]));
  }
  tones.sort((a, b) => a - b);
  // Percentiles protect against textured backgrounds without reacting to
  // isolated sensor noise. Measure each label separately from the clock.
  const low = tones[Math.floor((tones.length - 1) * 0.06)];
  const high = tones[Math.ceil((tones.length - 1) * 0.94)];
  const dark = (low + 0.05) / (darkLuminance + 0.05);
  const light = (lightLuminance + 0.05) / (high + 0.05);
  const darkInk = custom ? darkLuminance <= 0.179 : dark >= light;
  const contrast = darkInk ? dark : light;
  let scrim = 'transparent';
  if (contrast < 4.5) {
    // Find the weakest local shade that makes at least 94% of sampled
    // pixels readable. Mix in sRGB before measuring linear luminance.
    const backdrop = darkInk ? 255 : 0;
    for (const alpha of [0.08, 0.16, 0.24, 0.32, 0.4, 0.48, 0.56, 0.64, 0.72, 0.8, 0.88, 0.96, 1]) {
      const mix = (value) => value * (1 - alpha) + backdrop * alpha;
      let failures = 0;
      for (let i = 0; i < rgba.length; i += 4) {
        const l = luminance(mix(rgba[i]), mix(rgba[i + 1]), mix(rgba[i + 2]));
        const ratio = darkInk ? (l + 0.05) / (darkLuminance + 0.05) : (lightLuminance + 0.05) / (l + 0.05);
        if (ratio < 4.5) failures++;
      }
      if (failures <= tones.length * 0.06) {
        scrim = `rgba(${backdrop}, ${backdrop}, ${backdrop}, ${alpha})`;
        break;
      }
    }
  }
  return {
    ink: hex(darkInk ? deep : pale),
    palette: [hex(deep), hex(pale), hex(tint([255, 245, 210], 0.35)), hex(tint([42, 56, 68], 0.35))],
    scrim,
  };
}

export async function isPhoto(blob) {
  if (!(blob instanceof Blob)) return false;
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const matches = (signature, offset = 0) => signature.every((byte, i) => bytes[offset + i] === byte);
  return (
    matches([255, 216, 255]) ||
    matches([137, 80, 78, 71, 13, 10, 26, 10]) ||
    (matches([82, 73, 70, 70]) && matches([87, 69, 66, 80], 8))
  );
}

async function storage(write, operation) {
  const db = await new Promise((resolve, reject) => {
    const open = indexedDB.open('stilltime-photos', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('background');
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('background', write ? 'readwrite' : 'readonly');
      const store = tx.objectStore('background');
      let request;
      let failure;
      function abort(error) {
        failure = error;
        tx.abort();
      }
      tx.oncomplete = () => resolve(request?.result);
      tx.onabort = () => reject(failure || tx.error || new Error('Photo storage is unavailable.'));
      try {
        request = operation(store, abort);
      } catch (error) {
        abort(error);
      }
    });
  } finally {
    db.close();
  }
}

export async function setupPhotos({ image, targets, defaultUrl }) {
  const canvas = document.createElement('canvas');
  canvas.width = 40;
  canvas.height = 20;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  // Transparent pixels in imported PNGs use the same backing in the sampler
  // and on screen.
  const backing = '#252926';
  image.style.backgroundColor = backing;
  let active = null;
  let activeBlobUrl = null;
  let frameRequest = 0;

  let library = { items: [], active: defaultUrl, styles: {}, rotate: false };
  let palette = [];
  function refresh() {
    if (frameRequest || !active || !ctx) return;
    frameRequest = requestAnimationFrame(() => {
      frameRequest = 0;
      const frame = image.getBoundingClientRect();
      for (const target of targets) {
        const crop = sourceRegion(
          active.naturalWidth,
          active.naturalHeight,
          frame,
          target.getBoundingClientRect(),
        );
        if (!crop) continue;
        ctx.fillStyle = backing;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(active, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
        const sample = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const {
          ink,
          scrim,
          palette: colors,
        } = contrastStyle(sample.data, library.styles[library.active]?.color);
        if (target.id === 'time') palette = colors;
        target.style.setProperty('--ink', ink);
        target.style.setProperty('--scrim', scrim);
      }
    });
  }

  async function apply(value, persist) {
    const custom = value instanceof Blob;
    if (custom && !(await isPhoto(value))) {
      throw new Error('Choose a JPEG, PNG, or WebP photo.');
    }
    const url = custom ? URL.createObjectURL(value) : new URL(value, document.baseURI);
    const base = new URL(document.baseURI);
    if (!custom && (url.protocol !== base.protocol || url.host !== base.host)) {
      throw new Error('Choose a local background.');
    }
    const next = new Image();
    next.src = String(url);
    try {
      await next.decode().catch(() => {
        throw new Error('This photo could not be opened.');
      });
      if (persist) await persist();
    } catch (error) {
      if (custom) URL.revokeObjectURL(url);
      throw error;
    }
    image.src = next.src;
    active = next;
    if (activeBlobUrl) URL.revokeObjectURL(activeBlobUrl);
    activeBlobUrl = custom ? url : null;
    refresh();
  }

  const get = (key) => storage(false, (store) => store.get(key));
  async function save(next, operation) {
    // Check and commit in the same transaction so an older tab cannot
    // remove another tab's imports or resurrect deleted metadata.
    const revision = library.revision || 0;
    const updated = { ...next, revision: revision + 1 };
    await storage(true, (store, abort) => {
      const request = store.get('library');
      request.onsuccess = () => {
        if ((request.result?.revision || 0) !== revision) {
          abort(Error('The photo library changed in another tab. Reload to continue.'));
          return;
        }
        try {
          operation?.(store);
          store.put(updated, 'library');
        } catch (error) {
          abort(error);
        }
      };
    });
    library = updated;
  }
  const valueFor = (id) => (library.items.some((i) => i.id === id) ? get(id) : id);
  const fonts = ['inter', 'eb-garamond', 'cormorant-garamond', 'space-grotesk', 'jetbrains-mono'];
  function appearance(style = {}) {
    const clock = document.querySelector('.clock');
    clock.style.setProperty('--font', fonts.includes(style.font) ? style.font : fonts[0]);
    clock.style.setProperty('--weight', style.weight || 400);
    clock.style.setProperty('--scale', (style.size || 100) / 100);
    refresh();
  }
  try {
    const saved = await get('library');
    if (saved) library = saved;
    else {
      const old = await get('active');
      if (old instanceof Blob) {
        const item = await describe(old);
        await save({ ...library, items: [item], active: item.id }, (store) => {
          store.put(old, item.id);
          store.delete('active');
        });
      } else if (typeof old === 'string') library.active = old;
    }
    await apply(await valueFor(library.active));
  } catch {
    library.active = defaultUrl;
    await apply(defaultUrl);
  }
  appearance(library.styles[library.active]);
  const resize = new ResizeObserver(refresh);
  for (const element of [image, ...targets]) resize.observe(element);
  window.addEventListener('resize', refresh);
  document.fonts?.ready.then(refresh);

  async function describe(file) {
    if (!(await isPhoto(file))) throw Error('Choose JPEG, PNG or WebP photos.');
    const bitmap = await createImageBitmap(file);
    const thumb = document.createElement('canvas');
    thumb.width = 240;
    thumb.height = 145;
    const scale = Math.max(240 / bitmap.width, 145 / bitmap.height);
    const w = bitmap.width * scale,
      h = bitmap.height * scale;
    thumb.getContext('2d').drawImage(bitmap, (240 - w) / 2, (145 - h) / 2, w, h);
    bitmap.close();
    return {
      id: 'photo-' + crypto.getRandomValues(new Uint32Array(4)).join('-'),
      name: file.name || 'My photo',
      thumb: thumb.toDataURL('image/jpeg', 0.78),
    };
  }
  async function select(id) {
    await apply(await valueFor(id), () => save({ ...library, active: id }));
    appearance(library.styles[id]);
  }
  let queue = Promise.resolve();
  function serialize(fn) {
    return (...args) => {
      const result = queue.then(() => fn(...args));
      queue = result.catch(() => {});
      return result;
    };
  }
  return {
    get library() {
      return library;
    },
    get palette() {
      return palette;
    },
    select: serialize(select),
    importFiles: serialize(async (files) => {
      const items = [];
      for (const file of files) items.push(await describe(file));
      const id = items[0].id;
      await apply(files[0], () =>
        save({ ...library, items: [...library.items, ...items], active: id }, (store) =>
          items.forEach((item, i) => store.put(files[i], item.id)),
        ),
      );
      appearance();
    }),
    favorite: serialize((id) =>
      save({
        ...library,
        items: library.items.map((i) => (i.id === id ? { ...i, favorite: !i.favorite } : i)),
      }),
    ),
    remove: serialize(async (id) => {
      const styles = { ...library.styles };
      delete styles[id];
      const removing = library.active === id;
      const next = {
        ...library,
        styles,
        active: removing ? defaultUrl : library.active,
        items: library.items.filter((i) => i.id !== id),
      };
      const commit = () => save(next, (store) => store.delete(id));
      if (removing) {
        await apply(defaultUrl, commit);
        appearance(styles[defaultUrl]);
      } else await commit();
    }),
    rotation: serialize((rotate) => save({ ...library, rotate })),
    advance: serialize(async () => {
      const ids = library.items.map((i) => i.id);
      if (library.rotate && ids.length) await select(ids[(ids.indexOf(library.active) + 1) % ids.length]);
    }),
    style: serialize(async (id, style) => {
      await save({ ...library, styles: { ...library.styles, [id]: style } });
      if (id === library.active) appearance(style);
    }),
    refresh,
  };
}
