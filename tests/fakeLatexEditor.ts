import type { PluginNetworkRequest, PluginNetworkResponse } from "@denote/plugin-sdk";

interface FakeProject {
  id: string;
  name: string;
  main_file: string;
  engine: string;
  files: Record<string, unknown>;
}

function json(status: number, value: unknown): PluginNetworkResponse {
  return { status, headers: { "content-type": "application/json" }, body: JSON.stringify(value) };
}

/** An in-memory stand-in for the project API of LaTeX Editor, with its status codes and error texts. */
export class FakeLatexEditor {
  readonly projects: FakeProject[] = [];
  readonly requests: PluginNetworkRequest[] = [];
  service = "latex-editor-api";
  /** When set, every request gets this answer instead. */
  override: PluginNetworkResponse | Error | null = null;

  constructor(readonly base = "https://latex.synthetic.ts.net") {}

  add(name: string, files: Record<string, unknown>): FakeProject {
    const project = {
      id: `project-${this.projects.length + 1}`,
      name,
      main_file: "main.tex",
      engine: "xelatex",
      files,
    };
    this.projects.push(project);
    return project;
  }

  /** The methods and paths requested so far, in order. */
  get calls(): string[] {
    return this.requests.map((request) => `${request.method ?? "GET"} ${request.url.slice(this.base.length)}`);
  }

  readonly request = async (request: PluginNetworkRequest): Promise<PluginNetworkResponse> => {
    this.requests.push(request);
    if (this.override instanceof Error) {
      throw this.override;
    }
    if (this.override) {
      return this.override;
    }
    if (!request.url.startsWith(`${this.base}/`)) {
      throw new Error(`Plugin network request failed: unexpected host in ${request.url}`);
    }
    const method = request.method ?? "GET";
    const path = request.url.slice(this.base.length);
    if (method === "GET" && path === "/health") {
      return json(200, { status: "healthy", version: "1.0.0", service: this.service });
    }
    if (path === "/api/v1/projects" && method === "GET") {
      return json(200, {
        projects: this.projects.map(({ files, ...project }) => ({
          ...project,
          file_count: Object.keys(files).length,
        })),
      });
    }
    const data = this.body(request);
    if (path === "/api/v1/projects" && method === "POST") {
      if (!data) {
        return json(400, { error: "Request body must be valid JSON" });
      }
      const name = typeof data.name === "string" ? data.name.trim() : "";
      if (name === "") {
        return json(400, { error: "Project name is required" });
      }
      if (this.projects.some((project) => project.name === name)) {
        return json(409, { error: `A project named '${name}' already exists` });
      }
      const project = this.add(name, (data.files ?? {}) as Record<string, unknown>);
      return json(201, { ...project, file_count: Object.keys(project.files).length });
    }
    const project = this.projects.find((entry) => path === `/api/v1/projects/${entry.id}`);
    if (!path.startsWith("/api/v1/projects/") || (method !== "GET" && method !== "PUT")) {
      return json(404, { error: "Not found" });
    }
    if (method === "PUT" && !data) {
      return json(400, { error: "Request body must be valid JSON" });
    }
    if (!project) {
      return json(404, { error: "Project not found" });
    }
    if (method === "PUT" && data && typeof data.files === "object" && data.files !== null) {
      project.files = data.files as Record<string, unknown>;
    }
    return json(200, { ...project, file_count: Object.keys(project.files).length });
  };

  /** Flask reads a body only when the request says that it is JSON. */
  private body(request: PluginNetworkRequest): Record<string, unknown> | null {
    const type = Object.entries(request.headers ?? {}).find(
      ([name]) => name.toLowerCase() === "content-type",
    )?.[1];
    if (type !== "application/json" || request.body === undefined) {
      return null;
    }
    try {
      const parsed: unknown = JSON.parse(request.body);
      return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
}
