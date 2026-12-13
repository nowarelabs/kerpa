-- The demo blueprint: Kerpa itself, drawn at four C4 levels.
--
-- This is domain reference data, not framework data. A fresh Atlas database
-- opens on a real, editable graph instead of an empty canvas.

INSERT INTO blueprints (id, name, description, root_path, revision, created_at, updated_at)
VALUES (
  'bp-kerpa',
  'Kerpa',
  'A local-first, type-safe framework for SQLite-backed web applications. The graph below is the repository mapped as C4: systems, containers, components and code.',
  '~/Code/kerpa',
  12,
  1765000000000,
  1765100000000
);

INSERT INTO nodes (id, blueprint_id, parent_id, level, name, kind, technology, description, status, x, y, width, height, sort, created_at, updated_at) VALUES
  ('sys-framework', 'bp-kerpa', NULL, 'system', 'Kerpa Framework', 'system', 'TypeScript', 'The runtime contract every application inherits.', 'stable', 60, 40, 420, 140, 0, 1765000000000, 1765000000000),
  ('sys-services', 'bp-kerpa', NULL, 'system', 'Reference Services', 'system', 'workerd', 'One small application per capability, all sharing one shape.', 'stable', 540, 40, 420, 140, 1, 1765000000000, 1765000000000),
  ('sys-tooling', 'bp-kerpa', NULL, 'system', 'Toolchain', 'system', 'Node.js', 'The generator, the CLI and the docs pipeline.', 'changing', 1020, 40, 380, 140, 2, 1765000000000, 1765000000000),

  ('ctr-core', 'bp-kerpa', 'sys-framework', 'container', 'Core', 'library', 'TypeScript', 'Elements, templates and the update lifecycle.', 'stable', 60, 240, 190, 104, 0, 1765000000000, 1765000000000),
  ('ctr-backend', 'bp-kerpa', 'sys-framework', 'container', 'Backend', 'library', 'TypeScript', 'Table services, SQL plans and RFC 9457 problems.', 'stable', 270, 240, 190, 104, 1, 1765000000000, 1765000000000),
  ('ctr-client', 'bp-kerpa', 'sys-framework', 'container', 'Client', 'library', 'TypeScript', 'Config discovery, routed sessions, live updates.', 'stable', 480, 240, 190, 104, 2, 1765000000000, 1765000000000),
  ('ctr-database', 'bp-kerpa', 'sys-framework', 'container', 'Database', 'database', 'SQLite', 'The system of record on the same machine as the app.', 'stable', 690, 240, 190, 104, 3, 1765000000000, 1765000000000),

  ('ctr-app', 'bp-kerpa', 'sys-services', 'container', 'App', 'app', 'workerd', 'Serves the shell, the client bundle and the RPC API.', 'stable', 900, 240, 190, 104, 0, 1765000000000, 1765000000000),
  ('ctr-admin', 'bp-kerpa', 'sys-services', 'container', 'Admin', 'app', 'workerd', 'Operational screens over the same generated client.', 'stable', 1110, 240, 190, 104, 1, 1765000000000, 1765000000000),
  ('ctr-docs', 'bp-kerpa', 'sys-services', 'container', 'Docs', 'app', 'workerd', 'The generated reference, served by the app worker.', 'stable', 1320, 240, 190, 104, 2, 1765000000000, 1765000000000),

  ('ctr-cli', 'bp-kerpa', 'sys-tooling', 'container', 'CLI', 'cli', 'Node.js', 'One front door to build, check, generate and run.', 'stable', 60, 420, 190, 104, 0, 1765000000000, 1765000000000),
  ('ctr-generate', 'bp-kerpa', 'sys-tooling', 'container', 'Generate', 'codegen', 'TypeScript', 'Pure emitters: the same schema produces the same bytes.', 'changing', 270, 420, 190, 104, 1, 1765000000000, 1765000000000),
  ('ctr-content-mapper', 'bp-kerpa', 'sys-tooling', 'container', 'Content Mapper', 'codegen', 'TypeScript', 'Compiles templates into patchable custom elements.', 'stable', 480, 420, 190, 104, 2, 1765000000000, 1765000000000),
  ('ctr-typedoc', 'bp-kerpa', 'sys-tooling', 'container', 'Typedoc', 'library', 'TypeScript', 'A vendored API reference generator.', 'stable', 690, 420, 190, 104, 3, 1765000000000, 1765000000000),

  ('cmp-base-element', 'bp-kerpa', 'ctr-core', 'component', 'BaseElement', 'class', 'TypeScript', 'Owns the template stamp and the render subscription.', 'stable', 60, 580, 190, 96, 0, 1765000000000, 1765000000000),
  ('cmp-template-engine', 'bp-kerpa', 'ctr-core', 'component', 'Template Engine', 'class', 'TypeScript', 'Hydrates data-slot nodes without innerHTML.', 'stable', 60, 700, 190, 96, 1, 1765000000000, 1765000000000),
  ('cmp-table-service', 'bp-kerpa', 'ctr-backend', 'component', 'Table Service', 'class', 'TypeScript', 'Seven CRUD operations per table, never rejecting.', 'stable', 270, 580, 190, 96, 0, 1765000000000, 1765000000000),
  ('cmp-sql-database', 'bp-kerpa', 'ctr-backend', 'component', 'SqlDatabase', 'class', 'TypeScript', 'JSON-aware binding over the platform driver.', 'stable', 270, 700, 190, 96, 1, 1765000000000, 1765000000000),
  ('cmp-problem-factory', 'bp-kerpa', 'ctr-backend', 'component', 'Problem Factory', 'class', 'TypeScript', 'RFC 9457 documents with stable codes.', 'stable', 270, 820, 190, 96, 2, 1765000000000, 1765000000000),
  ('cmp-routed-session', 'bp-kerpa', 'ctr-client', 'component', 'RoutedSession', 'class', 'TypeScript', 'Maps dotted paths onto one Capn Web session.', 'stable', 480, 580, 190, 96, 0, 1765000000000, 1765000000000),
  ('cmp-config-source', 'bp-kerpa', 'ctr-client', 'component', 'ConfigSource', 'class', 'TypeScript', 'Reads /config.json so HTML stays value-free.', 'stable', 480, 700, 190, 96, 1, 1765000000000, 1765000000000),
  ('cmp-sqlite-client', 'bp-kerpa', 'ctr-database', 'component', 'SqliteClient', 'class', 'Node.js', 'node:sqlite with WAL and a five-second busy wait.', 'stable', 690, 580, 190, 96, 0, 1765000000000, 1765000000000),
  ('cmp-atlas-ui', 'bp-kerpa', 'ctr-app', 'component', 'Atlas Canvas', 'element', 'TypeScript', 'The Konva graph you are looking at.', 'changing', 900, 580, 190, 96, 0, 1765000000000, 1765000000000),
  ('cmp-session', 'bp-kerpa', 'ctr-app', 'component', 'Session', 'element', 'TypeScript', 'Restores the last scope from local storage.', 'stable', 900, 700, 190, 96, 1, 1765000000000, 1765000000000),
  ('cmp-command-runner', 'bp-kerpa', 'ctr-cli', 'component', 'Command Runner', 'class', 'Node.js', 'Spawns and supervises companion processes.', 'stable', 60, 820, 190, 96, 0, 1765000000000, 1765000000000),
  ('cmp-dev-orchestrator', 'bp-kerpa', 'ctr-cli', 'component', 'Dev Orchestrator', 'class', 'Node.js', 'Builds, watches and proxies one dev session.', 'changing', 60, 940, 190, 96, 1, 1765000000000, 1765000000000),
  ('cmp-service-emitter', 'bp-kerpa', 'ctr-generate', 'component', 'ServiceEmitter', 'class', 'TypeScript', 'Writes one table vertical.', 'stable', 270, 940, 190, 96, 0, 1765000000000, 1765000000000),
  ('cmp-client-emitter', 'bp-kerpa', 'ctr-generate', 'component', 'ClientEmitter', 'class', 'TypeScript', 'Writes the typed table client.', 'stable', 460, 940, 190, 96, 1, 1765000000000, 1765000000000),
  ('cmp-capability-emitter', 'bp-kerpa', 'ctr-generate', 'component', 'CapabilityEmitter', 'class', 'TypeScript', 'Wires domain operations onto the API.', 'changing', 650, 940, 190, 96, 2, 1765000000000, 1765000000000),
  ('cmp-template-compiler', 'bp-kerpa', 'ctr-content-mapper', 'component', 'Template Compiler', 'class', 'TypeScript', 'Turns .template.html into typed builders.', 'stable', 480, 820, 190, 96, 0, 1765000000000, 1765000000000),
  ('cmp-typedoc-fork', 'bp-kerpa', 'ctr-typedoc', 'component', 'Typedoc Fork', 'package', 'TypeScript', 'Generates the reference the app inlines.', 'stable', 690, 700, 190, 96, 0, 1765000000000, 1765000000000),

  ('code-capability-entries', 'bp-kerpa', 'cmp-capability-emitter', 'code', 'CapabilityEntries.ts', 'file', 'TypeScript', 'Resolves method descriptors into RPC names.', 'stable', 650, 1080, 190, 84, 0, 1765000000000, 1765000000000),
  ('code-capability-rpc', 'bp-kerpa', 'cmp-capability-emitter', 'code', 'CapabilityRpcEmitter.ts', 'file', 'TypeScript', 'Emits one RpcTarget per capability.', 'changing', 830, 1080, 190, 84, 1, 1765000000000, 1765000000000),
  ('code-client-paths', 'bp-kerpa', 'cmp-client-emitter', 'code', 'ClientPaths.ts', 'file', 'TypeScript', 'Builds the dotted path for every method.', 'stable', 460, 1080, 190, 84, 0, 1765000000000, 1765000000000),
  ('code-ulid', 'bp-kerpa', 'cmp-table-service', 'code', 'Ulid.ts', 'file', 'TypeScript', 'Sortable ids the planner fills in.', 'stable', 270, 1080, 190, 84, 0, 1765000000000, 1765000000000);

INSERT INTO edges (id, blueprint_id, source_id, target_id, label, kind, created_at) VALUES
  ('edge-app-client', 'bp-kerpa', 'ctr-app', 'ctr-client', 'imports', 'sync', 1765000000000),
  ('edge-client-backend', 'bp-kerpa', 'ctr-client', 'ctr-backend', 'Capn Web', 'http', 1765000000000),
  ('edge-backend-database', 'bp-kerpa', 'ctr-backend', 'ctr-database', 'SQL', 'data', 1765000000000),
  ('edge-backend-core', 'bp-kerpa', 'ctr-backend', 'ctr-core', 'services', 'sync', 1765000000000),
  ('edge-cli-generate', 'bp-kerpa', 'ctr-cli', 'ctr-generate', 'emits', 'sync', 1765000000000),
  ('edge-generate-core', 'bp-kerpa', 'ctr-generate', 'ctr-core', 'reads schema', 'sync', 1765000000000),
  ('edge-mapper-core', 'bp-kerpa', 'ctr-content-mapper', 'ctr-core', 'templates', 'template', 1765000000000),
  ('edge-app-backend', 'bp-kerpa', 'ctr-app', 'ctr-backend', 'typed calls', 'http', 1765000000000),
  ('edge-session-client', 'bp-kerpa', 'cmp-session', 'cmp-routed-session', 'session', 'sync', 1765000000000),
  ('edge-table-sql', 'bp-kerpa', 'cmp-table-service', 'cmp-sql-database', 'queries', 'sync', 1765000000000),
  ('edge-sql-sqlite', 'bp-kerpa', 'cmp-sql-database', 'cmp-sqlite-client', 'driver', 'data', 1765000000000),
  ('edge-capability-client', 'bp-kerpa', 'cmp-capability-emitter', 'cmp-client-emitter', 'contract', 'sync', 1765000000000);

INSERT INTO change_sets (id, blueprint_id, title, summary, author_kind, author, status, created_at, applied_at) VALUES
  ('cs-import', 'bp-kerpa', 'Import repository blueprint', 'Mapped packages and services into four C4 levels.', 'agent', 'scout', 'applied', 1765000000000, 1765000000000),
  ('cs-split', 'bp-kerpa', 'Split Toolchain from Services', 'Promoted the generator into its own system.', 'human', 'you', 'applied', 1765050000000, 1765050000000);

INSERT INTO events (id, blueprint_id, kind, message, actor, created_at) VALUES
  ('ev-1', 'bp-kerpa', 'import', 'Blueprint imported from ~/Code/kerpa', 'scout', 1765000000000),
  ('ev-2', 'bp-kerpa', 'change', 'Split Toolchain from Services', 'you', 1765050000000),
  ('ev-3', 'bp-kerpa', 'agent', 'scout flagged CapabilityEmitter as changing', 'scout', 1765100000000);
