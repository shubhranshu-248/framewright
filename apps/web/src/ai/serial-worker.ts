/**
 * One long-lived worker that runs jobs one at a time. Keeps a loaded model
 * between jobs (background removal on five clips loads it once, not five
 * times), never runs two GPU sessions at once, and lets the worker go
 * after a quiet minute so its memory is freed.
 */
export interface SerialJob<M> {
  /** Called with each message of this job; return true when it is the last. */
  onMessage: (msg: M) => boolean;
  /** The worker failed (crashed, or could not start). */
  onError: (message: string) => void;
  /** Sent to start the job. */
  request: unknown;
}

interface Queued<M> extends SerialJob<M> {
  key: string;
  done: (ok: boolean) => void;
}

export class SerialWorker<M> {
  private worker: Worker | null = null;
  private running: Queued<M> | null = null;
  private readonly queue: Queued<M>[] = [];
  private idle: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly make: () => Worker,
    private readonly idleMs = 60_000,
  ) {}

  /** Jobs queued or running under `key`. */
  has(key: string): boolean {
    return this.running?.key === key || this.queue.some((q) => q.key === key);
  }

  /** Run a job after those already queued. Resolves true when its last message said so. */
  run(key: string, job: SerialJob<M>): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      this.queue.push({ ...job, key, done: resolve });
      this.next();
    });
  }

  /** Drop a queued job, or stop the running one (the worker restarts for the next). */
  cancel(key: string): void {
    const i = this.queue.findIndex((q) => q.key === key);
    if (i >= 0) this.queue.splice(i, 1)[0]!.done(false);
    if (this.running?.key === key) {
      const r = this.running;
      this.running = null;
      this.stop();
      r.done(false);
      this.next();
    }
  }

  private next(): void {
    if (this.running || this.queue.length === 0) return;
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    const job = this.queue.shift()!;
    this.running = job;
    const w = (this.worker ??= this.make());
    const finish = (ok: boolean) => {
      if (this.running !== job) return;
      this.running = null;
      job.done(ok);
      this.next();
      if (!this.running) this.idle = setTimeout(() => this.stop(), this.idleMs);
    };
    w.onmessage = (e: MessageEvent<M>) => {
      if (this.running !== job) return;
      if (job.onMessage(e.data)) finish(true);
    };
    w.onerror = (e: ErrorEvent) => {
      if (this.running !== job) return;
      job.onError(e.message || "the worker stopped");
      // A crashed worker may hold a broken GPU device: start clean next time.
      this.stop();
      finish(false);
    };
    w.postMessage(job.request);
  }

  private stop(): void {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    this.worker?.terminate();
    this.worker = null;
  }
}
