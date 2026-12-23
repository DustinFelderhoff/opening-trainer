import aliases from "../../content/london/id-aliases.json";

/** Old London tree node id -> current tree node id (generated at promotion). */
export const LONDON_NODE_ALIASES: Record<string, string> = aliases;

export function resolveLondonNodeId(nodeId: string): string {
  return LONDON_NODE_ALIASES[nodeId] ?? nodeId;
}
