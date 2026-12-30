import type { DevicePortProto, PlacedEntity } from '../types/ss14.ts';

export type PortLinkPair = [string, string]; // [sourcePortId, sinkPortId]

/**
 * Extract the DeviceLinkSource.linkedPorts map from an entity's rawComponents.
 * Keys are target sink entity UIDs (as decimal strings).
 */
export function getRawLinkedPorts(ent: PlacedEntity): Record<string, PortLinkPair[]> {
  const comp = ent.rawComponents?.find((c) => c?.type === 'DeviceLinkSource');
  const raw = comp?.linkedPorts;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, PortLinkPair[]> = {};
  for (const [sinkUidStr, pairs] of Object.entries(raw)) {
    if (!Array.isArray(pairs)) continue;
    const valid: PortLinkPair[] = [];
    for (const pair of pairs) {
      if (Array.isArray(pair) && pair.length >= 2 && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
        valid.push([pair[0], pair[1]]);
      }
    }
    if (valid.length > 0) out[sinkUidStr] = valid;
  }
  return out;
}

/**
 * Read all `[sourcePortId, sinkPortId]` links between `sourceEnt` and `sinkEnt`.
 */
export function getEntityLinkedPairs(sourceEnt: PlacedEntity, sinkEnt: PlacedEntity): PortLinkPair[] {
  const map = getRawLinkedPorts(sourceEnt);
  return map[String(sinkEnt.uid)] ? map[String(sinkEnt.uid)].map(([a, b]) => [a, b]) : [];
}

/**
 * Immutably write updated `linkedPorts` into an entity's `rawComponents`.
 * Removes `DeviceLinkSource` override when `linkedPorts` becomes empty (only if created solely for links).
 */
function withLinkedPorts(ent: PlacedEntity, nextMap: Record<string, PortLinkPair[]>): PlacedEntity {
  const comps = ent.rawComponents ? ent.rawComponents.map((c) => ({ ...c })) : [];
  const idx = comps.findIndex((c) => c?.type === 'DeviceLinkSource');
  const hasEntries = Object.keys(nextMap).length > 0;

  if (idx >= 0) {
    if (hasEntries) {
      comps[idx] = { ...comps[idx], linkedPorts: nextMap };
    } else {
      const rest = { ...comps[idx] };
      delete rest.linkedPorts;
      if (Object.keys(rest).length <= 1) {
        comps.splice(idx, 1);
      } else {
        comps[idx] = rest;
      }
    }
  } else if (hasEntries) {
    comps.push({ type: 'DeviceLinkSource', linkedPorts: nextMap });
  }

  return {
    ...ent,
    rawComponents: comps.length > 0 ? comps : undefined,
  };
}

/**
 * Ensure `sinkEnt` carries `DeviceLinkSink` only if not already present (clean SS14 YAML).
 */
export function ensureSinkComponent(sinkEnt: PlacedEntity): PlacedEntity {
  const has = sinkEnt.rawComponents?.some((c) => c?.type === 'DeviceLinkSink');
  if (has) return sinkEnt;
  return {
    ...sinkEnt,
    rawComponents: [...(sinkEnt.rawComponents ?? []), { type: 'DeviceLinkSink' }],
  };
}

/**
 * Toggle a single `[sourcePort, sinkPort]` radio link between `sourceEnt` and `sinkEnt`.
 */
export function toggleEntityLink(
  sourceEnt: PlacedEntity,
  sinkEnt: PlacedEntity,
  sourcePort: string,
  sinkPort: string
): { source: PlacedEntity; added: boolean } {
  const map = getRawLinkedPorts(sourceEnt);
  const key = String(sinkEnt.uid);
  const current = map[key] ? [...map[key]] : [];
  const existingIdx = current.findIndex(([s, k]) => s === sourcePort && k === sinkPort);
  let added = false;

  if (existingIdx >= 0) {
    current.splice(existingIdx, 1);
  } else {
    current.push([sourcePort, sinkPort]);
    added = true;
  }

  if (current.length > 0) map[key] = current;
  else delete map[key];

  return {
    source: withLinkedPorts(sourceEnt, map),
    added,
  };
}

/**
 * Clear ALL radio links from `sourceEnt` to `sinkEnt`.
 */
export function clearEntityLinks(sourceEnt: PlacedEntity, sinkEnt: PlacedEntity): PlacedEntity {
  const map = getRawLinkedPorts(sourceEnt);
  const key = String(sinkEnt.uid);
  if (!(key in map)) return sourceEnt;
  delete map[key];
  return withLinkedPorts(sourceEnt, map);
}

/**
 * Compute all default link pairs matching SS14 `SourcePortPrototype.DefaultLinks`.
 */
export function computeDefaultLinkPairs(
  sourcePorts: string[],
  sinkPorts: string[],
  sourcePortProtos: Map<string, DevicePortProto>
): PortLinkPair[] {
  const sinkSet = new Set(sinkPorts);
  const pairs: PortLinkPair[] = [];
  const seen = new Set<string>();

  for (const srcId of sourcePorts) {
    const proto = sourcePortProtos.get(srcId);
    if (!proto?.defaultLinks) continue;
    for (const targetSink of proto.defaultLinks) {
      if (!sinkSet.has(targetSink)) continue;
      const pk = `${srcId}->${targetSink}`;
      if (seen.has(pk)) continue;
      seen.add(pk);
      pairs.push([srcId, targetSink]);
    }
  }
  return pairs;
}

/**
 * Apply all default links from `sourceEnt` to `sinkEnt` (exact SS14 `LinkDefaults` button).
 */
export function applyDefaultLinks(
  sourceEnt: PlacedEntity,
  sinkEnt: PlacedEntity,
  defaults: PortLinkPair[]
): PlacedEntity {
  if (defaults.length === 0) return sourceEnt;
  const map = getRawLinkedPorts(sourceEnt);
  const key = String(sinkEnt.uid);
  const current = map[key] ? [...map[key]] : [];
  for (const [src, sink] of defaults) {
    if (!current.some(([a, b]) => a === src && b === sink)) {
      current.push([src, sink]);
    }
  }
  map[key] = current;
  return withLinkedPorts(sourceEnt, map);
}

/**
 * Collect every resolved radio link inside a grid (for drawing cyan wire overlays on canvas).
 */
export function collectAllLinksForGrid(
  entities: PlacedEntity[]
): Array<{ source: PlacedEntity; sink: PlacedEntity; pairs: PortLinkPair[] }> {
  const byUid = new Map<number, PlacedEntity>();
  for (let i = 0; i < entities.length; i++) byUid.set(entities[i].uid, entities[i]);

  const out: Array<{ source: PlacedEntity; sink: PlacedEntity; pairs: PortLinkPair[] }> = [];
  for (let i = 0; i < entities.length; i++) {
    const src = entities[i];
    const map = getRawLinkedPorts(src);
    for (const [sinkUidStr, pairs] of Object.entries(map)) {
      const sink = byUid.get(Number(sinkUidStr));
      if (!sink || pairs.length === 0) continue;
      out.push({ source: src, sink, pairs });
    }
  }
  return out;
}

/**
 * Format an SS14-style Network Configurator hex device address for the Net#Link ™ footer.
 */
export function formatDeviceAddress(ent: PlacedEntity): string {
  const dn = ent.rawComponents?.find((c) => c?.type === 'DeviceNetwork');
  if (typeof dn?.address === 'string' && dn.address.trim()) return dn.address;
  // Deterministic 8-char uppercase hex mimicking SS14 DeviceNetworkSystem
  const hash = (((ent.uid * 2654435761) >>> 0) ^ 0x51a710f5) >>> 0;
  return hash.toString(16).toUpperCase().padStart(8, '0');
}
