import type { DevicePortProto, LinkedPortsFormat, PlacedEntity } from '../types/ss14.ts';

export type PortLinkPair = [string, string]; // [sourcePortId, sinkPortId]

/**
 * Parse a single port link pair from either SS14 YAML format:
 * - Current upstream object format: `{ source: "DoorStatus", sink: "Close" }`
 * - Legacy tuple/array format: `["DoorStatus", "Close"]`
 */
export function parsePortLinkPair(raw: unknown): PortLinkPair | null {
  if (Array.isArray(raw) && raw.length >= 2 && typeof raw[0] === 'string' && typeof raw[1] === 'string') {
    return [raw[0], raw[1]];
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const obj = raw as Record<string, unknown>;
    if (typeof obj.source === 'string' && typeof obj.sink === 'string') {
      return [obj.source, obj.sink];
    }
  }
  return null;
}

/**
 * Detect whether an entity's `DeviceLinkSource.linkedPorts` uses `'object'` (`{ source, sink }`)
 * or `'tuple'` (`[source, sink]`) entries, or `null` if it has no parsable links yet.
 */
export function detectEntityLinkedPortsFormat(ent: PlacedEntity): LinkedPortsFormat | null {
  const comp = ent.rawComponents?.find((c) => c?.type === 'DeviceLinkSource');
  const raw = comp?.linkedPorts;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  for (const pairs of Object.values(raw)) {
    if (!Array.isArray(pairs)) continue;
    for (const pair of pairs) {
      if (pair && typeof pair === 'object' && !Array.isArray(pair)) {
        const obj = pair as Record<string, unknown>;
        if (typeof obj.source === 'string' && typeof obj.sink === 'string') return 'object';
      }
      if (Array.isArray(pair) && pair.length >= 2 && typeof pair[0] === 'string' && typeof pair[1] === 'string') {
        return 'tuple';
      }
    }
  }
  return null;
}

/**
 * Serialize a normalized `linkedPorts` map into the requested SS14 YAML representation.
 */
export function serializeLinkedPortsMap(
  map: Record<string, PortLinkPair[]>,
  format: LinkedPortsFormat
): Record<string, Array<{ source: string; sink: string } | PortLinkPair>> {
  const out: Record<string, Array<{ source: string; sink: string } | PortLinkPair>> = {};
  for (const [sinkUidStr, pairs] of Object.entries(map)) {
    if (pairs.length === 0) continue;
    out[sinkUidStr] =
      format === 'object' ? pairs.map(([source, sink]) => ({ source, sink })) : pairs.map(([s, k]) => [s, k]);
  }
  return out;
}

/**
 * Extract the DeviceLinkSource.linkedPorts map from an entity's rawComponents.
 * Supports both `{ source, sink }` object entries and `[source, sink]` tuple entries.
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
      const parsed = parsePortLinkPair(pair);
      if (parsed) valid.push(parsed);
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
 * Preserves the entity's existing format (object vs tuple) or falls back to `preferredFormat` / `'object'`.
 * Removes `DeviceLinkSource` override when `linkedPorts` becomes empty (only if created solely for links).
 */
function withLinkedPorts(
  ent: PlacedEntity,
  nextMap: Record<string, PortLinkPair[]>,
  preferredFormat?: LinkedPortsFormat
): PlacedEntity {
  const format = detectEntityLinkedPortsFormat(ent) ?? preferredFormat ?? 'object';
  const comps = ent.rawComponents ? ent.rawComponents.map((c) => ({ ...c })) : [];
  const idx = comps.findIndex((c) => c?.type === 'DeviceLinkSource');
  const hasEntries = Object.keys(nextMap).length > 0;

  if (idx >= 0) {
    if (hasEntries) {
      comps[idx] = { ...comps[idx], linkedPorts: serializeLinkedPortsMap(nextMap, format) };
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
    comps.push({ type: 'DeviceLinkSource', linkedPorts: serializeLinkedPortsMap(nextMap, format) });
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
  sinkPort: string,
  preferredFormat?: LinkedPortsFormat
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
    source: withLinkedPorts(sourceEnt, map, preferredFormat),
    added,
  };
}

/**
 * Clear ALL radio links from `sourceEnt` to `sinkEnt`.
 */
export function clearEntityLinks(
  sourceEnt: PlacedEntity,
  sinkEnt: PlacedEntity,
  preferredFormat?: LinkedPortsFormat
): PlacedEntity {
  const map = getRawLinkedPorts(sourceEnt);
  const key = String(sinkEnt.uid);
  if (!(key in map)) return sourceEnt;
  delete map[key];
  return withLinkedPorts(sourceEnt, map, preferredFormat);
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
  defaults: PortLinkPair[],
  preferredFormat?: LinkedPortsFormat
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
  return withLinkedPorts(sourceEnt, map, preferredFormat);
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
