export type CatalogGame = {
  title: string;
  platform: "ps5" | "ps4";
  genre: string;
};

export const CATALOG: CatalogGame[] = [
  { title: "Astro Bot", platform: "ps5", genre: "Platformer" },
  { title: "Marvel's Spider-Man 2", platform: "ps5", genre: "Action" },
  { title: "God of War Ragnarök", platform: "ps5", genre: "Action" },
  { title: "Horizon Forbidden West", platform: "ps5", genre: "Action RPG" },
  { title: "Final Fantasy VII Rebirth", platform: "ps5", genre: "RPG" },
  { title: "Final Fantasy XVI", platform: "ps5", genre: "RPG" },
  { title: "Elden Ring", platform: "ps5", genre: "Action RPG" },
  { title: "Helldivers 2", platform: "ps5", genre: "Shooter" },
  { title: "Stellar Blade", platform: "ps5", genre: "Action" },
  { title: "Returnal", platform: "ps5", genre: "Shooter" },
  { title: "Gran Turismo 7", platform: "ps5", genre: "Racing" },
  { title: "Ratchet & Clank: Rift Apart", platform: "ps5", genre: "Platformer" },
  { title: "Demon's Souls", platform: "ps5", genre: "Action RPG" },
  { title: "Ghost of Tsushima Director's Cut", platform: "ps5", genre: "Action" },
  { title: "The Last of Us Part I", platform: "ps5", genre: "Action" },
  { title: "The Last of Us Part II Remastered", platform: "ps5", genre: "Action" },
  { title: "Baldur's Gate 3", platform: "ps5", genre: "RPG" },
  { title: "Black Myth: Wukong", platform: "ps5", genre: "Action RPG" },
  { title: "Metaphor: ReFantazio", platform: "ps5", genre: "RPG" },
  { title: "Silent Hill 2", platform: "ps5", genre: "Horror" },
  { title: "Indiana Jones and the Great Circle", platform: "ps5", genre: "Adventure" },
  { title: "Monster Hunter Wilds", platform: "ps5", genre: "Action RPG" },
  { title: "Death Stranding 2: On The Beach", platform: "ps5", genre: "Adventure" },
  { title: "Ghost of Yōtei", platform: "ps5", genre: "Action" },
  { title: "Clair Obscur: Expedition 33", platform: "ps5", genre: "RPG" },
  { title: "Kingdom Come: Deliverance II", platform: "ps5", genre: "RPG" },
  { title: "Split Fiction", platform: "ps5", genre: "Adventure" },
  { title: "DOOM: The Dark Ages", platform: "ps5", genre: "Shooter" },
  { title: "Assassin's Creed Shadows", platform: "ps5", genre: "Action" },
  { title: "Rise of the Ronin", platform: "ps5", genre: "Action" },
  { title: "Bloodborne", platform: "ps4", genre: "Action RPG" },
  { title: "Red Dead Redemption 2", platform: "ps4", genre: "Action" },
];

export function searchCatalog(query: string, limit = 8): CatalogGame[] {
  const q = query.trim().toLowerCase();
  if (q === "") return CATALOG.slice(0, limit);
  return CATALOG.filter(
    (game) => game.title.toLowerCase().includes(q) || game.genre.toLowerCase().includes(q),
  ).slice(0, limit);
}

export function coverHue(title: string): number {
  let hash = 0;
  for (let i = 0; i < title.length; i += 1) hash = (hash * 31 + title.charCodeAt(i)) >>> 0;
  return hash % 360;
}

export function coverInitials(title: string): string {
  const parts = title
    .replace(/[^A-Za-z0-9 ]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return "PS";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
