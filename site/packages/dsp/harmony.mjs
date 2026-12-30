export const voicings = Object.freeze({
  unison: Object.freeze([0]),
  major: Object.freeze([0, 4, 7]),
  minor: Object.freeze([0, 3, 7]),
  octave: Object.freeze([0, 12]),
});

export function harmonyFrequencies(midi, voicing) {
  if (!Number.isInteger(midi) || midi < 0 || midi > 127) {
    throw new RangeError('MIDI note must be an integer from 0 to 127.');
  }
  if (!Object.hasOwn(voicings, voicing)) throw new RangeError('Unknown voicing.');
  return voicings[voicing].map((interval) => 440 * 2 ** ((midi + interval - 69) / 12));
}
