import type { PluginNoteEvent } from "@denote/plugin-sdk";

const MAX_TRACKED_NOTES = 256;

export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}

/**
 * Plugins receive no focus event, so the current note is the open note that
 * was opened or edited last.
 */
export class CurrentNote {
  private readonly open: string[] = [];

  handle(event: PluginNoteEvent): void {
    const index = this.open.indexOf(event.path);
    if (index !== -1) {
      this.open.splice(index, 1);
    }
    if (event.kind === "closed") {
      return;
    }
    this.open.push(event.path);
    if (this.open.length > MAX_TRACKED_NOTES) {
      this.open.shift();
    }
  }

  latest(accept: (path: string) => boolean): string | null {
    for (let index = this.open.length - 1; index >= 0; index -= 1) {
      const path = this.open[index];
      if (accept(path)) {
        return path;
      }
    }
    return null;
  }
}
