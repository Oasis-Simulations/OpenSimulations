/** What the person gave us, by name and size, before anything is read. */
export const ONE_LINE_TYPES = ['.json', '.pdf', '.dxf', '.csv', '.png', '.jpg', '.jpeg', '.webp'] as const;
export const BUILDING_TYPES = ['.ifc', '.glb'] as const;
export const PICTURE_TYPES: readonly string[] = ['.png', '.jpg', '.jpeg', '.webp'];

const MB = 1024 * 1024;
const LIMITS: Record<string, number> = {
  '.json': 10 * MB,
  '.csv': 10 * MB,
  '.dxf': 60 * MB,
  '.pdf': 60 * MB,
  '.png': 20 * MB,
  '.jpg': 20 * MB,
  '.jpeg': 20 * MB,
  '.webp': 20 * MB,
  '.ifc': 400 * MB,
  '.glb': 400 * MB,
};

export const extensionOf = (name: string): string => (/\.[a-z0-9]+$/i.exec(name)?.[0] ?? '').toLowerCase();

export type FileKind = 'one-line' | 'building';

export function sortFile(file: { name: string; size: number }): { ok: true; kind: FileKind; ext: string } | { ok: false; error: string } {
  const ext = extensionOf(file.name);
  const kind: FileKind | null = (BUILDING_TYPES as readonly string[]).includes(ext) ? 'building' : (ONE_LINE_TYPES as readonly string[]).includes(ext) ? 'one-line' : null;
  if (ext === '.dwg') return { ok: false, error: `${file.name} is a DWG file. Save it as DXF or PDF in your CAD program and open that.` };
  if (ext === '.rvt') return { ok: false, error: `${file.name} is a Revit file. Export it as IFC and load that.` };
  if (!kind) return { ok: false, error: `${file.name} is not a type this page can read. One-lines: PDF, DXF, CSV, JSON, PNG, JPG, WebP. Building models: IFC, GLB.` };
  if (file.size === 0) return { ok: false, error: `${file.name} is empty.` };
  const limit = LIMITS[ext]!;
  if (file.size > limit)
    return {
      ok: false,
      error: `${file.name} has ${Math.round(file.size / MB)} MB. The limit for this type is ${limit / MB} MB. ${kind === 'building' ? 'Export only the electrical rooms, or only the electrical discipline.' : 'Save only the one-line page as its own file.'}`,
    };
  return { ok: true, kind, ext };
}

/** Hand a file to the browser's download. */
export function download(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** A file name from a document name. */
export function fileBase(name: string): string {
  return (
    name
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_-]+/g, '-')
      .toLowerCase()
      .slice(0, 60) || 'one-line'
  );
}
