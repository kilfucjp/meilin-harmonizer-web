import './vendor/pinyin-pro-3-29-5.mjs';

const initials = {
  b: 'ㄅ', p: 'ㄆ', m: 'ㄇ', f: 'ㄈ', d: 'ㄉ', t: 'ㄊ', n: 'ㄋ', l: 'ㄌ', g: 'ㄍ', k: 'ㄎ', h: 'ㄏ',
  j: 'ㄐ', q: 'ㄑ', x: 'ㄒ', zh: 'ㄓ', ch: 'ㄔ', sh: 'ㄕ', r: 'ㄖ', z: 'ㄗ', c: 'ㄘ', s: 'ㄙ',
};
const finals = {
  a: 'ㄚ', o: 'ㄛ', e: 'ㄜ', ê: 'ㄝ', ai: 'ㄞ', ei: 'ㄟ', ao: 'ㄠ', ou: 'ㄡ', an: 'ㄢ', en: 'ㄣ',
  ang: 'ㄤ', eng: 'ㄥ', er: 'ㄦ', i: 'ㄧ', ia: 'ㄧㄚ', io: 'ㄧㄛ', ie: 'ㄧㄝ', iai: 'ㄧㄞ', iao: 'ㄧㄠ',
  iu: 'ㄧㄡ', iou: 'ㄧㄡ', ian: 'ㄧㄢ', in: 'ㄧㄣ', iang: 'ㄧㄤ', ing: 'ㄧㄥ', iong: 'ㄩㄥ',
  u: 'ㄨ', ua: 'ㄨㄚ', uo: 'ㄨㄛ', uai: 'ㄨㄞ', ui: 'ㄨㄟ', uei: 'ㄨㄟ', uan: 'ㄨㄢ', un: 'ㄨㄣ',
  uen: 'ㄨㄣ', uang: 'ㄨㄤ', ueng: 'ㄨㄥ', ong: 'ㄨㄥ', ü: 'ㄩ', üe: 'ㄩㄝ', üan: 'ㄩㄢ', ün: 'ㄩㄣ',
};
const leadingY = { yi: 'i', ya: 'ia', yo: 'io', ye: 'ie', yao: 'iao', you: 'iou', yan: 'ian', yin: 'in',
  yang: 'iang', ying: 'ing', yong: 'iong', yu: 'ü', yue: 'üe', yuan: 'üan', yun: 'ün' };
const leadingW = { wu: 'u', wa: 'ua', wo: 'uo', wai: 'uai', wei: 'uei', wan: 'uan', wen: 'uen',
  wang: 'uang', weng: 'ueng' };

function zhuyin(syllable) {
  const onset = syllable.match(/^(zh|ch|sh|[bpmfdtnlgkhjqxrzcs])/u)?.[0] ?? '';
  if (/^(zh|ch|sh|r|z|c|s)i$/.test(syllable)) return initials[onset];
  let rime = leadingY[syllable] ?? leadingW[syllable] ?? syllable.slice(onset.length).replaceAll('v', 'ü');
  if (['j', 'q', 'x'].includes(onset) && rime.startsWith('u')) rime = 'ü' + rime.slice(1);
  return finals[rime] ? (initials[onset] ?? '') + finals[rime] : '';
}

const contours = {
  1: [3, 3, 2],
  2: [-2, 0, 4],
  3: [-1, -4, 0],
  4: [4, 0, -4],
  5: [0, -1, -2],
};

function selectAlias(entries, syllable, previous) {
  const symbol = zhuyin(syllable);
  const tail = zhuyin(previous ?? '').at(-1);
  const candidates = previous && tail && symbol ? [`${tail} ${symbol}`] : [];
  if (!previous && symbol) candidates.push(`- ${symbol}`);
  if (symbol) candidates.push(symbol);
  candidates.push(syllable);
  if (symbol) candidates.push(`- ${symbol}`);
  for (const alias of candidates) {
    if (entries.has(alias)) return entries.get(alias);
  }

  // Other VCV recordings may supply this syllable. Drop the unrelated leading vowel
  // up to the overlap marker, leaving its onset and the remaining timing intact.
  if (!symbol) return undefined;
  const fallback = [...entries.values()].find(({ alias }) => alias.endsWith(` ${symbol}`) && !alias.startsWith('- '));
  if (!fallback) return undefined;
  const skip = Math.max(0, Math.min(fallback.overlap, fallback.preutterance));
  return {
    ...fallback, offset: fallback.offset + skip, preutterance: fallback.preutterance - skip,
    consonant: Math.max(0, fallback.consonant - skip), overlap: 0,
    cutoff: fallback.cutoff < 0 ? Math.min(-1, fallback.cutoff + skip) : fallback.cutoff,
  };
}

export function planMandarin(text, voicebank) {
  const input = text.trim();
  if (!input || Array.from(input).length > 100) throw new RangeError('請輸入 1 至 100 個中文字或標點。');
  const aliases = new Map();
  for (const entry of voicebank) {
    if (!entry.raw && !aliases.has(entry.alias)) aliases.set(entry.alias, entry);
  }

  const phrases = [];
  for (const match of input.matchAll(/(\p{Script=Han}+)|([^\p{Script=Han}]+)/gu)) {
    if (!match[1]) {
      if (/[^\p{P}\s]/u.test(match[2])) throw new RangeError('中文試聽目前接受漢字和標點。');
      if (phrases.length) phrases.at(-1).pauseMs = /[。！？!?；;.]|\n/.test(match[2]) ? 240 : 130;
      continue;
    }
    const phrase = match[1];
    const characters = Array.from(phrase);
    const pronunciation = globalThis.pinyinPro.pinyin(phrase, {
      type: 'array', toneType: 'num', toneSandhi: { yi: true, bu: true, thirdTone: true },
    });
    let previous;
    const clips = pronunciation.map((value, index) => {
      const reading = value.match(/^([a-züêv]+)([1-5])$/u);
      const character = characters[index];
      if (!reading) throw new RangeError(`無法取得「${character}」的讀音。`);
      const [, syllable, number] = reading;
      const tone = /[嗎吗]/.test(character) ? 5 : Number(number);
      const entry = selectAlias(aliases, syllable, previous);
      if (!entry) throw new RangeError(`目前聲庫沒有「${character}」（${syllable}${tone}）可用的發音。`);
      previous = syllable;
      const toneContour = tone === 3 && index < pronunciation.length - 1 ? [-1, -4, -4] : contours[tone];
      return { entry, reading: `${syllable}${tone}`, toneContour, durationMs: tone === 5 ? 170 : 235 };
    });
    const last = clips.at(-1);
    last.durationMs += 45;
    for (const [index, clip] of clips.entries()) {
      const next = clips[index + 1]?.entry;
      const fixed = Math.max(clip.entry.consonant, clip.entry.preutterance);
      const nextLead = next ? Math.max(0, next.preutterance - Math.max(0, next.overlap)) : 0;
      clip.durationMs = Math.max(clip.durationMs, fixed - Math.max(0, clip.entry.preutterance) + nextLead + 70);
    }
    phrases.push({ clips, pauseMs: 0 });
  }
  if (!phrases.length) throw new RangeError('請輸入要試聽的中文字。');
  phrases.at(-1).pauseMs = 0;
  return phrases;
}
