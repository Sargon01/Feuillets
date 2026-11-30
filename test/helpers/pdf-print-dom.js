export function pdfTestWindow() {
  let nextId = 0;
  const timers = new Map();
  return Object.assign(new EventTarget(), {
    timers,
    requestAnimationFrame(callback) { return this.setTimeout(callback, 0); },
    cancelAnimationFrame(id) { this.clearTimeout(id); },
    setTimeout(callback, delay) {
      const id = ++nextId;
      timers.set(id, { callback, delay });
      if (delay === 0) queueMicrotask(() => this.fire(id));
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    fire(id) {
      const pending = timers.get(id);
      if (!pending) return;
      timers.delete(id);
      pending.callback();
    },
    elapse(delay) {
      for (const [id, timer] of timers) if (timer.delay === delay) this.fire(id);
    },
  });
}

export function attachPdfTestFrame(frame, doc) {
  const events = new EventTarget();
  frame.addEventListener = events.addEventListener.bind(events);
  frame.removeEventListener = events.removeEventListener.bind(events);
  frame.dispatchEvent = events.dispatchEvent.bind(events);
  doc.close = () => { frame.dispatchEvent(new Event("load")); };
  doc.readyState = "complete";
  doc.images = [];
  doc.fonts = { ready: Promise.resolve() };
  frame.contentDocument = doc;
  frame.contentWindow = Object.assign(new EventTarget(), {
    document: doc,
    focused: 0,
    printed: 0,
    focus() { this.focused++; },
    print() {
      this.printed++;
      this.dispatchEvent(new Event("beforeprint"));
      this.dispatchEvent(new Event("afterprint"));
    },
  });
}
