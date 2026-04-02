import { globalShortcut, app } from 'electron';
import log from 'electron-log';

export class ShortcutManager {
  private callback: (() => void) | null = null;
  private registered = false;
  private shortcutKey = 'CommandOrControl+Shift+S';

  constructor() {
    this.register();
  }

  private register(): void {
    log.info('Attempting to register global shortcut:', this.shortcutKey);
    
    const success = globalShortcut.register(this.shortcutKey, () => {
      log.info('Global shortcut triggered: ' + this.shortcutKey);
      if (this.callback) {
        this.callback();
      }
    });

    if (success) {
      this.registered = true;
      log.info('Global shortcut registered successfully:', this.shortcutKey);
    } else {
      log.error('Failed to register global shortcut:', this.shortcutKey);
    }
  }

  onToggle(callback: () => void): void {
    this.callback = callback;
  }

  unregister(): void {
    if (this.registered) {
      globalShortcut.unregister(this.shortcutKey);
      this.registered = false;
      log.info('Global shortcut unregistered');
    }
  }

  isRegistered(): boolean {
    return this.registered;
  }
}
