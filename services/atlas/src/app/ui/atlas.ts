// <atlas-app> — the whole studio.
//
// Three surfaces share one read model:
//   · the editorial home, which explains the model and previews the graph;
//   · the canvas, where a human arranges nodes;
//   · the panel, where a human or an agent submits the same change set.
//
// Everything the UI writes goes through `store.write()`, so the SQLite audit
// trail cannot be skipped by a click.

import { store } from "../store.ts";
import type { IntentInput } from "../../use_cases/apply_change_set.ts";
import {
  LEVELS,
  LEVEL_LABEL,
  NEXT_LEVEL,
  STATUS_COLOR,
  type ChangeSetsRow,
  type EventsRow,
  type Level,
  type NodesRow,
} from "../types.ts";
import { GraphCanvas } from "./canvas.ts";
import { clear, h, timeAgo } from "./dom.ts";
import { icon } from "./icons.ts";

type View = "home" | "studio";
type PanelTab = "inspect" | "activity" | "agent";

const LEVEL_COPY: Record<Level, string> = {
  system: "A product boundary: what the repository is for.",
  container: "A deployable or importable unit that runs.",
  component: "A named part inside one container.",
  code: "The files that carry a component's behaviour.",
};

const DRILL_LABEL: Record<Level, string | null> = {
  system: "Open containers",
  container: "Open components",
  component: "Open code",
  code: null,
};

const FEATURES = [
  {
    title: "Four levels, one tree",
    body: "Systems, containers, components and code share one parent edge. Drill from a product boundary to a file without leaving the canvas.",
  },
  {
    title: "One write path",
    body: "A drag, an inspector form and an agent call all become a titled change set. SQLite commits the nodes, the audit rows and the event together.",
  },
  {
    title: "Agent parity",
    body: "The capability behind the canvas is the API. Point an agent at blueprintApply.apply and its edits appear in the same graph, authored and timestamped.",
  },
  {
    title: "Local by default",
    body: "workerd serves the app, node:sqlite owns the file and Cap'n Web runs on loopback. No cloud account, no network hop, no seed service.",
  },
];

export class AtlasApp extends HTMLElement {
  #view: View = location.hash === "#studio" ? "studio" : "home";
  #level: Level = "system";
  #focusId: string | null = null;
  #selectedId: string | null = null;
  #tab: PanelTab = "inspect";
  #query = "";
  #agentDraft: string | null = null;
  #simulating = false;
  #mounted = false;
  #unsubscribe: (() => void) | null = null;

  #home!: HTMLElement;
  #studio!: HTMLElement;
  #heroMeta!: HTMLElement;
  #previewHost!: HTMLElement;
  #canvasHost!: HTMLElement;
  #railTree!: HTMLElement;
  #crumbs!: HTMLElement;
  #panelBody!: HTMLElement;
  #levelSwitch!: HTMLElement;
  #conn!: HTMLElement;
  #statusCounts!: HTMLElement;
  #statusScope!: HTMLElement;
  #search!: HTMLInputElement;
  #addDialog!: HTMLDialogElement;
  #toasts!: HTMLElement;
  #emptyStage!: HTMLElement;
  #tabs = new Map<PanelTab, HTMLButtonElement>();
  #canvas: GraphCanvas | null = null;
  #preview: GraphCanvas | null = null;

  connectedCallback(): void {
    if (this.#mounted) return;
    this.#mounted = true;

    this.#buildHome();
    this.#buildStudio();
    this.append(h("div", { class: "atlas-root" }, [this.#home, this.#studio, this.#toasts]));

    this.addEventListener("keydown", (event) => this.#onKey(event as KeyboardEvent));
    store.addEventListener("toast", (event) => {
      this.#toast((event as CustomEvent<string>).detail, "bad");
    });

    this.#unsubscribe = store.subscribe(() => this.#render());
    this.#render();
    void this.#boot();
  }

  disconnectedCallback(): void {
    this.#unsubscribe?.();
    this.#canvas?.destroy();
    this.#preview?.destroy();
  }

  async #boot(): Promise<void> {
    const online = await store.refresh();
    this.#render();
    if (!online) {
      this.#toast("Backend unreachable — showing the last local snapshot.", "bad");
    }
  }

  /* ---------------------------------------------------------------------
     Home
     --------------------------------------------------------------------- */

  #buildHome(): void {
    this.#previewHost = h("div", { class: "preview-canvas", attrs: { "aria-hidden": "true" } });
    this.#heroMeta = h("p", { class: "hero-meta" });

    const nav = h("header", { class: "home-nav" }, [
      h("a", { class: "brand", attrs: { href: "#" } }, [
        h("span", { class: "brand-mark", text: "◈" }),
        h("span", { class: "brand-name", text: "Atlas" }),
        h("span", { class: "brand-dim", text: "/ kerpa" }),
      ]),
      h("nav", { class: "home-links" }, [
        navLink("Model", () => this.#openStudio()),
        navLink("Change sets", () => this.#openStudio("activity")),
        navLink("Agents", () => this.#openStudio("agent")),
      ]),
      h("div", { class: "home-nav-right" }, [
        h("span", { class: "local-pill" }, [h("span", { class: "local-dot" }), "Local · SQLite"]),
        h(
          "button",
          {
            class: "btn btn-primary",
            attrs: { type: "button" },
            on: { click: () => this.#openStudio() },
          },
          ["Open studio", icon("arrow", 15)],
        ),
      ]),
    ]);

    const hero = h("section", { class: "hero" }, [
      h("div", { class: "hero-copy" }, [
        h("p", { class: "eyebrow" }, [
          h("span", { class: "eyebrow-rule" }),
          "Repository intelligence, local-first",
        ]),
        h("h1", {}, ["The blueprint of", h("br"), "your codebase."]),
        h("p", { class: "lede" }, [
          "Atlas turns a repository into a living C4 model. Trace a system down to the file that implements it, then let a human and an agent edit the same graph through one audited change set.",
        ]),
        h("div", { class: "hero-actions" }, [
          h(
            "button",
            {
              class: "btn btn-primary btn-lg",
              attrs: { type: "button" },
              on: { click: () => this.#openStudio() },
            },
            ["Open the blueprint", icon("arrow", 16)],
          ),
          h(
            "button",
            {
              class: "btn btn-ghost btn-lg",
              attrs: { type: "button" },
              on: { click: () => this.#openStudio("activity") },
            },
            [icon("branch", 16), "See a change set"],
          ),
        ]),
        this.#heroMeta,
      ]),
      h("div", { class: "hero-panel" }, [
        h("div", { class: "window-bar" }, [
          h("span", { class: "window-dots" }, [h("i"), h("i"), h("i")]),
          h("span", { class: "window-title", text: "kerpa.c4" }),
          h("span", { class: "window-live" }, ["live", h("span", { class: "local-dot" })]),
        ]),
        this.#previewHost,
        h("div", { class: "window-foot" }, [
          h("span", { text: "drag · drill · verify" }),
          h("span", { class: "mono", text: ".atlas/db.sqlite3" }),
        ]),
      ]),
    ]);

    const features = h(
      "section",
      { class: "features" },
      FEATURES.map((feature, index) =>
        h("article", { class: "feature" }, [
          h("span", { class: "feature-index mono", text: String(index + 1).padStart(2, "0") }),
          h("h3", { text: feature.title }),
          h("p", { text: feature.body }),
        ]),
      ),
    );

    const how = h("section", { class: "how" }, [
      h("div", { class: "how-head" }, [
        h("p", { class: "eyebrow" }, ["The loop"]),
        h("h2", {}, ["Read the model.", h("br"), "Write a change set."]),
      ]),
      h("ol", { class: "how-steps" }, [
        step(
          "01",
          "Select",
          "Pick a system, container or component. The inspector reads the row SQLite just returned.",
        ),
        step(
          "02",
          "Propose",
          "Move a card, edit a field or paste JSON. Every action becomes a named change set with an author.",
        ),
        step(
          "03",
          "Commit",
          "The capability validates the intents and commits nodes, edges, audit rows and the event in one transaction.",
        ),
        step(
          "04",
          "Verify",
          "An agent marks a node verified; the canvas, the feed and the table all agree.",
        ),
      ]),
    ]);

    const footer = h("footer", { class: "home-footer" }, [
      h("span", { text: "Kerpa Atlas — a reference application for the Kerpa framework." }),
      h("span", { class: "mono", text: "workerd · node:sqlite · Cap'n Web" }),
    ]);

    this.#home = h("section", { class: "home" }, [nav, hero, features, how, footer]);
  }

  /* ---------------------------------------------------------------------
     Studio shell
     --------------------------------------------------------------------- */

  #buildStudio(): void {
    this.#levelSwitch = h(
      "div",
      { class: "levels", role: "tablist", attrs: { "aria-label": "C4 level" } },
      LEVELS.map((level) =>
        h(
          "button",
          {
            class: "level",
            attrs: { type: "button", role: "tab" },
            dataset: { level },
            on: {
              click: () => {
                this.#level = level;
                this.#focusId = null;
                this.#selectedId = null;
                this.#render();
              },
            },
          },
          [LEVEL_LABEL[level]],
        ),
      ),
    );

    this.#search = h("input", {
      class: "find-input",
      attrs: { type: "search", placeholder: "Find a node", "aria-label": "Find a node" },
      on: {
        input: () => {
          this.#query = this.#search.value.trim();
          this.#render();
        },
      },
    });

    this.#conn = h("span", { class: "conn" });

    const bar = h("header", { class: "studio-bar" }, [
      h(
        "button",
        {
          class: "icon-btn",
          attrs: { type: "button", "aria-label": "Back to home" },
          on: { click: () => this.#goHome() },
        },
        [icon("back", 16)],
      ),
      h("div", { class: "studio-brand" }, [
        h("span", { class: "brand-mark", text: "◈" }),
        h("strong", { text: "Kerpa" }),
        h("span", { class: "brand-dim", text: "/ blueprint" }),
      ]),
      this.#levelSwitch,
      h(
        "button",
        {
          class: "btn btn-ghost btn-sm",
          attrs: { type: "button" },
          on: { click: () => this.#openAdd() },
        },
        [icon("plus", 15), "New"],
      ),
      h("label", { class: "find" }, [icon("search", 15), this.#search]),
      this.#conn,
      h(
        "button",
        {
          class: "btn btn-primary btn-sm",
          attrs: { type: "button" },
          on: {
            click: () => {
              this.#tab = "agent";
              this.#render();
              this.#panelBody.querySelector<HTMLTextAreaElement>("textarea")?.focus();
            },
          },
        },
        [icon("spark", 15), "Run agent"],
      ),
    ]);

    this.#railTree = h("div", { class: "rail-tree" });
    this.#crumbs = h("div", { class: "crumbs" });
    this.#canvasHost = h("div", { class: "canvas" });
    this.#emptyStage = h("div", { class: "stage-empty", hidden: true }, [
      h("p", { class: "stage-empty-mark", text: "◌" }),
      h("h3", { text: "Nothing at this level yet" }),
      h("p", { class: "stage-empty-copy", text: "" }),
      h(
        "button",
        {
          class: "btn btn-ghost btn-sm",
          attrs: { type: "button" },
          on: { click: () => this.#openAdd() },
        },
        [icon("plus", 14), "Add a node"],
      ),
    ]);
    this.#panelBody = h("div", { class: "panel-body" });
    this.#statusCounts = h("span", { class: "status-counts" });
    this.#statusScope = h("span", { class: "mono status-scope" });

    const tabs = h(
      "div",
      { class: "panel-tabs", role: "tablist" },
      (["inspect", "activity", "agent"] as PanelTab[]).map((tab) => {
        const button = h(
          "button",
          {
            class: "panel-tab",
            attrs: { type: "button", role: "tab" },
            dataset: { tab },
            on: {
              click: () => {
                this.#tab = tab;
                this.#render();
              },
            },
          },
          [tab === "inspect" ? "Inspect" : tab === "activity" ? "Activity" : "Agent"],
        );
        this.#tabs.set(tab, button);
        return button;
      }),
    );

    const rail = h("aside", { class: "rail" }, [
      h("div", { class: "rail-head" }, [
        h("span", { text: "Outline" }),
        h("span", { class: "rail-count", dataset: { count: "true" } }),
      ]),
      this.#railTree,
      h(
        "button",
        {
          class: "rail-add",
          attrs: { type: "button" },
          on: { click: () => this.#openAdd() },
        },
        [icon("plus", 15), "Add a node"],
      ),
      h("p", { class: "rail-foot", text: "Positions and fields live in SQLite." }),
    ]);

    const stage = h("section", { class: "stage-wrap" }, [
      h("div", { class: "stage-toolbar" }, [
        this.#crumbs,
        h("div", { class: "stage-tools" }, [
          tool("zoomOut", "Zoom out", () => this.#canvas?.zoomBy(1 / 1.18)),
          tool("zoomIn", "Zoom in", () => this.#canvas?.zoomBy(1.18)),
          tool("fit", "Fit to view", () => this.#canvas?.fit(true)),
        ]),
      ]),
      this.#canvasHost,
      this.#emptyStage,
      h("div", { class: "stage-hint" }, [
        h("span", { text: "Drag to arrange" }),
        h("span", { class: "dot-sep" }),
        h("span", { text: "Double-click to drill" }),
        h("span", { class: "dot-sep" }),
        h("span", { text: "Scroll to zoom" }),
      ]),
    ]);

    const panel = h("aside", { class: "panel" }, [tabs, this.#panelBody]);

    const body = h("div", { class: "studio-body" }, [rail, stage, panel]);

    const status = h("footer", { class: "statusbar" }, [
      this.#statusCounts,
      h("span", { class: "spacer" }),
      this.#statusScope,
      h("span", { class: "status-sep" }),
      h("span", { class: "mono", text: "localhost:3010" }),
    ]);

    this.#studio = h("section", { class: "studio", hidden: true }, [bar, body, status]);
    this.#addDialog = this.#buildAddDialog();
    this.#studio.append(this.#addDialog);
    this.#toasts = h("div", { class: "toasts", attrs: { "aria-live": "polite" } });
  }

  #buildAddDialog(): HTMLDialogElement {
    const name = h("input", {
      class: "input",
      attrs: { name: "name", required: "", placeholder: "Payments gateway" },
    });
    const level = h(
      "select",
      { class: "input", attrs: { name: "level" } },
      LEVELS.map((value) => h("option", { value, text: LEVEL_LABEL[value] })),
    );
    const parent = h("select", { class: "input", attrs: { name: "parentId" } });
    const kind = h("input", { class: "input", attrs: { name: "kind", placeholder: "service" } });
    const technology = h("input", {
      class: "input",
      attrs: { name: "technology", placeholder: "workerd" },
    });
    const description = h("textarea", {
      class: "input textarea",
      attrs: { name: "description", rows: "3", placeholder: "What this node owns." },
    });

    const form = h("form", { class: "dialog-form", attrs: { method: "dialog" } }, [
      h("div", { class: "dialog-head" }, [
        h("h2", { text: "Add a node" }),
        h(
          "button",
          {
            class: "icon-btn",
            attrs: { type: "button", "aria-label": "Close" },
            on: { click: () => this.#addDialog.close() },
          },
          [icon("x", 15)],
        ),
      ]),
      h("p", {
        class: "dialog-note",
        text: "This submits a create intent; the node is planned until someone verifies it.",
      }),
      field("Name", name),
      h("div", { class: "dialog-row" }, [field("Level", level), field("Parent", parent)]),
      h("div", { class: "dialog-row" }, [field("Kind", kind), field("Technology", technology)]),
      field("Description", description),
      h("div", { class: "dialog-actions" }, [
        h(
          "button",
          {
            class: "btn btn-ghost",
            attrs: { type: "button" },
            on: { click: () => this.#addDialog.close() },
          },
          ["Cancel"],
        ),
        h("button", { class: "btn btn-primary", attrs: { type: "submit" } }, ["Propose node"]),
      ]),
    ]);

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const data = new FormData(form);
      const input = {
        name: String(data.get("name") ?? "").trim(),
        level: String(data.get("level") ?? "component") as Level,
        parentId: String(data.get("parentId") ?? "") || null,
        kind: String(data.get("kind") ?? "service") || "service",
        technology: String(data.get("technology") ?? ""),
        description: String(data.get("description") ?? ""),
        x: this.#suggestedX(),
        y: this.#suggestedY(),
      };
      if (input.name === "") return;
      this.#addDialog.close();
      void this.#createNode(input);
    });

    const dialog = h("dialog", { class: "dialog", attrs: { id: "add-node" } }, [form]);
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) dialog.close();
    });
    (dialog as unknown as { __form?: HTMLFormElement }).__form = form;
    return dialog;
  }

  /* ---------------------------------------------------------------------
     Render
     --------------------------------------------------------------------- */

  #render(): void {
    const cached = store.dataset;
    this.#home.hidden = this.#view !== "home";
    this.#studio.hidden = this.#view !== "studio";

    if (this.#selectedId !== null && store.node(this.#selectedId) === undefined) {
      this.#selectedId = null;
    }

    this.#renderHome(cached.nodes.length, cached.edges.length, cached.changes.length);
    if (this.#view === "studio") this.#renderStudio();
  }

  #renderHome(nodes: number, edges: number, changes: number): void {
    this.#heroMeta.replaceChildren(
      h("span", {}, [h("strong", { text: String(nodes) }), " nodes"]),
      h("span", { class: "dot-sep" }),
      h("span", {}, [h("strong", { text: String(edges) }), " edges"]),
      h("span", { class: "dot-sep" }),
      h("span", {}, [h("strong", { text: String(changes) }), " change sets"]),
    );

    const previewNodes = this.#previewNodes();
    if (previewNodes.length === 0) return;

    if (this.#preview === null) {
      this.#preview = new GraphCanvas(this.#previewHost, {
        readOnly: true,
        onSelect: (id) => {
          if (id !== null) this.#openStudio("inspect", id);
        },
        onDrill: (node) => this.#openStudio("inspect", node.id),
        onMove: () => {},
      });
    }

    const ids = new Set(previewNodes.map((node) => node.id));
    this.#preview.setData(
      previewNodes,
      store.dataset.edges.filter((edge) => ids.has(edge.source_id) && ids.has(edge.target_id)),
      null,
      "",
    );
  }

  #renderStudio(): void {
    const document = store.dataset;
    const selected = this.#selectedId === null ? undefined : store.node(this.#selectedId);

    for (const button of this.#levelSwitch.querySelectorAll<HTMLButtonElement>(".level")) {
      const level = button.dataset.level as Level;
      button.classList.toggle("active", level === this.#level && this.#focusId === null);
      button.setAttribute("aria-selected", String(level === this.#level && this.#focusId === null));
    }

    for (const [tab, button] of this.#tabs) {
      button.classList.toggle("active", tab === this.#tab);
      button.setAttribute("aria-selected", String(tab === this.#tab));
    }

    this.#conn.textContent = document.online ? "Live · SQLite" : "Offline · cached";
    this.#conn.classList.toggle("offline", !document.online);

    this.#ensureCanvas();
    this.#renderCrumbs();
    this.#renderRail();
    this.#renderPanel(selected);
    this.#renderCanvas();

    const scope = this.#focusId === null ? null : store.node(this.#focusId);
    this.#statusCounts.replaceChildren(
      h("span", { class: "status-live", dataset: { live: "true" } }),
      h("span", { text: `${document.nodes.length} nodes` }),
      h("span", { class: "dot-sep" }),
      h("span", { text: `${document.edges.length} edges` }),
      h("span", { class: "dot-sep" }),
      h("span", { text: `rev ${document.blueprint?.revision ?? 0}` }),
    );
    this.#statusScope.textContent = scope == null ? `${LEVEL_LABEL[this.#level]} view` : scope.name;
  }

  #ensureCanvas(): void {
    if (this.#canvas !== null) return;
    this.#canvas = new GraphCanvas(this.#canvasHost, {
      onSelect: (id) => {
        this.#selectedId = id;
        if (id !== null) this.#tab = "inspect";
        this.#render();
      },
      onMove: (node, x, y) => void this.#move(node, x, y),
      onDrill: (node) => this.#drill(node),
    });
  }

  #renderCanvas(): void {
    const nodes = this.#visibleNodes();
    const ids = new Set(nodes.map((node) => node.id));
    const edges = store.dataset.edges.filter(
      (edge) => ids.has(edge.source_id) && ids.has(edge.target_id),
    );
    this.#canvas?.setData(nodes, edges, this.#selectedId, this.#query);

    const empty = nodes.length === 0;
    this.#emptyStage.hidden = !empty;
    if (!empty) return;

    const title = this.#emptyStage.querySelector("h3");
    const copy = this.#emptyStage.querySelector(".stage-empty-copy");
    const focus = this.#focusId === null ? undefined : store.node(this.#focusId);
    const level = LEVEL_LABEL[this.#level].toLowerCase();

    if (this.#query !== "") {
      if (title !== null) title.textContent = "No match";
      if (copy !== null) copy.textContent = `Nothing is named “${this.#query}” at this level.`;
      return;
    }
    if (title !== null) title.textContent = `No ${level} nodes here`;
    if (copy !== null) {
      copy.textContent =
        focus === undefined
          ? `This blueprint has no ${level} nodes yet. Propose one and it appears on the canvas.`
          : `${focus.name} has no ${level} children yet. Add one below it.`;
    }
  }

  #renderCrumbs(): void {
    clear(this.#crumbs);

    const root = h(
      "button",
      {
        class: "crumb",
        attrs: { type: "button" },
        on: {
          click: () => {
            this.#focusId = null;
            this.#level = "system";
            this.#selectedId = null;
            this.#render();
          },
        },
      },
      ["All systems"],
    );
    this.#crumbs.append(root);

    if (this.#focusId === null) {
      this.#crumbs.append(
        h("span", { class: "crumb-sep", text: "/" }),
        h("span", { class: "crumb current", text: LEVEL_LABEL[this.#level] }),
      );
      return;
    }

    for (const node of store.pathTo(this.#focusId)) {
      this.#crumbs.append(h("span", { class: "crumb-sep", text: "/" }));
      this.#crumbs.append(
        h(
          "button",
          {
            class: `crumb${node.id === this.#focusId ? " current" : ""}`,
            attrs: { type: "button" },
            on: {
              click: () => {
                this.#focusId = node.id;
                this.#level = NEXT_LEVEL[node.level as Level] ?? "code";
                this.#selectedId = null;
                this.#render();
              },
            },
          },
          [node.name],
        ),
      );
    }
    this.#crumbs.append(
      h("span", { class: "crumb-sep", text: "/" }),
      h("span", { class: "crumb current", text: LEVEL_LABEL[this.#level] }),
    );
  }

  #renderRail(): void {
    clear(this.#railTree);
    const query = this.#query.toLowerCase();

    if (query !== "") {
      const matches = store.dataset.nodes
        .filter((node) => node.name.toLowerCase().includes(query))
        .sort((a, b) => LEVELS.indexOf(a.level as Level) - LEVELS.indexOf(b.level as Level));
      for (const node of matches)
        this.#railTree.append(
          this.#railRow(
            node,
            node.level === "system"
              ? 0
              : node.level === "container"
                ? 1
                : node.level === "component"
                  ? 2
                  : 3,
          ),
        );
      if (matches.length === 0) {
        this.#railTree.append(
          h("p", { class: "rail-empty", text: "No node matches that search." }),
        );
      }
    } else {
      const systems = store.dataset.nodes.filter((node) => node.level === "system");
      for (const system of systems) {
        this.#railTree.append(this.#railRow(system, 0));
        for (const container of store.childrenOf(system.id)) {
          this.#railTree.append(this.#railRow(container, 1));
          for (const component of store.childrenOf(container.id)) {
            this.#railTree.append(this.#railRow(component, 2));
            for (const code of store.childrenOf(component.id)) {
              this.#railTree.append(this.#railRow(code, 3));
            }
          }
        }
      }
    }

    const count = this.#studio.querySelector<HTMLElement>(".rail-count");
    if (count !== null) count.textContent = String(store.dataset.nodes.length);
  }

  #railRow(node: NodesRow, depth: number): HTMLElement {
    const children = store.childrenOf(node.id).length;
    const row = h(
      "button",
      {
        class: `rail-row${node.id === this.#selectedId ? " active" : ""}`,
        attrs: { type: "button" },
        style: { paddingLeft: `${10 + depth * 14}px` },
        on: { click: () => this.#goTo(node) },
      },
      [
        h("span", {
          class: "rail-dot",
          style: { background: STATUS_COLOR[node.status] ?? "#9aa0a6" },
        }),
        h("span", { class: "rail-name", text: node.name }),
        children > 0 ? h("span", { class: "rail-children mono", text: String(children) }) : null,
      ],
    );
    return row;
  }

  #renderPanel(selected: NodesRow | undefined): void {
    clear(this.#panelBody);
    if (this.#tab === "inspect") this.#renderInspector(selected);
    if (this.#tab === "activity") this.#renderActivity();
    if (this.#tab === "agent") this.#renderAgent();
  }

  #renderInspector(node: NodesRow | undefined): void {
    if (node === undefined) {
      const recent = store.dataset.changes.slice(0, 3);
      this.#panelBody.append(
        h("div", { class: "empty-panel" }, [
          h("p", { class: "panel-kicker" }, ["Inspector"]),
          h("h2", { text: "Nothing selected" }),
          h("p", { class: "panel-copy" }, [
            "Click a card to read its row. Drag it to arrange the graph, or double-click to drill into its children.",
          ]),
          h("div", { class: "legend" }, [
            legend("stable", "Verified"),
            legend("changing", "In change"),
            legend("planned", "Proposed"),
            legend("deprecated", "Tombstoned soon"),
          ]),
          recent.length > 0
            ? h("div", { class: "recent" }, [
                h("p", { class: "panel-kicker" }, ["Recent change sets"]),
                ...recent.map((change) => this.#changeRow(change)),
              ])
            : null,
        ]),
      );
      return;
    }

    const name = h("input", { class: "input", value: node.name, attrs: { "aria-label": "Name" } });
    const technology = h("input", {
      class: "input",
      value: node.technology,
      attrs: { "aria-label": "Technology" },
    });
    const status = h(
      "select",
      { class: "input", attrs: { "aria-label": "Status" } },
      ["stable", "changing", "planned", "deprecated"].map((value) =>
        h("option", { value, text: value }),
      ),
    );
    status.value = node.status;
    const description = h("textarea", {
      class: "input textarea",
      attrs: { rows: "4" },
      text: node.description,
    });

    const path = store.pathTo(node.id);
    const pathText = path.length === 0 ? "root" : path.map((item) => item.name).join(" / ");

    this.#panelBody.append(
      h("div", { class: "inspector" }, [
        h("div", { class: "inspector-head" }, [
          h("span", { class: "level-chip", text: LEVEL_LABEL[node.level as Level] }),
          h(
            "span",
            {
              class: "status-pill",
              style: { color: STATUS_COLOR[node.status] ?? "#6b6b66" },
            },
            [
              h("span", {
                class: "status-dot",
                style: { background: STATUS_COLOR[node.status] ?? "#9aa0a6" },
              }),
              node.status,
            ],
          ),
        ]),
        h("p", { class: "path mono", text: pathText }),
        field("Name", name),
        h("div", { class: "field-row" }, [
          field("Status", status),
          field("Technology", technology),
        ]),
        field("Description", description),
        h("div", { class: "inspector-actions" }, [
          h(
            "button",
            {
              class: "btn btn-primary",
              attrs: { type: "button" },
              on: {
                click: () => {
                  void this.#commitEdit(node, {
                    name: name.value,
                    technology: technology.value,
                    description: description.value,
                    status: status.value,
                  });
                },
              },
            },
            ["Commit change"],
          ),
          h(
            "button",
            {
              class: "btn btn-ghost",
              attrs: { type: "button" },
              on: { click: () => void this.#verify(node) },
            },
            [icon("check", 14), "Verify"],
          ),
          h(
            "button",
            {
              class: "btn btn-danger",
              attrs: { type: "button" },
              on: { click: () => void this.#tombstone(node) },
            },
            [icon("trash", 14), "Tombstone"],
          ),
          DRILL_LABEL[node.level as Level] === null
            ? null
            : h(
                "button",
                {
                  class: "btn btn-quiet",
                  attrs: { type: "button" },
                  on: { click: () => this.#drill(node) },
                },
                [DRILL_LABEL[node.level as Level]!, icon("chevron", 13)],
              ),
        ]),
        h("dl", { class: "meta" }, [
          h("div", {}, [h("dt", { text: "id" }), h("dd", { class: "mono", text: node.id })]),
          h("div", {}, [h("dt", { text: "updated" }), h("dd", { text: timeAgo(node.updated_at) })]),
          h("div", {}, [
            h("dt", { text: "position" }),
            h("dd", { class: "mono", text: `${Math.round(node.x)} , ${Math.round(node.y)}` }),
          ]),
        ]),
        h("p", { class: "panel-copy small", text: LEVEL_COPY[node.level as Level] }),
      ]),
    );
  }

  #renderActivity(): void {
    const changes = store.dataset.changes;
    const events = store.dataset.events;

    this.#panelBody.append(
      h("div", { class: "activity" }, [
        h("p", { class: "panel-kicker" }, ["Change sets"]),
        h("h2", { text: "Every write is a change set" }),
        h("p", { class: "panel-copy" }, [
          "Human edits and agent edits share one shape. A change set is applied atomically; its intents are stored beside the nodes it touched.",
        ]),
        changes.length === 0
          ? h("p", { class: "panel-copy muted", text: "No change sets yet." })
          : h(
              "ul",
              { class: "changes" },
              changes.map((change) => this.#changeRow(change)),
            ),
        h("p", { class: "panel-kicker spaced" }, ["Event stream"]),
        events.length === 0
          ? h("p", { class: "panel-copy muted", text: "No events yet." })
          : h(
              "ul",
              { class: "events" },
              events.map((event) => this.#eventRow(event)),
            ),
      ]),
    );
  }

  #changeRow(change: ChangeSetsRow): HTMLElement {
    return h("li", { class: "change" }, [
      h("div", { class: "change-top" }, [
        h("span", { class: `author ${change.author_kind}`, text: change.author }),
        h("span", { class: "change-title", text: change.title }),
        h("span", { class: "change-time", text: timeAgo(change.created_at) }),
      ]),
      change.summary === "" ? null : h("p", { class: "change-summary", text: change.summary }),
      h("span", { class: `change-status ${change.status}`, text: change.status }),
    ]);
  }

  #eventRow(event: EventsRow): HTMLElement {
    return h("li", { class: "event" }, [
      h("span", { class: "event-dot" }),
      h("span", { class: "event-message", text: event.message }),
      h("span", {
        class: "event-meta mono",
        text: `${event.actor} · ${timeAgo(event.created_at)}`,
      }),
    ]);
  }

  #renderAgent(): void {
    const example = this.#agentDraft ?? this.#agentExample();
    const textarea = h("textarea", {
      class: "input code",
      attrs: { rows: "15", spellcheck: "false", "aria-label": "Change set JSON" },
      text: example,
      on: {
        input: () => {
          this.#agentDraft = textarea.value;
        },
      },
    });

    const agentChanges = store.dataset.changes
      .filter((change) => change.author_kind === "agent")
      .slice(0, 6);
    const selected = this.#selectedId === null ? undefined : store.node(this.#selectedId);

    this.#panelBody.append(
      h("div", { class: "agent" }, [
        h("p", { class: "panel-kicker" }, ["Agent console"]),
        h("h2", { text: "The canvas is the API" }),
        h("p", { class: "panel-copy" }, [
          "This console calls the same capability a remote agent would: ",
          h("code", { class: "inline-code", text: "blueprintApply.apply(input)" }),
          ". Paste a change set, or let the simulated agent propose and then verify a node.",
        ]),
        h("div", { class: "agent-context mono" }, [
          h("span", { text: `blueprint ${store.blueprintId}` }),
          h("span", { class: "dot-sep" }),
          h("span", {
            text: selected === undefined ? "no selection" : `selected ${selected.name}`,
          }),
        ]),
        textarea,
        h("div", { class: "agent-actions" }, [
          h(
            "button",
            {
              class: "btn btn-primary",
              attrs: { type: "button" },
              disabled: this.#simulating,
              on: { click: () => void this.#runAgentJson(textarea.value) },
            },
            [icon("arrow", 14), "Apply as agent"],
          ),
          h(
            "button",
            {
              class: "btn btn-ghost",
              attrs: { type: "button" },
              disabled: this.#simulating,
              on: { click: () => void this.#simulate() },
            },
            [icon("spark", 14), this.#simulating ? "Agent working…" : "Simulate agent"],
          ),
          h(
            "button",
            {
              class: "btn btn-quiet",
              attrs: { type: "button" },
              on: {
                click: () => {
                  this.#agentDraft = null;
                  this.#render();
                },
              },
            },
            ["Reset example"],
          ),
        ]),
        h("p", { class: "agent-note" }, [
          "Authors are recorded: the chip in Activity says ",
          h("strong", { text: "scout" }),
          " for the simulated agent, ",
          h("strong", { text: "you" }),
          " for a drag.",
        ]),
        agentChanges.length > 0
          ? h("div", { class: "recent" }, [
              h("p", { class: "panel-kicker spaced" }, ["Agent change sets"]),
              ...agentChanges.map((change) => this.#changeRow(change)),
            ])
          : null,
      ]),
    );

    queueMicrotask(() => {
      if (this.#tab === "agent") textarea.scrollTop = 0;
    });
  }

  /* ---------------------------------------------------------------------
     Actions
     --------------------------------------------------------------------- */

  #openStudio(tab?: PanelTab, select?: string): void {
    this.#view = "studio";
    if (tab !== undefined) this.#tab = tab;
    if (select !== undefined) this.#selectedId = select;
    const node = select === undefined ? undefined : store.node(select);
    if (node !== undefined) {
      this.#level = (NEXT_LEVEL[node.level as Level] ?? node.level) as Level;
      this.#focusId = node.level === "system" ? null : node.parent_id;
    }
    if (location.hash !== "#studio") history.replaceState(null, "", "#studio");
    this.#render();
    requestAnimationFrame(() => this.#canvas?.fit(false));
  }

  #goHome(): void {
    this.#view = "home";
    if (location.hash !== "") history.replaceState(null, "", location.pathname);
    this.#render();
  }

  #goTo(node: NodesRow): void {
    this.#selectedId = node.id;
    this.#tab = "inspect";
    if (node.level === "code") {
      this.#level = "code";
      this.#focusId = node.parent_id;
    } else {
      this.#level = NEXT_LEVEL[node.level as Level] ?? (node.level as Level);
      this.#focusId = node.id;
    }
    this.#render();
  }

  #drill(node: NodesRow): void {
    const next = NEXT_LEVEL[node.level as Level];
    this.#selectedId = node.id;
    this.#tab = "inspect";
    if (next === null) {
      this.#level = "code";
      this.#focusId = node.parent_id;
    } else {
      this.#level = next;
      this.#focusId = node.id;
    }
    this.#render();
  }

  #visibleNodes(): NodesRow[] {
    const base =
      this.#focusId === null
        ? store.dataset.nodes.filter((node) => node.level === this.#level)
        : store.childrenOf(this.#focusId);
    const query = this.#query.toLowerCase();
    const filtered =
      query === "" ? base : base.filter((node) => node.name.toLowerCase().includes(query));
    return filtered.sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  }

  async #move(node: NodesRow, x: number, y: number): Promise<void> {
    const result = await store.moveNode(node, x, y);
    if (result !== null) this.#toast(`Moved ${node.name} — change set recorded.`);
    this.#render();
  }

  async #commitEdit(node: NodesRow, patch: Record<string, unknown>): Promise<void> {
    const result = await store.editNode(node, patch);
    if (result !== null) this.#toast(`Committed ${node.name}.`);
    this.#render();
  }

  async #verify(node: NodesRow): Promise<void> {
    const result = await store.verifyNode(node);
    if (result !== null) {
      this.#toast(`${node.name} verified.`);
      this.#canvas?.flash(node.id);
    }
    this.#render();
  }

  async #tombstone(node: NodesRow): Promise<void> {
    const confirmed = window.confirm(
      `Tombstone ${node.name}? Its edges are removed in the same change set.`,
    );
    if (!confirmed) return;
    const result = await store.removeNode(node);
    if (result !== null) this.#toast(`${node.name} tombstoned.`);
    this.#selectedId = null;
    this.#render();
  }

  async #createNode(input: {
    name: string;
    level: Level;
    parentId: string | null;
    kind: string;
    technology: string;
    description: string;
    x: number;
    y: number;
  }): Promise<void> {
    const result = await store.createNode(input);
    if (result === null) return;
    const id = result.nodeIds[0];
    this.#toast(`${input.name} proposed.`);
    this.#render();
    if (id !== undefined) {
      const node = store.node(id);
      if (node !== undefined) {
        this.#selectedId = id;
        this.#focusId = node.parent_id;
        this.#level = (node.level as Level) === "system" ? "system" : (node.level as Level);
        this.#tab = "inspect";
      }
      this.#canvas?.flash(id);
      this.#render();
    }
  }

  async #runAgentJson(text: string): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      this.#toast(
        `That is not JSON: ${error instanceof Error ? error.message : String(error)}`,
        "bad",
      );
      return;
    }

    if (typeof parsed !== "object" || parsed === null) {
      this.#toast("A change set must be a JSON object.", "bad");
      return;
    }

    const record = parsed as Record<string, unknown>;
    if (!Array.isArray(record.intents) || record.intents.length === 0) {
      this.#toast("The change set needs a non-empty intents array.", "bad");
      return;
    }

    const result = await store.write({
      blueprintId: store.blueprintId,
      title: typeof record.title === "string" ? record.title : "Agent change set",
      summary:
        typeof record.summary === "string" ? record.summary : "Submitted from the agent console.",
      authorKind: "agent",
      author: typeof record.author === "string" ? record.author : "scout",
      intents: record.intents as IntentInput[],
    });

    if (result !== null) {
      this.#toast(`Agent applied ${result.applied} intent${result.applied === 1 ? "" : "s"}.`);
      for (const id of result.nodeIds) this.#canvas?.flash(id);
      if (result.nodeIds[0] !== undefined) this.#selectedId = result.nodeIds[0]!;
      this.#tab = "activity";
      this.#render();
    }
  }

  async #simulate(): Promise<void> {
    if (this.#simulating) return;
    this.#simulating = true;
    this.#tab = "agent";
    this.#render();

    try {
      const existing = store.dataset.nodes.find((node) => node.name === "Agent Relay");
      if (existing !== undefined) {
        await store.runAgent("scout · re-check Agent Relay", [
          {
            action: "modify",
            nodeId: existing.id,
            payload: {
              status: "changing",
              description: "Re-checking the relay after a dependency change.",
            },
          },
        ]);
        await sleep(900);
        const verified = await store.runAgent("scout · verify Agent Relay", [
          { action: "verify", nodeId: existing.id },
        ]);
        if (verified !== null) {
          this.#toast("Agent verified Agent Relay.");
          this.#canvas?.flash(existing.id);
        }
        this.#render();
        return;
      }

      const created = await store.runAgent("scout · propose Agent Relay", [
        {
          action: "create",
          payload: {
            name: "Agent Relay",
            level: "component",
            parentId: "ctr-generate",
            kind: "worker",
            technology: "Durable Objects",
            description: "An agent-proposed relay that stages graph writes before commit.",
            status: "changing",
            x: 860,
            y: 940,
          },
          edge: { targetId: "cmp-capability-emitter", label: "stages", kind: "async" },
        },
      ]);

      const id = created?.nodeIds[0];
      if (id !== undefined) {
        this.#selectedId = id;
        this.#level = "component";
        this.#focusId = "ctr-generate";
        this.#render();
        this.#canvas?.flash(id);
      }

      await sleep(1000);

      if (id !== undefined) {
        const verified = await store.runAgent("scout · verify Agent Relay", [
          { action: "verify", nodeId: id },
        ]);
        if (verified !== null) {
          this.#toast("Agent proposed and verified Agent Relay.");
          this.#canvas?.flash(id);
        }
      }
      this.#render();
    } finally {
      this.#simulating = false;
      this.#render();
    }
  }

  #agentExample(): string {
    const selected = this.#selectedId === null ? undefined : store.node(this.#selectedId);
    const parent = selected?.level === "system" ? selected.id : "sys-services";
    const example = {
      title: "scout · add a realtime gateway",
      summary: "Proposes one container and one edge; the capability validates and commits it.",
      authorKind: "agent",
      author: "scout",
      intents: [
        {
          action: "create",
          payload: {
            name: "Realtime Gateway",
            level: "container",
            parentId: parent,
            kind: "gateway",
            technology: "Durable Objects",
            description: "Fans graph edits out to every open studio session.",
            status: "planned",
            x: 900,
            y: 420,
          },
          edge: { targetId: "ctr-client", label: "pushes", kind: "async" },
        },
      ],
    };
    return JSON.stringify(example, null, 2);
  }

  #openAdd(): void {
    const form = (this.#addDialog as unknown as { __form?: HTMLFormElement }).__form;
    if (form === undefined) return;

    const name = form.elements.namedItem("name") as HTMLInputElement | null;
    const level = form.elements.namedItem("level") as HTMLSelectElement | null;
    const parent = form.elements.namedItem("parentId") as HTMLSelectElement | null;
    if (name !== null) name.value = "";
    if (level !== null) level.value = this.#level === "code" ? "component" : this.#level;

    if (parent !== null) {
      clear(parent);
      parent.append(h("option", { value: "", text: "No parent" }));
      const order = [...store.dataset.nodes].sort(
        (a, b) =>
          LEVELS.indexOf(a.level as Level) - LEVELS.indexOf(b.level as Level) ||
          a.name.localeCompare(b.name),
      );
      for (const node of order) {
        parent.append(
          h("option", {
            value: node.id,
            text: `${LEVEL_LABEL[node.level as Level]} · ${node.name}`,
          }),
        );
      }
      parent.value = this.#focusId ?? this.#selectedId ?? "";
    }

    this.#addDialog.showModal();
  }

  #suggestedX(): number {
    const anchor = this.#selectedId === null ? undefined : store.node(this.#selectedId);
    const parent = this.#focusId === null ? undefined : store.node(this.#focusId);
    const base = anchor ?? parent;
    return base === undefined ? 120 : Math.round(base.x + 30);
  }

  #suggestedY(): number {
    const anchor = this.#selectedId === null ? undefined : store.node(this.#selectedId);
    const parent = this.#focusId === null ? undefined : store.node(this.#focusId);
    const base = anchor ?? parent;
    return base === undefined ? 160 : Math.round(base.y + base.height + 40);
  }

  #previewNodes(): NodesRow[] {
    const ids = [
      "ctr-core",
      "ctr-backend",
      "ctr-client",
      "ctr-database",
      "ctr-app",
      "ctr-generate",
    ];
    return ids.map((id) => store.node(id)).filter((node): node is NodesRow => node !== undefined);
  }

  #onKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    if (target !== null && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) return;

    if (event.key === "Escape") {
      if (this.#view === "studio") this.#goHome();
      return;
    }

    if (this.#view !== "studio") return;

    const index = Number(event.key);
    if (Number.isInteger(index) && index >= 1 && index <= LEVELS.length) {
      this.#level = LEVELS[index - 1]!;
      this.#focusId = null;
      this.#selectedId = null;
      this.#render();
    }
    if (event.key === "f" || event.key === "F") this.#canvas?.fit(true);
  }

  #toast(message: string, tone: "ok" | "bad" = "ok"): void {
    const node = h("div", { class: `toast ${tone}`, text: message });
    this.#toasts.append(node);
    requestAnimationFrame(() => node.classList.add("in"));
    window.setTimeout(() => node.classList.remove("in"), 3200);
    window.setTimeout(() => node.remove(), 3700);
  }
}

function navLink(label: string, action: () => void): HTMLElement {
  return h(
    "button",
    {
      class: "home-link",
      attrs: { type: "button" },
      on: { click: action },
    },
    [label],
  );
}

function step(index: string, title: string, body: string): HTMLElement {
  return h("li", { class: "how-step" }, [
    h("span", { class: "how-index mono", text: index }),
    h("h3", { text: title }),
    h("p", { text: body }),
  ]);
}

function tool(name: string, label: string, action: () => void): HTMLElement {
  return h(
    "button",
    {
      class: "icon-btn",
      title: label,
      attrs: { type: "button", "aria-label": label },
      on: { click: action },
    },
    [icon(name, 15)],
  );
}

function field(label: string, control: HTMLElement): HTMLElement {
  return h("label", { class: "field" }, [
    h("span", { class: "field-label", text: label }),
    control,
  ]);
}

function legend(status: string, label: string): HTMLElement {
  return h("span", { class: "legend-item" }, [
    h("span", { class: "status-dot", style: { background: STATUS_COLOR[status] ?? "#9aa0a6" } }),
    label,
  ]);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}
