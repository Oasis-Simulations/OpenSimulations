/**
 * Textures and finishes, sorted by surface. A material or texture from here is shared by every
 * model that asks for it: never dispose or change one.
 */
export { cached, once, tiled } from './cache';
export { hashRng } from './drawn';
export { onMissingFile, useConcreteFloorTextures, useMetalDetailTextures, useSealedConcreteTextures } from './files';
export * from './finishes';
export * from './floors';
export * from './openings';
export { ansi61, ansi61Dark, coatedMaterial, powderCoatNormalTexture, wearRoughnessTexture } from './paint';
export { applyPerforationLod, applyWorldUv } from './shading';
export * from './walls';
