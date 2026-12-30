/**
 * A voice source creates a fresh AudioScheduledSourceNode for each layer.
 * Sample-backed adapters can decode authorized local assets before preview.
 */
export function oscillatorVoice(context, frequency, waveform) {
  const voice = context.createOscillator();
  voice.type = waveform;
  voice.frequency.value = frequency;
  return voice;
}
