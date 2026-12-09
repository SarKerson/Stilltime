const DARK = '#202321';
const LIGHT = '#fffdf7';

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

const darkLuminance = luminance(32, 35, 33);
const lightLuminance = luminance(255, 253, 247);

export function contrastStyle(rgba) {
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
  const darkInk = dark >= light;
  const contrast = Math.max(dark, light);
  let scrim = 'transparent';
  if (contrast < 4.5) {
    // Find the weakest local shade that makes at least 94% of sampled
    // pixels readable. Mix in sRGB before measuring linear luminance.
    const backdrop = darkInk ? 255 : 0;
    for (const alpha of [0.08, 0.16, 0.24, 0.32, 0.40, 0.48, 0.56, 0.64]) {
      const mix = value => value * (1 - alpha) + backdrop * alpha;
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
  return { ink: darkInk ? DARK : LIGHT, scrim };
}

export async function isPhoto(blob) {
  if (!(blob instanceof Blob)) return false;
  const bytes = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const matches = (signature, offset = 0) => signature.every((byte, i) => bytes[offset + i] === byte);
  return matches([255, 216, 255])
    || matches([137, 80, 78, 71, 13, 10, 26, 10])
    || (matches([82, 73, 70, 70]) && matches([87, 69, 66, 80], 8));
}

async function storedPhoto(write, value) {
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
      const request = write ? store.put(value, 'active') : store.get('active');
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error || new Error('Photo storage is unavailable.'));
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

  function refresh() {
    if (frameRequest || !active || !ctx) return;
    frameRequest = requestAnimationFrame(() => {
      frameRequest = 0;
      const frame = image.getBoundingClientRect();
      for (const target of targets) {
        const crop = sourceRegion(active.naturalWidth, active.naturalHeight, frame, target.getBoundingClientRect());
        if (!crop) continue;
        ctx.fillStyle = backing;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(active, crop.x, crop.y, crop.width, crop.height, 0, 0, canvas.width, canvas.height);
        const sample = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const { ink, scrim } = contrastStyle(sample.data);
        target.style.setProperty('--ink', ink);
        target.style.setProperty('--scrim', scrim);
      }
    });
  }

  async function apply(value, persist) {
    const custom = value instanceof Blob;
    if (custom && !await isPhoto(value)) {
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
      await next.decode().catch(() => { throw new Error('This photo could not be opened.'); });
      if (persist) {
        await storedPhoto(true, value).catch(() => { throw new Error('Could not save this background on this device.'); });
      }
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

  // Restore directly to the saved image. A denied database or unusable
  // record still leaves the bundled background usable.
  let restored = false;
  try {
    const saved = await storedPhoto(false);
    if (saved instanceof Blob || typeof saved === 'string') {
      await apply(saved, false);
      restored = true;
    }
  } catch { /* use bundled background */ }
  if (!restored) await apply(defaultUrl, false);

  const resize = new ResizeObserver(refresh);
  for (const element of [image, ...targets]) resize.observe(element);
  window.addEventListener('resize', refresh);
  document.fonts?.ready.then(refresh);

  // Serialize selections so slow decoding or persistence cannot restore an
  // older selection after a newer one.
  let queue = Promise.resolve();
  function choose(value) {
    const result = queue.then(() => apply(value, true));
    queue = result.catch(() => {});
    return result;
  }
  return {
    setFile: file => choose(file),
    setDefault: url => choose(url),
    reset: () => choose(defaultUrl),
    refresh,
  };
}
