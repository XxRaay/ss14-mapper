import type { EntityProto, PlacedEntity } from '../types/ss14.ts';

/**
 * SS14 department accent colors for access groups.
 */
export const ACCESS_GROUP_COLORS: Record<string, string> = {
  Command: '#3a72b8',
  Security: '#c43e3e',
  Medical: '#2ea6b5',
  Engineering: '#e6a819',
  Research: '#9c52d4',
  Science: '#9c52d4',
  Cargo: '#c28546',
  Service: '#55ad45',
  Silicon: '#4fa8a0',
  Syndicate: '#a82222',
  CentralCommand: '#3d9970',
  AllAccess: '#ffd966',
};

export function getAccessGroupColor(groupId: string): string {
  return ACCESS_GROUP_COLORS[groupId] ?? '#7c85a6';
}

export function normalizeAccessMatrix(raw: unknown): string[][] {
  if (!Array.isArray(raw)) return [];
  const out: string[][] = [];
  for (const group of raw) {
    if (!Array.isArray(group)) continue;
    const tags = Array.from(new Set(group.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)));
    if (tags.length > 0) out.push(tags);
  }
  return out;
}

/**
 * Does this entity have an `AccessReader` component (either overridden or inherited)?
 */
export function entityHasAccessReader(ent: PlacedEntity, proto?: EntityProto | null): boolean {
  if (ent.missingComponents?.includes('AccessReader')) return false;
  if (ent.rawComponents?.some((c) => c?.type === 'AccessReader')) return true;
  return Boolean(proto?.hasAccessReader);
}

/**
 * Whether the entity currently carries a map-level `AccessReader` override.
 */
export function entityHasAccessOverride(ent: PlacedEntity): boolean {
  return Boolean(ent.rawComponents?.some((c) => c?.type === 'AccessReader'));
}

/**
 * Read the effective `AccessReader.access` matrix (outer array = OR, inner array = AND).
 */
export function getEntityAccessGroups(ent: PlacedEntity, proto?: EntityProto | null): string[][] {
  if (ent.missingComponents?.includes('AccessReader')) return [];
  const override = ent.rawComponents?.find((c) => c?.type === 'AccessReader');
  if (override && 'access' in override) {
    return normalizeAccessMatrix(override.access);
  }
  return proto?.defaultAccess ? proto.defaultAccess.map((g) => [...g]) : [];
}

/**
 * Immutably write `AccessReader.access` into `ent.rawComponents`.
 * When the prototype delegates access to a `ContainerFill` board (`accessProviderContainer`,
 * e.g. `board` on SS14 airlocks), sets `containerAccessProvider: null` so SS14 actually uses
 * the overridden `access` list in game instead of the default board!
 * Removes `AccessReader` from `missingComponents` if it was previously removed.
 */
export function setEntityAccessGroups(
  ent: PlacedEntity,
  groups: string[][],
  proto?: EntityProto | null
): PlacedEntity {
  const clean = normalizeAccessMatrix(groups);
  const comps = ent.rawComponents ? ent.rawComponents.map((c) => ({ ...c })) : [];
  const idx = comps.findIndex((c) => c?.type === 'AccessReader');
  const nextComp: Record<string, any> =
    idx >= 0 ? { ...comps[idx], access: clean } : { type: 'AccessReader', access: clean };
  if (proto?.accessProviderContainer) {
    nextComp.containerAccessProvider = null;
  }
  if (idx >= 0) comps[idx] = nextComp;
  else comps.push(nextComp);

  const nextMissing = ent.missingComponents?.filter((m) => m !== 'AccessReader');
  return {
    ...ent,
    rawComponents: comps,
    missingComponents: nextMissing && nextMissing.length > 0 ? nextMissing : undefined,
  };
}

/**
 * Remove the map-level `AccessReader` override so the entity reverts to its prototype default.
 */
export function resetEntityAccessOverride(ent: PlacedEntity): PlacedEntity {
  if (!ent.rawComponents) return ent;
  const next = ent.rawComponents.filter((c) => c?.type !== 'AccessReader');
  return {
    ...ent,
    rawComponents: next.length > 0 ? next : undefined,
  };
}

/**
 * Toggle a single access tag inside the specified OR-group (creating the group if empty).
 */
export function toggleAccessInGroup(groups: string[][], groupIdx: number, tag: string): string[][] {
  const copy = groups.map((g) => [...g]);
  while (copy.length <= groupIdx) copy.push([]);
  const g = copy[groupIdx];
  const idx = g.indexOf(tag);
  if (idx >= 0) g.splice(idx, 1);
  else g.push(tag);
  return copy.filter((grp) => grp.length > 0);
}

/**
 * Compact human-readable label for canvas overlays & badges.
 */
export function formatAccessSummary(groups: string[][]): string {
  if (groups.length === 0) return 'OPEN';
  return groups.map((g) => g.join('+')).join(' | ');
}

/**
 * Collect all unique access tags mentioned in `groups`.
 */
export function flattenAccessTags(groups: string[][]): string[] {
  const set = new Set<string>();
  for (const g of groups) for (const t of g) set.add(t);
  return Array.from(set);
}
