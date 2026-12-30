export function parseOto(bytes) {
  const view = new Uint8Array(bytes);
  let encoding = 'utf-8';
  if (view[0] === 0xff && view[1] === 0xfe) encoding = 'utf-16le';
  if (view[0] === 0xfe && view[1] === 0xff) encoding = 'utf-16be';

  let text;
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(view);
  } catch (error) {
    if (encoding !== 'utf-8') throw error;
    text = new TextDecoder('shift_jis', { fatal: true }).decode(view);
  }

  const entries = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith(';')) continue;
    const delimiter = line.indexOf('=');
    if (delimiter < 0) continue;
    const filename = line.slice(0, delimiter).trim();
    if (!/^[^/\\:]+\.wav$/i.test(filename)) continue;
    const [alias, ...timing] = line.slice(delimiter + 1).split(',').map((value) => value.trim());
    if (timing.length !== 5 || timing.some((value) => !value || !Number.isFinite(Number(value)))) continue;
    const [offset, consonant, cutoff, preutterance, overlap] = timing.map(Number);
    if (offset < 0 || consonant < 0) continue;
    entries.push({ filename, alias: alias || filename.slice(0, -4), offset, consonant, cutoff, preutterance, overlap });
  }
  return entries;
}

export async function loadLocalVoicebank(files) {
  const paths = new Map();
  const foldedPaths = new Map();
  for (const file of files) {
    const path = (file.webkitRelativePath || file.name).normalize('NFC');
    paths.set(path, file);
    const folded = path.toLowerCase();
    foldedPaths.set(folded, foldedPaths.has(folded) ? null : file);
  }
  const entries = [];

  for (const [path, file] of paths) {
    if (path.split('/').at(-1).toLowerCase() !== 'oto.ini') continue;
    const directory = path.slice(0, path.lastIndexOf('/') + 1);
    const parent = directory.replace(/[^/]+\/$/, '');
    for (const entry of parseOto(await file.arrayBuffer())) {
      const name = entry.filename.normalize('NFC');
      const candidates = [directory + name, parent + 'wav/' + name, directory + 'wav/' + name];
      const sample = candidates.map((candidate) => paths.get(candidate)).find(Boolean)
        ?? candidates.map((candidate) => foldedPaths.get(candidate.toLowerCase())).find(Boolean);
      if (sample) entries.push({ ...entry, read: () => sample.arrayBuffer() });
    }
  }

  return entries;
}
