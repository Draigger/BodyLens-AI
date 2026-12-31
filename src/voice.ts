export const sentences = (text: string) => text.match(/[^.!?]+[.!?]+(?=\s|$)/g)?.map((s) => s.trim()) ?? [text];

/** Reads sentences aloud one at a time, reporting which one, so captions can follow. */
export class Voice {
  on = true;
  private run = 0;
  /** Kept here because Chrome can drop a sentence nothing refers to. */
  private current?: SpeechSynthesisUtterance;
  constructor(private at: (index: number) => void) {
    // Browsers load the voice list late; asking early gets it ready.
    if (this.available) speechSynthesis.getVoices();
  }
  get available() { return typeof speechSynthesis !== 'undefined'; }

  say(lines: string[]) {
    this.stop();
    if (!this.on || !this.available) return;
    const mine = this.run, english = speechSynthesis.getVoices().filter((v) => v.lang.startsWith('en'));
    // A voice on this device works offline and sends nothing out.
    const voice = english.find((v) => v.localService && v.default) ?? english.find((v) => v.localService) ?? english[0];
    const next = (i: number) => {
      if (mine !== this.run) return;
      this.at(i < lines.length ? i : -1);
      if (i >= lines.length) return;
      const u = (this.current = new SpeechSynthesisUtterance(lines[i]));
      u.lang = 'en-US';
      if (voice) u.voice = voice;
      u.rate = 0.95;
      u.onend = () => next(i + 1);
      u.onerror = () => { if (mine === this.run) this.stop(); };
      speechSynthesis.speak(u);
    };
    next(0);
  }

  stop() {
    this.run++;
    if (this.current) { this.current = undefined; speechSynthesis.cancel(); }
    this.at(-1);
  }
}
