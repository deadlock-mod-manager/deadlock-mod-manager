export interface DesktopNotification {
  title: string;
  body?: string;
  failed?: boolean;
  /** Held until no download is running, so a batch ends in one summary. */
  afterDownloads?: boolean;
  /**
   * Replaces a waiting notification with the same key, and is sent on its own
   * instead of in a summary.
   */
  key?: string;
}

interface DesktopNotifierDependencies {
  isEnabled: () => boolean;
  isWindowFocused: () => boolean;
  isGameRunning: () => Promise<boolean>;
  hasRunningDownloads: () => boolean;
  summarize: (notifications: DesktopNotification[]) => DesktopNotification;
  send: (notification: DesktopNotification) => Promise<void>;
  /** Calls the listener when the user returns, until the result is called. */
  onWindowFocus: (listener: () => void) => () => void;
  /** Resolves when it is time to check again. */
  wait: (isGameRunning: boolean) => Promise<void>;
}

/**
 * Collects results that arrive while the app isn't the active window. They are
 * sent once Deadlock is closed, and dropped if the user comes back first.
 */
export class DesktopNotifier {
  private waiting: DesktopNotification[] = [];
  private isRunning = false;

  constructor(private readonly dependencies: DesktopNotifierDependencies) {}

  notify(notification: DesktopNotification) {
    if (!this.isWanted()) return;
    if (notification.key) this.withdraw(notification.key);
    this.waiting.push(notification);
    if (!this.isRunning) void this.run();
  }

  withdraw(key: string) {
    this.waiting = this.waiting.filter((waiting) => waiting.key !== key);
  }

  private isWanted() {
    return (
      this.dependencies.isEnabled() && !this.dependencies.isWindowFocused()
    );
  }

  private async run() {
    this.isRunning = true;
    const stopListening = this.dependencies.onWindowFocus(() => {
      this.waiting = [];
    });
    let isGameRunning = false;
    while (this.waiting.length > 0) {
      await this.dependencies.wait(isGameRunning);
      isGameRunning = await this.dependencies.isGameRunning();
      if (!this.isWanted()) this.waiting = [];
      if (!isGameRunning) await this.sendReady();
    }
    stopListening();
    this.isRunning = false;
  }

  private async sendReady() {
    const isHeld = this.dependencies.hasRunningDownloads()
      ? ({ afterDownloads }: DesktopNotification) => afterDownloads === true
      : () => false;
    const ready = this.waiting.filter((waiting) => !isHeld(waiting));
    this.waiting = this.waiting.filter(isHeld);

    const merged = ready.filter(({ key }) => key === undefined);
    const messages = ready.filter(({ key }) => key !== undefined);
    if (merged.length === 1) messages.push(merged[0]);
    if (merged.length > 1) messages.push(this.dependencies.summarize(merged));
    for (const message of messages) await this.dependencies.send(message);
  }
}
