import manifest from "@/data/comedian-caricatures.json";
import {
  buildCaricatureIndex,
  resolveCaricature,
} from "@/lib/comedian-caricatures.mjs";

export type Caricature = {
  id: string;
  name: string;
  image: { src: string; width: number; height: number };
};

const index = buildCaricatureIndex(manifest);

export function getCaricatureForEvent(event: {
  comedian: string;
  comedianId?: string | null;
}): Caricature | null {
  const entry = resolveCaricature(index, event);
  if (!entry?.image) return null;
  return { id: entry.id, name: entry.name, image: entry.image };
}
