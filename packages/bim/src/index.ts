/** Building models: IFC and GLB in, equipment tags matched to their elements, and the built room out as IFC. */
export type { Building, BuildingElement, LoadOptions, MatchResult, TagMatch } from './types';
export { loadBuilding } from './load';
export { BuildingError } from './load/ifc-read';
export { matchTags } from './match/match';
export { anchorsOf } from './match/anchors';
export { writeIfc } from './write/ifc';
