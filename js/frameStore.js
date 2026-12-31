/**
 * Stores captured frames with their original 1-based frame IDs.
 * Supports non-destructive cuts (preserving visible IDs) and undo history.
 */
export class FrameStore {
  constructor() {
    this.frames = [];
    this.deletedIds = new Set();
    this.undoStack = [];
    this.width = 0;
    this.height = 0;
  }

  clear() {
    this.frames = [];
    this.deletedIds.clear();
    this.undoStack = [];
    this.width = 0;
    this.height = 0;
  }

  setDimensions(width, height) {
    this.width = width;
    this.height = height;
  }

  addFrame(timestampMs, blob) {
    const id = this.frames.length + 1;
    this.frames.push({ id, timestampMs, blob, isImpact: false });
    return id;
  }

  /**
   * Map detected impact timestamps to the single closest frame ID for each impact.
   * Returns the number of unique frames marked as impacts.
   */
  markImpacts(impacts) {
    for (const f of this.frames) {
      f.isImpact = false;
    }
    if (!Array.isArray(impacts) || impacts.length === 0 || this.frames.length === 0) {
      return 0;
    }

    let markedCount = 0;
    for (const impact of impacts) {
      let bestFrame = this.frames[0];
      let bestDiff = Math.abs(this.frames[0].timestampMs - impact.timestampMs);
      for (let i = 1; i < this.frames.length; i++) {
        const diff = Math.abs(this.frames[i].timestampMs - impact.timestampMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestFrame = this.frames[i];
        }
      }
      if (bestFrame && !bestFrame.isImpact) {
        bestFrame.isImpact = true;
        markedCount++;
      }
    }
    return markedCount;
  }

  getTotalCount() {
    return this.frames.length;
  }

  getActiveFrames() {
    return this.frames.filter((f) => !this.deletedIds.has(f.id));
  }

  getActiveRanges() {
    const active = this.getActiveFrames();
    if (active.length === 0) return [];
    const ranges = [];
    let start = active[0].id;
    let prev = active[0].id;

    for (let i = 1; i < active.length; i++) {
      const id = active[i].id;
      if (id === prev + 1) {
        prev = id;
      } else {
        ranges.push([start, prev]);
        start = id;
        prev = id;
      }
    }
    ranges.push([start, prev]);
    return ranges;
  }

  formatActiveRanges() {
    const ranges = this.getActiveRanges();
    if (ranges.length === 0) return "None";
    return ranges.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(", ");
  }

  getMedianIntervalMs() {
    if (this.frames.length < 2) return 33.33;
    const diffs = [];
    for (let i = 1; i < this.frames.length; i++) {
      const d = this.frames[i].timestampMs - this.frames[i - 1].timestampMs;
      if (d > 0 && d < 500) diffs.push(d);
    }
    if (diffs.length === 0) return 33.33;
    diffs.sort((a, b) => a - b);
    const mid = Math.floor(diffs.length / 2);
    return diffs.length % 2 === 0 ? (diffs[mid - 1] + diffs[mid]) / 2 : diffs[mid];
  }

  /**
   * Cut frames with IDs in [startId, endId] inclusive.
   * Returns { ok, removedCount, reason }.
   */
  cutRange(startId, endId) {
    if (!Number.isInteger(startId) || !Number.isInteger(endId)) {
      return { ok: false, removedCount: 0, reason: "Frame numbers must be whole integers." };
    }
    if (startId < 1 || endId < 1) {
      return { ok: false, removedCount: 0, reason: "Frame numbers start at 1." };
    }
    if (startId > endId) {
      return { ok: false, removedCount: 0, reason: `Invalid range: ${startId} is greater than ${endId}.` };
    }

    const toDelete = [];
    for (const frame of this.frames) {
      if (frame.id >= startId && frame.id <= endId && !this.deletedIds.has(frame.id)) {
        toDelete.push(frame.id);
      }
    }

    if (toDelete.length === 0) {
      return { ok: false, removedCount: 0, reason: `No active frames found in ${startId}–${endId}.` };
    }

    const activeCount = this.frames.length - this.deletedIds.size;
    if (toDelete.length >= activeCount) {
      return { ok: false, removedCount: 0, reason: "Cannot cut all remaining frames." };
    }

    for (const id of toDelete) {
      this.deletedIds.add(id);
    }
    this.undoStack.push(toDelete);

    return { ok: true, removedCount: toDelete.length, reason: null };
  }

  canUndo() {
    return this.undoStack.length > 0;
  }

  undo() {
    if (this.undoStack.length === 0) {
      return { ok: false, restoredCount: 0 };
    }
    const lastDeleted = this.undoStack.pop();
    for (const id of lastDeleted) {
      this.deletedIds.delete(id);
    }
    return { ok: true, restoredCount: lastDeleted.length };
  }
}
