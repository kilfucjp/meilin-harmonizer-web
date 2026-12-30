import { preview } from '../../../packages/dsp/preview.mjs';
import { renderSequence } from '../../../packages/dsp/sequence.mjs';
import { loadLocalVoicebank, parseOto } from '../../../packages/voicebank/oto.mjs';
import { prepareSampleVoice } from '../../../packages/voicebank/sample.mjs';

const byId = (id) => document.getElementById(id);
const play = byId('play');
const playMandarin = byId('play-mandarin');
const stopMandarin = byId('stop-mandarin');
const mandarinStatus = byId('mandarin-status');
const status = byId('status');
const source = byId('source');
const phoneme = byId('phoneme');
const folder = byId('voicebank-folder');
const bankStatus = byId('voicebank-status');
const assets = new URL('../assets/meilin/', import.meta.url);
const prepared = new WeakMap();
let entries = [];
let mandarinSupplement = [];
let importVersion = 0;
let audio;
let sequenceVoice;
let sequenceStopped = false;

async function readAsset(filename) {
  const response = await fetch(new URL(filename.split('/').map(encodeURIComponent).join('/'), assets));
  if (!response.ok) throw new Error(`Cannot load voicebank file: ${filename}`);
  return response.arrayBuffer();
}

function showBank(next, message = '', supplement = []) {
  entries = next;
  mandarinSupplement = supplement;
  const indexed = document.createElement('optgroup');
  indexed.label = '索引發音';
  const recordings = document.createElement('optgroup');
  recordings.label = '原始錄音';
  entries.forEach((entry, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = entry.alias;
    (entry.raw ? recordings : indexed).append(option);
  });
  phoneme.replaceChildren(indexed);
  if (recordings.children.length) phoneme.append(recordings);
  bankStatus.textContent = message;
  bankStatus.hidden = !message || source.value !== 'meilin';
}

async function loadBuiltIn() {
  const catalog = await fetch(new URL('full/files.json', assets));
  if (catalog.status === 404) {
    const index = parseOto(await readAsset('oto.ini'));
    showBank(index.map((entry) => ({ ...entry, read: () => readAsset(entry.filename) })));
    return;
  }
  if (!catalog.ok) throw new Error('Cannot load the Meilin recording catalog.');

  const files = await catalog.json();
  const exact = new Map();
  const folded = new Map();
  for (const filename of files) {
    if (!/^[a-zA-Z0-9._-]+\.wav$/.test(filename)) throw new Error('Invalid Meilin recording name.');
    const hex = Array.from(filename, (character) => character.charCodeAt(0).toString(16)).join('');
    exact.set(filename, () => readAsset(`full/wav/${hex}.wav`));
    const key = filename.toLowerCase();
    folded.set(key, folded.has(key) ? null : filename);
  }

  const index = parseOto(await readAsset('full/oto.ini'));
  const matched = [];
  for (const entry of index) {
    const read = exact.get(entry.filename) ?? exact.get(folded.get(entry.filename.toLowerCase()));
    if (read) matched.push({ ...entry, read });
  }
  const original = files.map((filename) => ({ alias: filename, raw: true, read: exact.get(filename) }));
  const missing = index.length - matched.length;
  // The upstream recording contains hao at its start, with no corresponding oto row.
  const filename = 'hao-mi-lang-juan-da.wav';
  const hao = { filename, alias: 'ㄏㄠ', offset: 1045, consonant: 110, cutoff: -315,
    preutterance: 95, overlap: 18, read: exact.get(filename) };
  showBank([...matched, ...original], `完整梅林聲庫：${matched.length} 筆發音、${original.length} 個原始錄音${missing ? `，${missing} 筆索引缺少對應錄音` : ''}。`, hao.read ? [hao] : []);
}

const builtIn = loadBuiltIn().catch((error) => {
  console.error(error);
  if (importVersion === 0) showBank([], '內建聲庫無法載入，請匯入本機聲庫資料夾。');
});

function setPlaybackBusy(busy) {
  for (const button of [play, playMandarin]) {
    if (busy) button.setAttribute('aria-disabled', 'true');
    else button.removeAttribute('aria-disabled');
  }
}

function finishPlayback() {
  setPlaybackBusy(false);
  status.textContent = '播放完成';
}

async function playRecording(entry) {
  const recording = audio.createBufferSource();
  recording.buffer = await audio.decodeAudioData(await entry.read());
  const gain = audio.createGain();
  gain.gain.value = Number(byId('level').value);
  recording.connect(gain).connect(audio.destination);
  recording.onended = () => {
    recording.disconnect();
    gain.disconnect();
    finishPlayback();
  };
  status.textContent = '播放原始錄音中';
  recording.start();
}

source.addEventListener('change', () => {
  const useVoicebank = source.value === 'meilin';
  byId('voicebank-controls').hidden = !useVoicebank;
  bankStatus.hidden = !useVoicebank || !bankStatus.textContent;
  byId('waveform-control').hidden = useVoicebank;
});

folder.addEventListener('change', async () => {
  if (!folder.files.length) return;
  const version = ++importVersion;
  await builtIn;
  try {
    const next = await loadLocalVoicebank(folder.files);
    if (!next.length) throw new Error('No oto.ini entries with matching WAV files.');
    if (version === importVersion) showBank(next, `已匯入 ${next.length} 筆發音。`);
  } catch (error) {
    console.error(error);
    if (version === importVersion) showBank(entries, '找不到可用的 oto.ini 與 WAV 配對。請選取聲庫根資料夾。', mandarinSupplement);
  }
});

play.addEventListener('click', async () => {
  if (play.getAttribute('aria-disabled') === 'true') return;
  setPlaybackBusy(true);
  const useVoicebank = source.value === 'meilin';
  try {
    audio ??= new AudioContext();
    await audio.resume();
    let createVoice;
    if (useVoicebank) {
      status.textContent = '準備聲庫取樣中';
      await builtIn;
      const entry = entries[phoneme.selectedIndex];
      if (!entry) throw new Error('No phoneme selected.');
      if (entry.raw) {
        await playRecording(entry);
        return;
      }
      if (!prepared.has(entry)) {
        prepared.set(entry, prepareSampleVoice(audio, entry).catch((error) => {
          prepared.delete(entry);
          throw error;
        }));
      }
      createVoice = await prepared.get(entry);
    }
    preview(audio, {
      midi: Number(byId('note').value),
      voicing: byId('voicing').value,
      waveform: byId('waveform').value,
      level: Number(byId('level').value),
    }, createVoice);
    status.textContent = '播放中';
    setTimeout(finishPlayback, 850);
  } catch (error) {
    console.error(error);
    status.textContent = useVoicebank
      ? '無法播放此發音，請選擇其他發音或確認聲庫檔案。'
      : '無法播放，請確認音訊輸出後再試。';
    setPlaybackBusy(false);
  }
});

playMandarin.addEventListener('click', async () => {
  if (playMandarin.getAttribute('aria-disabled') === 'true') return;
  setPlaybackBusy(true);
  mandarinStatus.textContent = '準備語音中';
  try {
    audio ??= new AudioContext();
    await audio.resume();
    await builtIn;
    const voice = audio.createBufferSource();
    voice.buffer = await renderMandarinPreview();
    const gain = audio.createGain();
    gain.gain.value = Number(byId('level').value);
    voice.connect(gain).connect(audio.destination);
    voice.onended = () => {
      voice.disconnect();
      gain.disconnect();
      sequenceVoice = undefined;
      stopMandarin.hidden = true;
      setPlaybackBusy(false);
      mandarinStatus.textContent = sequenceStopped ? '試聽已停止' : '序列播放完成';
    };
    sequenceVoice = voice;
    sequenceStopped = false;
    stopMandarin.hidden = false;
    mandarinStatus.textContent = '播放序列中';
    voice.start();
  } catch (error) {
    console.error(error);
    sequenceVoice = undefined;
    stopMandarin.hidden = true;
    setPlaybackBusy(false);
    mandarinStatus.textContent = error instanceof RangeError ? error.message : '無法載入中文句子的錄音。';
  }
});

async function decodeClips(clips) {
  const decoded = new Map();
  for (const clip of clips) {
    const { read } = clip.entry;
    if (!decoded.has(read)) decoded.set(read, await audio.decodeAudioData(await read()));
    clip.buffer = decoded.get(read);
  }
}

async function renderMandarinPreview() {
  const readings = byId('mandarin-readings');
  readings.hidden = true;
  const { planMandarin } = await import('../../../packages/voicebank/mandarin.mjs');
  const phrases = planMandarin(byId('mandarin-input').value, [...entries, ...mandarinSupplement]);
  await decodeClips(phrases.flatMap(({ clips }) => clips));
  const parts = phrases.map(({ clips, pauseMs }) => ({
    buffer: renderSequence(audio, clips), pauseFrames: Math.round(audio.sampleRate * pauseMs / 1000),
  }));
  const length = parts.reduce((total, part) => total + part.buffer.length + part.pauseFrames, 0);
  const output = audio.createBuffer(1, length, audio.sampleRate);
  let offset = 0;
  for (const { buffer, pauseFrames } of parts) {
    output.copyToChannel(buffer.getChannelData(0), 0, offset);
    offset += buffer.length + pauseFrames;
  }
  readings.textContent = phrases.map(({ clips }) => clips.map(({ reading }) => reading).join(' ')).join(' ／ ');
  readings.hidden = false;
  return output;
}

stopMandarin.addEventListener('click', () => {
  if (!sequenceVoice) return;
  sequenceStopped = true;
  sequenceVoice.stop();
});
