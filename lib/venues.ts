import manifest from "@/data/venue-artwork.json";
import {
  buildVenueIndex,
  resolveVenue,
  venueArtworkVariant,
} from "@/lib/venue-artwork.mjs";

export type VenueCoverData = {
  id: string | null;
  name: string;
  comuna: string;
  image: { src: string; width: number; height: number } | null;
  variant: { palette: number; micOnLeft: boolean };
};

const index = buildVenueIndex(manifest);

export function getVenueCover(venue: {
  name: string;
  comuna: string;
}): VenueCoverData {
  const entry = resolveVenue(index, venue);
  return {
    id: entry?.id ?? null,
    name: venue.name,
    comuna: venue.comuna,
    image: entry?.image ?? null,
    variant: venueArtworkVariant(
      entry?.id ?? `${venue.name} ${venue.comuna}`,
      entry ? manifest.venues.indexOf(entry) : null,
    ),
  };
}
