-- The Atlas domain: a repository drawn as a C4 model.
--
-- Four levels are stored on one tree. `parent_id` is the drill-down edge; a
-- container belongs to a system, a component to a container, and a code node to
-- a component. Positions are world coordinates on the shared canvas so a human
-- and an agent move the same node.

CREATE TABLE blueprints (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  root_path TEXT NOT NULL DEFAULT '',
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE TABLE nodes (
  id TEXT PRIMARY KEY,
  blueprint_id TEXT NOT NULL REFERENCES blueprints(id) ON DELETE CASCADE,
  parent_id TEXT REFERENCES nodes(id) ON DELETE SET NULL,
  level TEXT NOT NULL CHECK (level IN ('system', 'container', 'component', 'code')),
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'service',
  technology TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'stable' CHECK (status IN ('stable', 'planned', 'changing', 'deprecated')),
  x REAL NOT NULL DEFAULT 0,
  y REAL NOT NULL DEFAULT 0,
  width REAL NOT NULL DEFAULT 220,
  height REAL NOT NULL DEFAULT 104,
  sort INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE INDEX nodes_by_blueprint ON nodes (blueprint_id);
CREATE INDEX nodes_by_parent ON nodes (parent_id);
CREATE INDEX nodes_by_level ON nodes (blueprint_id, level);

CREATE TABLE edges (
  id TEXT PRIMARY KEY,
  blueprint_id TEXT NOT NULL REFERENCES blueprints(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
  label TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'sync' CHECK (kind IN ('sync', 'async', 'http', 'data', 'template')),
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX edges_by_blueprint ON edges (blueprint_id);

-- A change set is the only write path for the graph. Human drags and agent
-- edits both land here, so the activity feed is the same for both authors.
CREATE TABLE change_sets (
  id TEXT PRIMARY KEY,
  blueprint_id TEXT NOT NULL REFERENCES blueprints(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  author_kind TEXT NOT NULL DEFAULT 'human' CHECK (author_kind IN ('human', 'agent')),
  author TEXT NOT NULL DEFAULT 'you',
  status TEXT NOT NULL DEFAULT 'applied' CHECK (status IN ('draft', 'applied', 'rejected')),
  created_at INTEGER NOT NULL,
  applied_at INTEGER
) STRICT;

CREATE INDEX change_sets_by_blueprint ON change_sets (blueprint_id, created_at);

CREATE TABLE intents (
  id TEXT PRIMARY KEY,
  change_set_id TEXT NOT NULL REFERENCES change_sets(id) ON DELETE CASCADE,
  node_id TEXT,
  action TEXT NOT NULL CHECK (action IN ('create', 'modify', 'tombstone', 'verify')),
  target_name TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}',
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX intents_by_change_set ON intents (change_set_id);

CREATE TABLE events (
  id TEXT PRIMARY KEY,
  blueprint_id TEXT NOT NULL REFERENCES blueprints(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  actor TEXT NOT NULL DEFAULT 'system',
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX events_by_blueprint ON events (blueprint_id, created_at);
