/**
 * Continuous voice command controller powered by the Web Speech API.
 * Matches low-latency commands ("start", "stop") on interim results,
 * and range commands ("cut A-B") on final results to avoid partial triggers.
 */

const ONES = {
  zero: 0, oh: 0, one: 1, won: 1, two: 2, to: 2, too: 2,
  three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7,
  eight: 8, ate: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};

const TENS = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50,
  sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

function wordsToNumber(text) {
  const cleaned = text.trim().toLowerCase();
  if (/^\d+$/.test(cleaned)) {
    return parseInt(cleaned, 10);
  }
  const tokens = cleaned.split(/[\s-]+/).filter(Boolean);
  let total = 0;
  let current = 0;
  let matchedAny = false;

  for (const tok of tokens) {
    if (tok === "and") continue;
    if (tok === "hundred") {
      current = (current || 1) * 100;
      matchedAny = true;
    } else if (tok === "thousand") {
      total += (current || 1) * 1000;
      current = 0;
      matchedAny = true;
    } else if (TENS[tok] !== undefined) {
      current += TENS[tok];
      matchedAny = true;
    } else if (ONES[tok] !== undefined) {
      current += ONES[tok];
      matchedAny = true;
    } else {
      return null;
    }
  }

  return matchedAny ? total + current : null;
}

/**
 * Parse a "cut A-B" command string from speech recognition or text input.
 * Handles forms like:
 *   "cut 1-20", "cut 1 to 20", "cut one through twenty", "cut 1 dash 20", "cut 1 20",
 *   "cut 40 to end", "cut 40 to the end", "cut 40-end", "cut 40 onwards"
 */
export function parseCutCommand(rawTranscript) {
  const normalized = rawTranscript
    .toLowerCase()
    .replace(/[.,!?]/g, " ")
    .replace(/[–—−]/g, "-")
    .replace(/\s+/g, " ")
    .trim();

  // Strip optional leading words before "cut" / "delete" / "remove" / "trim"
  const match = normalized.match(/\b(?:cut|delete|remove|trim)\s+(?:from\s+)?(.+)$/);
  if (!match) return null;

  const rest = match[1].trim();

  // Strategy 0: "<start> onwards" / "<start> and onwards" / "<start> to (the) end"
  const onwardsMatch = rest.match(/^([a-z0-9\s]+?)\s+(?:and\s+)?onwards?$/);
  if (onwardsMatch) {
    const start = wordsToNumber(onwardsMatch[1]);
    if (start !== null) {
      return { start, end: "end" };
    }
  }

  // Strategy 1: explicit separator (-, to, through, thru, dash, hyphen, minus)
  const sepMatch = rest.match(
    /^([a-z0-9\s]+?)\s*(?:-|\bto\b|\bthrough\b|\bthru\b|\bdash\b|\bhyphen\b|\bminus\b)\s*([a-z0-9\s]+)$/
  );
  if (sepMatch) {
    const start = wordsToNumber(sepMatch[1]);
    const endRaw = sepMatch[2].trim();
    const isEndKeyword = /^(?:the\s+)?(?:end|last|finish)$/.test(endRaw);
    const end = isEndKeyword ? "end" : wordsToNumber(endRaw);
    if (start !== null && end !== null) {
      return { start, end };
    }
  }

  // Strategy 2: two plain digit tokens separated by whitespace ("cut 1 20")
  const twoDigits = rest.match(/^(\d+)\s+(\d+)$/);
  if (twoDigits) {
    return {
      start: parseInt(twoDigits[1], 10),
      end: parseInt(twoDigits[2], 10),
    };
  }

  return null;
}

/**
 * Parse a "speed [fraction]" command from speech recognition or text input.
 * Supports forms like:
 *   "speed 1/6", "speed 1 over 6", "speed one sixth", "speed a quarter",
 *   "speed half", "speed two thirds", "speed 0.25", "speed 1", "speed normal"
 */
const ORDINAL_DENOMS = {
  half: 2, halves: 2, second: 2, seconds: 2,
  third: 3, thirds: 3,
  quarter: 4, quarters: 4, fourth: 4, fourths: 4,
  fifth: 5, fifths: 5,
  sixth: 6, sixths: 6,
  seventh: 7, sevenths: 7,
  eighth: 8, eighths: 8,
  ninth: 9, ninths: 9,
  tenth: 10, tenths: 10,
  twelfth: 12, twelfths: 12,
  sixteenth: 16, sixteenths: 16,
};

function makeSpeedResult(num, den) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || num <= 0 || den <= 0) return null;
  const multiplier = num / den;
  if (multiplier <= 0 || multiplier > 4) return null;

  let label;
  if (den === 1) {
    label = Number.isInteger(num) ? `${num}` : num.toFixed(2).replace(/\.?0+$/, "");
  } else if (Number.isInteger(num) && Number.isInteger(den)) {
    // Reduce simple integer fractions for display
    const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
    const g = gcd(num, den);
    const rn = num / g;
    const rd = den / g;
    label = rd === 1 ? `${rn}` : `${rn}/${rd}`;
  } else {
    label = multiplier.toFixed(2).replace(/\.?0+$/, "");
  }

  return { multiplier, label };
}

export function parseSpeedCommand(rawTranscript) {
  const normalized = rawTranscript
    .toLowerCase()
    .replace(/[.,!?]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const match = normalized.match(/\bspeed\s+(.+)$/);
  if (!match) return null;

  const rest = match[1].trim();

  // Named normal speed
  if (/^(?:normal|full|real\s*time|one|1)(?:\s*x|\s*times)?$/.test(rest)) {
    return makeSpeedResult(1, 1);
  }

  // Slash fraction: "1/6", "3 / 4"
  const slashMatch = rest.match(/^(\d+(?:\.\d+)?)\s*\/\s*(\d+(?:\.\d+)?)$/);
  if (slashMatch) {
    return makeSpeedResult(parseFloat(slashMatch[1]), parseFloat(slashMatch[2]));
  }

  // Explicit "X over Y" / "X out of Y" / "X divided by Y"
  const overMatch = rest.match(/^([a-z0-9\s]+?)\s+(?:over|out of|divided by|by)\s+([a-z0-9\s]+)$/);
  if (overMatch) {
    const num = wordsToNumber(overMatch[1]);
    const den = wordsToNumber(overMatch[2]);
    if (num !== null && den !== null) {
      return makeSpeedResult(num, den);
    }
  }

  // Decimal or integer: "0.25", "0.5", "2"
  const decMatch = rest.match(/^(\d+(?:\.\d+)?)(?:\s*x|\s*times)?$/);
  if (decMatch) {
    return makeSpeedResult(parseFloat(decMatch[1]), 1);
  }

  // Single ordinal: "half", "quarter", "sixth", "a sixth", "a quarter"
  const singleOrd = rest.match(/^(?:a\s+|an\s+)?([a-z]+)$/);
  if (singleOrd && ORDINAL_DENOMS[singleOrd[1]] !== undefined) {
    return makeSpeedResult(1, ORDINAL_DENOMS[singleOrd[1]]);
  }

  // Numerator + ordinal denominator: "one sixth", "two thirds", "three fourths", "1 sixth"
  const tokens = rest.split(" ").filter(Boolean);
  if (tokens.length >= 2) {
    const last = tokens[tokens.length - 1];
    if (ORDINAL_DENOMS[last] !== undefined) {
      const numText = tokens.slice(0, -1).join(" ").replace(/^(?:a|an)$/, "one");
      const num = wordsToNumber(numText);
      if (num !== null) {
        return makeSpeedResult(num, ORDINAL_DENOMS[last]);
      }
    }
  }

  return null;
}

export function parseSpeedInput(rawInput) {
  const cleaned = rawInput.trim();
  if (!cleaned) return null;
  return parseSpeedCommand(`speed ${cleaned}`);
}

/**
 * Parse a standalone range string like "1-20", "1 to 20", or "1 20" (for the manual Cut input box).
 */
export function parseRangeInput(rawInput) {
  const cleaned = rawInput.trim();
  if (!cleaned) return null;
  return parseCutCommand(`cut ${cleaned}`);
}

export class VoiceController {
  constructor({ onCommand, onTranscript, onStatusChange }) {
    this.onCommand = onCommand;
    this.onTranscript = onTranscript;
    this.onStatusChange = onStatusChange;
    this.SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition || null;
    this.supported = Boolean(this.SpeechRecognition);
    this.recognition = null;
    this.shouldListen = false;
    this.restartTimer = null;
    this.lastCommandAt = 0;
    this.lastCommandKey = "";
    this.cooldownMs = 750;
  }

  isSupported() {
    return this.supported;
  }

  start() {
    if (!this.supported) {
      this.onStatusChange?.("unsupported");
      return;
    }
    this.shouldListen = true;
    this.launchRecognition();
  }

  stop() {
    this.shouldListen = false;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
      this.recognition = null;
    }
    this.onStatusChange?.("stopped");
  }

  launchRecognition() {
    if (!this.shouldListen || !this.supported) return;

    if (this.recognition) {
      try {
        this.recognition.abort();
      } catch {
        // ignore
      }
    }

    const rec = new this.SpeechRecognition();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.maxAlternatives = 3;

    rec.onstart = () => {
      this.onStatusChange?.("listening");
    };

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = (result[0]?.transcript || "").trim();
        if (!transcript) continue;

        this.onTranscript?.(transcript, result.isFinal);

        if (result.isFinal) {
          this.handleTranscript(transcript, true);
        } else {
          this.handleTranscript(transcript, false);
        }
      }
    };

    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        this.shouldListen = false;
        this.onStatusChange?.("error");
      }
      // Transient errors ("no-speech", "aborted", "network") auto-restart in onend.
    };

    rec.onend = () => {
      if (this.shouldListen) {
        this.onStatusChange?.("restarting");
        this.restartTimer = setTimeout(() => this.launchRecognition(), 250);
      } else {
        this.onStatusChange?.("stopped");
      }
    };

    this.recognition = rec;
    try {
      rec.start();
    } catch {
      this.restartTimer = setTimeout(() => this.launchRecognition(), 500);
    }
  }

  emitCommand(key, payload) {
    const now = performance.now();
    if (key === this.lastCommandKey && now - this.lastCommandAt < this.cooldownMs) {
      return;
    }
    this.lastCommandKey = key;
    this.lastCommandAt = now;
    this.onCommand?.(payload);
  }

  handleTranscript(raw, isFinal) {
    const text = raw.toLowerCase().replace(/[.,!?]/g, " ").replace(/\s+/g, " ").trim();

    // Low-latency triggers work on both interim and final results.
    if (/\bstart\b|\brecord\b|\bbegin\b/.test(text)) {
      this.emitCommand("start", { type: "start" });
      return;
    }

    if (/\bstop\b/.test(text)) {
      this.emitCommand("stop", { type: "stop" });
      return;
    }

    // Editing commands wait for final transcript so partial phrases don't fire early.
    if (!isFinal) return;

    const cut = parseCutCommand(text);
    if (cut) {
      this.emitCommand(`cut:${cut.start}-${cut.end}`, {
        type: "cut",
        start: cut.start,
        end: cut.end,
      });
      return;
    }

    const speed = parseSpeedCommand(text);
    if (speed) {
      this.emitCommand(`speed:${speed.label}`, {
        type: "speed",
        multiplier: speed.multiplier,
        label: speed.label,
      });
      return;
    }

    if (/\bundo\b/.test(text)) {
      this.emitCommand("undo", { type: "undo" });
      return;
    }

    if (/\bsave\b|\bexport\b/.test(text)) {
      this.emitCommand("save", { type: "save" });
      return;
    }

    if (/\brestart\b|\breset\b|\bnew clip\b/.test(text)) {
      this.emitCommand("restart", { type: "restart" });
    }
  }
}
