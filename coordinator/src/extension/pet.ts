import fs from "node:fs";
import path from "node:path";
import * as vscode from "vscode";
import { writeAtomic } from "../engine/store";
import { COMPANION_NAMES, COMPANIONS, HABITS, type Pet } from "../shared/types";

/**
 * Who keeps you company, and how. The choice lives in a file, because every window, Claude Code's
 * chats and the title bar all follow it, and none of them can read another's settings.
 */
export class PetChoice {
  private emitter = new vscode.EventEmitter<Pet>();
  readonly onChange = this.emitter.event;
  private file: string;
  private watcher: fs.FSWatcher;
  private last: string;

  constructor(
    private root: string,
    pictures: string,
  ) {
    this.file = path.join(root, "pet.json");
    fs.cpSync(pictures, path.join(root, "pets"), { recursive: true });
    this.write(this.read());
    this.last = JSON.stringify(this.read());
    this.watcher = fs.watch(root, (_, name) => {
      if (name === "pet.json") this.look();
    });
  }

  read(): Pet {
    let saved: Partial<Pet> = {};
    try {
      saved = JSON.parse(fs.readFileSync(this.file, "utf8")) ?? {};
    } catch {
      // nothing chosen yet
    }
    return {
      animal: COMPANIONS.find((a) => a === saved.animal) ?? "snow",
      habit: HABITS.find((h) => h.value === saved.habit)?.value ?? "auto",
    };
  }

  choose(pet: Partial<Pet>): void {
    this.write({ ...this.read(), ...pet });
    this.look();
  }

  dispose(): void {
    this.watcher.close();
    this.emitter.dispose();
  }

  private look(): void {
    const pet = this.read();
    if (JSON.stringify(pet) === this.last) return;
    this.last = JSON.stringify(pet);
    this.emitter.fire(pet);
  }

  /** the title bar may only load pictures, so its copy is one: its size says who and how */
  private write(pet: Pet): void {
    const width = COMPANIONS.indexOf(pet.animal) + 1;
    const height = HABITS.findIndex((h) => h.value === pet.habit) + 1;
    writeAtomic(this.file, JSON.stringify(pet));
    writeAtomic(
      path.join(this.root, "pets", "chosen.svg"),
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`,
    );
  }

  /** the same choices without the title bar */
  async ask(): Promise<void> {
    const now = this.read();
    const mark = (chosen: boolean) => (chosen ? "current" : undefined);
    const chosen = await vscode.window.showQuickPick(
      [
        ...COMPANIONS.map((animal) => ({
          label: COMPANION_NAMES[animal],
          description: mark(animal === now.animal),
          pet: { animal } as Partial<Pet>,
        })),
        { label: "", kind: vscode.QuickPickItemKind.Separator, pet: {} as Partial<Pet> },
        ...HABITS.map(({ value, label }) => ({
          label,
          description: mark(value === now.habit),
          pet: { habit: value } as Partial<Pet>,
        })),
      ],
      { placeHolder: "Who keeps you company, and how" },
    );
    if (chosen) this.choose(chosen.pet);
  }
}
