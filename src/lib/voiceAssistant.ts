import type { EngineAnalysisResult } from '../shared/chessTypes';

class VoiceAssistant {
  private lastSpokenKey = '';

  isSupported(): boolean {
    return typeof window !== 'undefined' && 'speechSynthesis' in window;
  }

  stop() {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore Web Speech errors
    }
  }

  speakText(text: string, lang: 'en' | 'id', volume = 0.8, rate = 1.0) {
    if (!this.isSupported() || !text.trim()) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = lang === 'id' ? 'id-ID' : 'en-US';
      utter.volume = Math.max(0, Math.min(1, volume));
      utter.rate = Math.max(0.7, Math.min(1.5, rate));
      window.speechSynthesis.speak(utter);
    } catch {
      // Non-fatal
    }
  }

  announceAnalysis(result: EngineAnalysisResult, lang: 'en' | 'id', volume = 0.8, rate = 1.0) {
    const top = result.candidates[0];
    if (!top) return;
    const key = `${result.fen}|${top.uci}|${result.mateSequence.mateIn ?? ''}`;
    if (key === this.lastSpokenKey) return;
    this.lastSpokenKey = key;

    let msg = '';
    if (result.mateSequence.found && result.mateSequence.mateIn) {
      msg =
        lang === 'id'
          ? `Skakmat paksa dalam ${result.mateSequence.mateIn} langkah. Langkah terbaik: ${top.san}.`
          : `Forced checkmate in ${result.mateSequence.mateIn}. Best move: ${top.san}.`;
    } else {
      const score = (top.cp / 100).toFixed(1);
      msg =
        lang === 'id'
          ? `Langkah terbaik ${top.san}. Evaluasi ${score}, peluang menang ${Math.round(top.winProbability)} persen.`
          : `Best move ${top.san}. Evaluation ${score}, win chance ${Math.round(top.winProbability)} percent.`;
    }
    this.speakText(msg, lang, volume, rate);
  }
}

export const voiceAssistant = new VoiceAssistant();
