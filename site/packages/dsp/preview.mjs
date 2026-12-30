import { oscillatorVoice } from '../voicebank/source.mjs';
import { harmonyFrequencies } from './harmony.mjs';

export function preview(context, { midi, voicing, waveform, level }, createVoice = oscillatorVoice) {
  const frequencies = harmonyFrequencies(midi, voicing);
  const start = context.currentTime;
  const end = start + 0.8;

  for (const frequency of frequencies) {
    const voice = createVoice(context, frequency, waveform);
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(0, start);
    envelope.gain.linearRampToValueAtTime(level / frequencies.length, start + 0.045);
    envelope.gain.setValueAtTime(level / frequencies.length, end - 0.15);
    envelope.gain.linearRampToValueAtTime(0, end);
    voice.connect(envelope).connect(context.destination);
    voice.onended = () => { voice.disconnect(); envelope.disconnect(); };
    voice.start(start);
    voice.stop(end);
  }
}
