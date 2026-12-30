import { estimatePeriod } from '../voicebank/sample.mjs';

export function planSequence(clips, sampleRate) {
  if (!clips.length) throw new RangeError('請至少輸入一個發音。');
  const frames = (ms) => Math.round(ms * sampleRate / 1000);
  let elapsed = 0;
  const segments = clips.map(({ entry, durationMs, buffer, toneContour }) => {
    if (!Number.isFinite(durationMs) || frames(durationMs) < 1) {
      throw new RangeError(`發音「${entry.alias}」的時長必須大於 0。`);
    }
    const preutterance = Math.max(0, frames(entry.preutterance));
    const anchor = frames(elapsed);
    elapsed += durationMs;
    const from = frames(entry.offset);
    const to = Math.min(buffer.length, entry.cutoff < 0 ? from - frames(entry.cutoff) : buffer.length - frames(entry.cutoff));
    if (from >= to) throw new RangeError(`發音「${entry.alias}」的錄音裁切範圍無效。`);
    const fixed = Math.min(to - from, Math.max(preutterance, frames(entry.consonant)));
    return {
      alias: entry.alias, buffer, from, to, fixed, anchor, toneContour,
      start: anchor - preutterance,
      fadeIn: Math.max(0, frames(entry.overlap)),
    };
  });
  const leadIn = Math.max(0, -segments[0].start);
  const end = frames(elapsed) + leadIn;
  for (const segment of segments) {
    segment.start += leadIn;
    segment.anchor += leadIn;
  }

  for (const [i, segment] of segments.entries()) {
    const next = segments[i + 1];
    const boundary = next?.start ?? end;
    if (boundary <= segment.start || (next && boundary >= end)) {
      throw new RangeError(`發音「${segment.alias}」的時長太短，請加長後再試。`);
    }
    // Limit each crossfade to the span before a third clip could start.
    const overlap = next ? Math.min(next.fadeIn, Math.max(0, (segments[i + 2]?.start ?? end) - boundary)) : 0;
    if (next) next.fadeIn = overlap;
    segment.fadeIn = i === 0 ? 0 : segment.fadeIn;
    segment.fadeOut = overlap;
    segment.end = boundary + overlap;
    if (segment.end - segment.start < segment.fixed) {
      throw new RangeError(`發音「${segment.alias}」的時長不足以保留固定區，請加長後再試。`);
    }
  }
  return { segments, length: end };
}

// Overlap pitch-synchronous grains to vary the pulse spacing without changing
// the output length. The fixed region is still read at the original speed.
function renderToneTail(channels, start, end, length, rate, contour) {
  const period = estimatePeriod(channels[0], rate, start, end);
  if (!period || end - start < period * 4 || length < period * 2) return null;

  const tail = new Float32Array(length);
  const weights = new Float32Array(length);
  const originalLength = end - start;
  let pulse = 0;
  while (pulse < length + period) {
    const position = Math.min(1, pulse / length);
    const envelope = position * (contour.length - 1);
    const point = Math.min(contour.length - 2, Math.floor(envelope));
    const semitones = contour[point] + (contour[point + 1] - contour[point]) * (envelope - point);
    const center = Math.max(period, Math.min(originalLength - period,
      Math.round(position * (originalLength - 1) / period) * period));
    const outputCenter = Math.round(pulse);
    for (let i = -period; i < period; i++) {
      const frame = outputCenter + i;
      if (frame < 0 || frame >= length) continue;
      let value = 0;
      for (const channel of channels) value += channel[start + center + i];
      const weight = 0.5 + 0.5 * Math.cos(Math.PI * i / period);
      tail[frame] += value * weight / channels.length;
      weights[frame] += weight;
    }
    pulse += period / 2 ** (semitones / 12);
  }
  for (let frame = 0; frame < length; frame++) {
    if (weights[frame] > 0) tail[frame] /= weights[frame];
  }
  return tail;
}

export function renderSequence(context, clips) {
  const { segments, length } = planSequence(clips, context.sampleRate);
  const output = context.createBuffer(1, length, context.sampleRate);
  const samples = output.getChannelData(0);
  const edge = Math.round(context.sampleRate * 0.003);

  for (const segment of segments) {
    const { buffer, start, end, from, to, fixed, fadeIn, fadeOut } = segment;
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
    const sourceTail = to - from - fixed;
    const outputTail = end - start - fixed;
    const tone = segment.toneContour
      ? renderToneTail(channels, from + fixed, to, outputTail, context.sampleRate, segment.toneContour)
      : null;
    const fadeInFrames = fadeIn || Math.min(edge, end - start);
    const fadeOutFrames = fadeOut || Math.min(edge, end - start);
    for (let frame = start; frame < end; frame++) {
      const position = frame - start;
      if (position >= fixed && sourceTail === 0) break;
      const source = from + (position < fixed ? position : fixed + (position - fixed) * sourceTail / outputTail);
      const left = Math.floor(source);
      const right = Math.min(left + 1, to - 1);
      let value = 0;
      for (const channel of channels) value += channel[left] + (channel[right] - channel[left]) * (source - left);
      value /= channels.length;
      if (tone && position >= fixed) {
        const tailPosition = position - fixed;
        const blend = Math.min(1, tailPosition / (edge || 1));
        value += (tone[tailPosition] - value) * blend;
      }
      const gain = Math.min(1, position / (fadeInFrames || 1), (end - frame) / (fadeOutFrames || 1));
      samples[frame] += value * gain;
    }
  }
  return output;
}
