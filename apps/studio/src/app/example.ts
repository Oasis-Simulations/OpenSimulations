/** The one-line in the help: ten lines, with what a first try needs and nothing else. */
export const EXAMPLE = `{ "schema": "open-line-3d/1", "id": "my-shop", "name": "My shop",
  "assemblies": [{ "id": "DP1", "kind": "panelboard", "rating": { "v": 480, "a": 400 } }],
  "nodes": [
    { "id": "UTILITY", "type": "utility", "rating": { "v": 480 } },
    { "id": "DP1-MAIN", "type": "breaker", "in": "DP1", "role": "main", "rating": { "a": 400 } },
    { "id": "DP1-BUS", "type": "bus", "in": "DP1", "rating": { "a": 400 } },
    { "id": "DP1-1", "type": "breaker", "in": "DP1", "role": "feeder", "rating": { "a": 100 } },
    { "id": "PUMP-1", "type": "load", "load": "pump", "rating": { "kw": 30 } }],
  "edges": [{ "from": "UTILITY", "to": "DP1-MAIN" }, { "from": "DP1-MAIN", "to": "DP1-BUS" },
    { "from": "DP1-BUS", "to": "DP1-1" }, { "from": "DP1-1", "to": "PUMP-1" }] }`;
