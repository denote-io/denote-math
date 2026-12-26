import type { PluginNetworkRequest, PluginNetworkResponse } from "@denote/plugin-sdk";

export type SendRequest = (request: PluginNetworkRequest) => Promise<PluginNetworkResponse>;

export interface SentNote {
  project: string;
  outcome: "created" | "updated" | "unchanged";
}

/** The file of a project that holds the note. LaTeX Editor compiles it by default. */
export const MAIN_FILE = "main.tex";

const SERVICE = "latex-editor-api";
const MAX_PROJECT_NAME = 128;
/** Denote refuses a larger plugin request. */
const MAX_REQUEST_BYTES = 1024 * 1024;
const MARKER = /^% denote-math note=(\S+) body=([0-9a-f]{16})\n/;
const EXAMPLE = "https://<device>.<tailnet>.ts.net";

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Checks the address from the settings and returns it without a trailing slash.
 * Denote lets this plugin reach HTTPS hosts under ts.net only, so anything else
 * is explained here instead of failing in the request.
 */
export function latexEditorAddress(value: unknown): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (text === "") {
    throw new Error(
      `Enter the LaTeX Editor address in the settings of the Math plugin first, such as ${EXAMPLE}.`,
    );
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new Error(
      `The LaTeX Editor address in the Math settings is not a web address. Use one such as ${EXAMPLE}.`,
    );
  }
  if (url.protocol !== "https:") {
    throw new Error(
      `Denote plugins can only connect over HTTPS, so ${url.protocol}//${url.host} cannot be reached. Put LaTeX Editor behind Tailscale Serve and use its address, such as ${EXAMPLE}.`,
    );
  }
  if (!url.hostname.endsWith(".ts.net")) {
    throw new Error(
      `Math may only connect to hosts that end in .ts.net, the HTTPS names of a tailnet, and ${url.hostname} is not one. Put LaTeX Editor behind Tailscale Serve and use its address, such as ${EXAMPLE}.`,
    );
  }
  if (url.username !== "" || url.password !== "") {
    throw new Error("Remove the user name and password from the LaTeX Editor address in the Math settings.");
  }
  if (url.search !== "" || url.hash !== "") {
    throw new Error("Remove the query and the fragment from the LaTeX Editor address in the Math settings.");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/** Projects are named after the note file, within the length that LaTeX Editor accepts. */
export function projectName(notePath: string): string {
  const file = notePath.slice(notePath.lastIndexOf("/") + 1);
  const name = file.replace(/\.(?:md|markdown)$/i, "").trim();
  return [...(name === "" ? "Untitled note" : name)].slice(0, MAX_PROJECT_NAME).join("").trim();
}

/** Tells whether a document changed. Not for security: 64 bits of a simple hash. */
function fingerprint(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n").trimEnd();
  let high = 0xdeadbeef;
  let low = 0x41c6ce57;
  for (let index = 0; index < normalized.length; index += 1) {
    const code = normalized.charCodeAt(index);
    high = Math.imul(high ^ code, 2654435761);
    low = Math.imul(low ^ code, 1597334677);
  }
  high = Math.imul(high ^ (high >>> 16), 2246822507) ^ Math.imul(low ^ (low >>> 13), 3266489909);
  low = Math.imul(low ^ (low >>> 16), 2246822507) ^ Math.imul(high ^ (high >>> 13), 3266489909);
  return [high, low].map((part) => (part >>> 0).toString(16).padStart(8, "0")).join("");
}

/**
 * The document as it is stored in LaTeX Editor. The first line names the note
 * and fingerprints the rest, so a later send can tell its own file from one
 * that someone else wrote or edited. LaTeX Editor keeps no history, and an
 * update replaces the file.
 */
export function withMarker(notePath: string, latex: string): string {
  const body = `% Sent from Denote. Change the note and send it again: Denote does not replace this file once it is edited here.\n${latex}`;
  const note = encodeURIComponent(notePath.replace(/\p{Cs}/gu, "\ufffd"));
  return `% denote-math note=${note} body=${fingerprint(body)}\n${body}`;
}

function readMarker(content: string): { note: string; intact: boolean } | null {
  const match = MARKER.exec(content.replace(/\r\n?/g, "\n"));
  if (!match) {
    return null;
  }
  let note: string;
  try {
    note = decodeURIComponent(match[1]);
  } catch {
    return null;
  }
  const body = content.replace(/\r\n?/g, "\n").slice(match[0].length);
  return { note, intact: fingerprint(body) === match[2] };
}

interface Answer {
  status: number;
  data: unknown;
}

class LatexEditorClient {
  constructor(
    private readonly send: SendRequest,
    private readonly base: string,
  ) {}

  async call(method: "GET" | "POST" | "PUT", path: string, payload?: unknown): Promise<Answer> {
    const request: PluginNetworkRequest = {
      url: `${this.base}${path}`,
      method,
      headers: { Accept: "application/json" },
    };
    if (payload !== undefined) {
      request.body = JSON.stringify(payload);
      request.headers = { ...request.headers, "Content-Type": "application/json" };
      if (new TextEncoder().encode(request.body).length > MAX_REQUEST_BYTES) {
        throw new Error(
          "The project with this note is more than the 1 MiB that a Denote plugin may send at once. Remove large files from the project in LaTeX Editor, or copy the note as a LaTeX document instead.",
        );
      }
    }
    let response: PluginNetworkResponse;
    try {
      response = await this.send(request);
    } catch (error) {
      throw new Error(
        `LaTeX Editor at ${this.base} could not be reached. Check that it is running and that this computer is on the tailnet. ${describe(error)}`,
      );
    }
    if (response.status >= 300 && response.status < 400) {
      throw new Error(
        `${this.base} answered with a redirect (HTTP ${response.status}), which Denote plugins do not follow. Use the address that LaTeX Editor itself is served at.`,
      );
    }
    let data: unknown = null;
    try {
      data = JSON.parse(response.body);
    } catch {
      // Left as null: the caller reports an answer that is not from LaTeX Editor.
    }
    return { status: response.status, data };
  }

  /** Makes sure that LaTeX Editor answers, before any note text is sent to the address. */
  async identify(): Promise<void> {
    const { status, data } = await this.call("GET", "/health");
    if (status === 502 || status === 503 || status === 504) {
      throw new Error(`LaTeX Editor is not running behind ${this.base} (HTTP ${status}). Start it, then send again.`);
    }
    if (status === 429) {
      throw this.failure("answer", { status, data });
    }
    if (status !== 200 || !isRecord(data) || data.service !== SERVICE) {
      throw new Error(
        `${this.base} does not answer as LaTeX Editor, so nothing was sent. Check the address in the Math settings.`,
      );
    }
  }

  failure(action: string, { status, data }: Answer): Error {
    if (status === 429) {
      return new Error("LaTeX Editor is limiting requests. Wait a minute, then send again.");
    }
    const reason = isRecord(data) && typeof data.error === "string" ? `: ${data.error}` : "";
    return new Error(`LaTeX Editor could not ${action} (HTTP ${status}${reason}).`);
  }
}

/**
 * Stores the note as `main.tex` of the LaTeX Editor project named after it.
 * Creates the project, or updates the file when it is still the one that
 * Denote sent. Other files of the project are kept.
 */
export async function sendToLatexEditor(
  send: SendRequest,
  base: string,
  note: { path: string; latex: string },
): Promise<SentNote> {
  const client = new LatexEditorClient(send, base);
  const project = projectName(note.path);
  const content = withMarker(note.path, note.latex);
  await client.identify();

  const list = await client.call("GET", "/api/v1/projects");
  if (list.status !== 200 || !isRecord(list.data) || !Array.isArray(list.data.projects)) {
    throw client.failure("list its projects", list);
  }
  const existing = list.data.projects.find(
    (entry): entry is Record<string, unknown> & { id: string } =>
      isRecord(entry) && entry.name === project && typeof entry.id === "string",
  );

  if (!existing) {
    const created = await client.call("POST", "/api/v1/projects", {
      name: project,
      main_file: MAIN_FILE,
      files: { [MAIN_FILE]: content },
    });
    if (created.status !== 200 && created.status !== 201) {
      throw client.failure(`create the project "${project}"`, created);
    }
    return { project, outcome: "created" };
  }

  const path = `/api/v1/projects/${encodeURIComponent(existing.id)}`;
  const stored = await client.call("GET", path);
  if (stored.status !== 200 || !isRecord(stored.data) || !isRecord(stored.data.files)) {
    throw client.failure(`open the project "${project}"`, stored);
  }
  const { files } = stored.data;
  const current = files[MAIN_FILE];
  const marker = typeof current === "string" ? readMarker(current) : null;
  if (!marker) {
    throw new Error(
      `LaTeX Editor already has a project named "${project}" that Denote did not send. Rename that project or the note, then send again.`,
    );
  }
  if (marker.note !== note.path) {
    throw new Error(
      `The LaTeX Editor project "${project}" holds the note ${marker.note}. Rename one of the two notes, then send again.`,
    );
  }
  if (!marker.intact) {
    throw new Error(
      `${MAIN_FILE} of the project "${project}" was changed in LaTeX Editor after Denote sent it, and sending again would replace it. To send the note, rename or delete that project in LaTeX Editor.`,
    );
  }
  if (current === content) {
    return { project, outcome: "unchanged" };
  }
  const updated = await client.call("PUT", path, { files: { ...files, [MAIN_FILE]: content } });
  if (updated.status !== 200) {
    throw client.failure(`update the project "${project}"`, updated);
  }
  return { project, outcome: "updated" };
}
