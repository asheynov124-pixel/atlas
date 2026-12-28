/** Ideas for the slot machine. They are made here, so a spin costs nothing. */
export const KINDS = ['bowl', 'leaf', 'hill', 'home', 'note', 'paw', 'jar', 'moon', 'book', 'dice', 'gift', 'run'] as const;
export type Kind = (typeof KINDS)[number];

export const REELS: [{ text: string; kind: Kind }[], { text: string }[], { text: string }[]] = [
  [
    { text: 'A meal planner', kind: 'bowl' },
    { text: 'A plant tracker', kind: 'leaf' },
    { text: 'A hiking guide', kind: 'hill' },
    { text: 'A chore chart', kind: 'home' },
    { text: 'A song book', kind: 'note' },
    { text: 'A pet diary', kind: 'paw' },
    { text: 'A savings jar', kind: 'jar' },
    { text: 'A bedtime timer', kind: 'moon' },
    { text: 'A reading log', kind: 'book' },
    { text: 'A game night picker', kind: 'dice' },
    { text: 'A gift list', kind: 'gift' },
    { text: 'A workout buddy', kind: 'run' },
  ],
  ['for night owls', 'for picky eaters', 'for grandparents', 'for new parents', 'for roommates', 'for big families', 'for forgetful people', 'for total beginners', 'for long-distance friends', 'for busy weeks', 'for rainy days', 'for competitive siblings'].map((text) => ({ text })),
  ['that talks like a pirate', 'with a secret level', 'that hands out trophies', 'that tells bad jokes', 'that settles arguments', 'that fits on one screen', 'that runs a treasure hunt', 'that never nags', 'that keeps a streak', 'that throws confetti', 'that asks one question a day', 'that plans the weekend'].map((text) => ({ text })),
];

export interface Idea {
  text: string;
  kind: Kind;
}
export type Stops = [number, number, number];
export const ideaAt = (at: Stops): Idea => ({ text: `${REELS[0][at[0]].text} ${REELS[1][at[1]].text} ${REELS[2][at[2]].text}`, kind: REELS[0][at[0]].kind });

/** Every reel that isn't held lands somewhere new. */
export const spin = (at: Stops, held: boolean[], random = Math.random): Stops =>
  at.map((was, i) => {
    if (held[i]) return was;
    const n = REELS[i].length;
    return (was + 1 + Math.floor(random() * (n - 1))) % n;
  }) as Stops;

/** What the practice race draws for each kind of idea. */
export const SAMPLE: Record<Kind, { name: string; rows: [string, string, string]; button: string; color: string }> = {
  bowl: { name: 'Dinner Bell', rows: ['Pancakes', 'Taco night', 'Tomato soup'], button: 'Plan my week', color: '#d1495b' },
  leaf: { name: 'Green Thumb', rows: ['Basil', 'Fern', 'Tomatoes'], button: 'Water them all', color: '#2e8b57' },
  hill: { name: 'Trail Buddy', rows: ['Fox Loop', 'Lake Walk', 'Ridge Path'], button: 'Start a hike', color: '#2b7a9b' },
  home: { name: 'Whose Turn', rows: ['Dishes', 'Trash', 'Laundry'], button: 'Pick someone', color: '#c9611a' },
  note: { name: 'Hum Along', rows: ['First verse', 'Chorus', 'Last verse'], button: 'Play it back', color: '#8a3b7c' },
  paw: { name: 'Good Dog', rows: ['Long walk', 'Bath day', 'New trick'], button: 'Add a photo', color: '#a4643a' },
  jar: { name: 'Penny Jar', rows: ['New bike', 'Beach trip', 'Rainy day'], button: 'Add a dollar', color: '#0f8a83' },
  moon: { name: 'Lights Out', rows: ['Bath', 'Story', 'Lights off'], button: 'Start bedtime', color: '#3f4b8c' },
  book: { name: 'Page Turner', rows: ['Chapter 4', 'Up next', 'Finished'], button: 'Log 10 pages', color: '#7a4b2a' },
  dice: { name: 'Game Night', rows: ['Card games', 'Board games', 'Charades'], button: 'Pick for us', color: '#b3273f' },
  gift: { name: 'Good Giver', rows: ['Grandma', 'Best friend', 'Teacher'], button: 'Add an idea', color: '#b0417e' },
  run: { name: 'Move It', rows: ['Stretch', 'Squats', 'Cool down'], button: 'Start moving', color: '#1f7f86' },
};

/** What the two pretend racers "think" in a practice race: five stages, two lines each. */
export function practiceLines(kind: Kind, car: 0 | 1): [string, string][] {
  const { rows, button } = SAMPLE[kind];
  return car
    ? [
        ['Three screens are plenty. Keep it simple.', 'The button matters most. It goes at the bottom.'],
        ['Rounded shapes, one strong color.', 'Big enough for a thumb.'],
        [`Now the list: ${rows.join(', ')}.`, `“${button}” works now.`],
        ['What if the list is empty? Trying that.', 'Tapping everything twice.'],
        ['The last row hid behind the button. Moving it.', 'Last look, then done.'],
      ]
    : [
        ['What should people see first? The list, I think.', 'I’ll plan the list, then the button.'],
        ['Picture on top, name right under it.', 'Plain rows. Easy to read.'],
        [`Adding ${rows[0]}, then ${rows[1]}.`, `Wiring up “${button}”.`],
        ['Checking it on a small phone.', 'Closing and reopening it. Did it remember?'],
        ['A long name got cut off. Fixing that.', 'One more check of every button.'],
      ];
}
