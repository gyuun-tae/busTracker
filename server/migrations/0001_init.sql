-- tracked routes (one row per provider route)
CREATE TABLE routes (
  id TEXT PRIMARY KEY,               -- "<regionId>:<providerRouteId>"
  region_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  provider_route_id TEXT NOT NULL,
  route_no TEXT NOT NULL,
  start_stop TEXT,
  end_stop TEXT,
  first_time TEXT,
  last_time TEXT,
  interval_min INTEGER,
  turn_ord INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  synced_at INTEGER
);
CREATE INDEX idx_routes_region ON routes(region_id, route_no);

-- ordered stops of each route
CREATE TABLE route_stops (
  route_id TEXT NOT NULL,
  ord INTEGER NOT NULL,
  stop_id TEXT NOT NULL,
  name TEXT NOT NULL,
  ars_id TEXT,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  PRIMARY KEY (route_id, ord)
);
CREATE INDEX idx_stops_stop ON route_stops(stop_id);
CREATE INDEX idx_stops_name ON route_stops(name);

-- live tracker state per route (JSON, rewritten each poll)
CREATE TABLE route_state (
  route_id TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- punctuality history: one row per finished trip  ← the "빨랐는지 늦었는지" DB
CREATE TABLE trips (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  route_id TEXT NOT NULL,
  vehicle_no TEXT NOT NULL,
  start_ts INTEGER NOT NULL,
  end_ts INTEGER NOT NULL,
  day_type TEXT NOT NULL,
  start_hour INTEGER NOT NULL,
  start_ord INTEGER NOT NULL,
  n_segs INTEGER NOT NULL,
  actual_sec INTEGER NOT NULL,
  baseline_sec INTEGER NOT NULL,
  nominal_sec INTEGER NOT NULL,
  deviation_sec INTEGER NOT NULL,
  pace_ratio REAL NOT NULL,
  label TEXT NOT NULL,               -- early | ontime | late
  predicted_label TEXT,              -- what the model predicted before the trip (for evaluation)
  features TEXT NOT NULL,            -- model features at trip start (JSON)
  segs TEXT NOT NULL                 -- [[ord, durSec, endTs], ...]
);
CREATE INDEX idx_trips_route ON trips(route_id, start_ts);
CREATE INDEX idx_trips_vehicle ON trips(vehicle_no, start_ts);

-- small JSON documents: profile:<routeId>, model:<routeId>, meta
CREATE TABLE blobs (
  key TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

-- API calls per KST day and operation (quota tracking)
CREATE TABLE usage (
  day TEXT NOT NULL,
  op TEXT NOT NULL,
  calls INTEGER NOT NULL,
  PRIMARY KEY (day, op)
);
