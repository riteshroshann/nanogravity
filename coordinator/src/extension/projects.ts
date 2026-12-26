import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import type { Hub } from "../engine/hub";
import { writeAtomic } from "../engine/store";
import { HUES, markSvg } from "../shared/marks";
import type { ProjectCard } from "../shared/types";

/** the editor takes icons as files, one for light themes and one for dark */
export function markFiles(
  root: string,
  { icon, color }: Pick<ProjectCard, "icon" | "color">,
): { light: vscode.Uri; dark: vscode.Uri } {
  const file = (theme: string, stroke: string) => {
    const at = path.join(root, "marks", `${icon ?? "strands"}-${color}-${theme}.svg`);
    if (!fs.existsSync(at)) writeAtomic(at, markSvg(icon, stroke));
    return vscode.Uri.file(at);
  };
  const [r = 0, g = 0, b = 0] = (HUES[color].match(/\w\w/g) ?? []).map((v) =>
    Number.parseInt(v, 16),
  );
  const pale = [r, g, b].map((v) => Math.round(v * 0.55 + 255 * 0.45));
  return { light: file("light", HUES[color]), dark: file("dark", `rgb(${pale.join(" ")})`) };
}

export class ProjectTree implements vscode.TreeDataProvider<ProjectCard> {
  private emitter = new vscode.EventEmitter<undefined>();
  readonly onDidChangeTreeData = this.emitter.event;
  private timer: NodeJS.Timeout | null = null;
  view: vscode.TreeView<ProjectCard> | null = null;
  readonly status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);

  constructor(private hub: Hub) {
    this.status.name = "Coordinator";
    this.status.command = "coordinator.open";
    this.count();
    this.status.show();
  }

  // threads report many times a second while they work
  refresh = (): void => {
    this.timer ??= setTimeout(() => {
      this.timer = null;
      this.count();
      this.emitter.fire(undefined);
    }, 500);
  };

  /** the list only redraws while it is visible, so the counts are kept up to date here */
  count(): void {
    const projects = this.hub.list().filter((p) => !p.archived);
    const waiting = projects.reduce((sum, p) => sum + p.waiting, 0);
    const working = projects.reduce((sum, p) => sum + p.working, 0);
    const icon = waiting ? "bell-dot" : working ? "loading~spin" : "type-hierarchy-sub";
    const news = waiting ? `${waiting} waiting on you` : working ? `${working} working` : "";
    this.status.text = `$(${icon}) ${news || "Coordinator"}`;
    this.status.tooltip = news ? `Coordinator: ${news}` : "Open Coordinator";
    if (this.view)
      this.view.badge = waiting
        ? { value: waiting, tooltip: `${waiting} waiting on you` }
        : undefined;
  }

  getChildren(parent?: ProjectCard): ProjectCard[] {
    if (parent) return [];
    return this.hub.list().filter((p) => !p.archived);
  }

  getTreeItem(project: ProjectCard): vscode.TreeItem {
    const item = new vscode.TreeItem(project.name);
    item.id = project.id;
    item.iconPath = project.waiting
      ? new vscode.ThemeIcon("bell-dot")
      : project.working
        ? new vscode.ThemeIcon("loading~spin")
        : markFiles(this.hub.root, project);
    item.description = project.waiting
      ? `${project.waiting} waiting on you`
      : project.working
        ? `${project.working} working`
        : "";
    item.tooltip = [project.name, project.goal, project.folder].filter(Boolean).join("\n");
    item.command = { command: "coordinator.open", title: "Open", arguments: [project.id] };
    return item;
  }
}
