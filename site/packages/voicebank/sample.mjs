// Estimate the period in the steady part of the phoneme. Normalized
// correlation avoids preferring high-amplitude lags or octave multiples.
export function estimatePeriod(samples, sampleRate, start, end) {
  const minLag = Math.floor(sampleRate / 700);
  const maxLag = Math.ceil(sampleRate / 85);
  const first = Math.max(start, end - Math.round(sampleRate * 0.09));
  const last = end - maxLag;
  if (last - first < sampleRate * 0.015) return null;

  const scores = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let dot = 0;
    let leftPower = 0;
    let rightPower = 0;
    for (let frame = first; frame < last; frame += 2) {
      const left = samples[frame];
      const right = samples[frame + lag];
      dot += left * right;
      leftPower += left * left;
      rightPower += right * right;
    }
    scores.push(dot / (Math.sqrt(leftPower * rightPower) || 1));
  }

  const threshold = Math.max(0.65, Math.max(...scores) * 0.92);
  const index = scores.findIndex((score, i) => i > 0 && score >= threshold
    && score >= scores[i - 1] && score >= scores[i + 1]);
  return index === -1 ? null : index + minLag;
}

export async function prepareSampleVoice(context, entry) {
  const buffer = await context.decodeAudioData(await entry.read());
  const { sampleRate, length } = buffer;
  const frames = (ms) => Math.round(ms * sampleRate / 1000);
  const start = frames(entry.offset);
  const end = Math.min(length, entry.cutoff < 0 ? start - frames(entry.cutoff) : length - frames(entry.cutoff));
  if (start >= end) throw new Error('Invalid oto.ini sample bounds.');

  const steadyStart = Math.min(start + frames(entry.consonant), end - frames(75));
  const period = estimatePeriod(buffer.getChannelData(0), sampleRate, Math.max(start, steadyStart), end);
  if (!period) throw new Error('Could not determine the pitch of this phoneme.');

  const loopEnd = end - Math.floor(period / 2);
  const loopStart = Math.max(start, loopEnd - period * 4);
  const cropped = crop();
  return (audio, frequency) => {
    const voice = audio.createBufferSource();
    // The preview engine starts each layer with no offset, so use a cropped buffer.
    voice.buffer = cropped;
    voice.playbackRate.value = frequency * period / sampleRate;
    voice.loop = true;
    voice.loopStart = (loopStart - start) / sampleRate;
    voice.loopEnd = (loopEnd - start) / sampleRate;
    return voice;
  };

  function crop() {
    const result = context.createBuffer(buffer.numberOfChannels, end - start, sampleRate);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      result.copyToChannel(buffer.getChannelData(channel).subarray(start, end), channel);
    }
    return result;
  }
}
