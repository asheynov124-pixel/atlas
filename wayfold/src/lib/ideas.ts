import type { AgentId } from "./crew";

// Things to ask, for the front page. Each is a whole request with its blanks in square brackets, so a press
// leaves you one or two words to fill in.

export type Kind = AgentId | "three" | "trip";
export type Idea = { for: Kind; title: string; text: string; when?: "morning" | "day" | "evening" | "weekend" };

export const IDEAS: Idea[] = [
  { for: "voss", title: "Is it worth the money?", text: "Is [thing] worth the money? Find what owners say after a year, what breaks first, and what to buy instead." },
  { for: "voss", title: "Settle an argument", text: "Settle this: [the claim]. Give me the best evidence on both sides, then tell me who’s right.", when: "evening" },
  { for: "voss", title: "What did I miss?", text: "What has changed with [topic] in the last 30 days? Only what matters, with dates.", when: "morning" },
  { for: "voss", title: "Before I go", text: "I’m going to [place] in [month]. What needs booking now, what will be closed, and what do locals skip?" },

  { for: "chassis", title: "Dinner, decided", text: "Build a dinner picker for two. We each add ideas and get one veto, then it picks from what’s left.", when: "evening" },
  { for: "chassis", title: "Who owes whom", text: "Build an app that splits what a group spends on [trip or event] and settles it in the fewest payments.", when: "weekend" },
  { for: "chassis", title: "Quiz me until it sticks", text: "Build a quiz that teaches me [subject] and keeps bringing back what I get wrong." },
  { for: "chassis", title: "Count me down", text: "Build a countdown to [event] on [date], with a packing list I can tick off." },

  { for: "quill", title: "The email I’m avoiding", text: "Write the email I’ve been putting off. It’s to [who], about [what]. Kind, short, and no groveling.", when: "morning" },
  { for: "quill", title: "Cut it in half", text: "Cut this to half its length without losing anything that matters:\n\n[paste it here]", when: "day" },
  { for: "quill", title: "A warm no", text: "Write a warm no to [the request]. Don’t leave the door open." },
  { for: "quill", title: "A two-minute toast", text: "Write a two-minute toast for [name]. One story to use: [the story].", when: "weekend" },

  { for: "vee", title: "Five first lines", text: "Give me five first lines for a post about [topic]. Make each a different kind of hook, and tell me which you’d use." },
  { for: "vee", title: "One idea, three places", text: "Turn this into a LinkedIn post, an Instagram caption and a 20-second script:\n\n[your idea]" },
  { for: "vee", title: "Answer a harsh comment", text: "Someone commented: [the comment]. Write a reply that’s calm, funny and hard to argue with." },

  { for: "milo", title: "Talk me out of it", text: "I’m about to [the plan]. Talk me out of it, then tell me honestly whether I should still do it." },
  { for: "milo", title: "What am I not asking?", text: "Here’s my situation: [what’s going on]. What’s the question I should be asking and haven’t?", when: "evening" },
  { for: "milo", title: "Is this a good offer?", text: "I’ve been offered this: [the offer]. What’s missing, what’s normal, and what should I push for?", when: "day" },

  { for: "pip", title: "Empty my head", text: "Here’s everything on my mind: [write it all down]. Sort it into today, this week and never.", when: "morning" },
  { for: "pip", title: "Work back from the date", text: "[Thing] is due on [date]. Work backwards and give me a day-by-day plan with slack in it.", when: "day" },
  { for: "pip", title: "Set up tomorrow", text: "Tomorrow I have to [what’s on]. Put it in an order that works, and tell me what to get ready tonight.", when: "evening" },

  { for: "blip", title: "Dinner from what’s here", text: "I have [what’s in the kitchen]. Dinner in 20 minutes, one pan.", when: "evening" },
  { for: "blip", title: "Explain it twice", text: "Explain [topic] twice: once as if I’m ten, and once as if I’ll be tested on it tomorrow." },
  { for: "blip", title: "Before I call someone", text: "My [thing] is [what it’s doing]. What can I safely try before I pay someone?", when: "weekend" },

  { for: "three", title: "Three honest answers", text: "Should I [the decision]? Here’s what matters to me: [what matters]." },
  { for: "three", title: "Pick the better one", text: "[This] or [that]? I need to choose by [when]." },

  { for: "trip", title: "Learn it by Friday", text: "Research [subject], write me a one-page guide, then build a quiz that checks I know it.", when: "day" },
  { for: "trip", title: "Plan the whole weekend", text: "Plan a weekend in [place] for [how many] under [budget]. Check what’s open, and build me a page for my phone.", when: "weekend" },
];

export const SHOWN = 4;

/** Which of them suit this moment. */
function fits(i: Idea, now: Date): boolean {
  const h = now.getHours();
  const weekend = [0, 6].includes(now.getDay()) || (now.getDay() === 5 && h >= 12);
  return i.when === "weekend" ? weekend : i.when === (h >= 5 && h < 11 ? "morning" : h >= 11 && h < 17 ? "day" : "evening");
}

/**
 * Four to show: for the kind of help you picked, or a mix of different kinds that suits the time of day.
 * They change from one day to the next, and `turn` counts the times you asked for others.
 */
export function ideasFor(kind: Kind | undefined, turn: number, now = new Date()): Idea[] {
  if (kind) return IDEAS.filter((i) => i.for === kind);
  const day = Math.floor((now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000);
  // Those for this moment come first, then the ones for any time. Never the ones for another moment.
  const pool = [...IDEAS.filter((i) => fits(i, now)), ...IDEAS.filter((i) => !i.when)];
  const from = ((day + turn) * SHOWN) % pool.length;
  const out: Idea[] = [];
  for (const i of [...pool.slice(from), ...pool.slice(0, from)]) if (out.length < SHOWN && !out.some((x) => x.for === i.for)) out.push(i);
  return out;
}

/** What the message box asks for, once you've picked a kind of help. */
export const ASKS: Record<Kind, string> = {
  voss: "What should I look into?",
  chassis: "Describe the app you want",
  quill: "What are we writing?",
  vee: "What’s the post about?",
  milo: "What’s the plan?",
  pip: "What needs sorting out?",
  blip: "Ask anything",
  three: "What should all three answer?",
  trip: "What’s the job?",
};

const PASTE = "[paste it here]";

/** Where the first blank that's still to fill in is, in words that began as `idea`. Brackets of your own are left alone. */
export function blankIn(text: string, idea: string): [number, number] | undefined {
  for (const m of text.matchAll(/\[[^\]]+\]/g)) if (idea.includes(m[0])) return [m.index, m.index + m[0].length];
}

/** An idea that asks you to paste something, once you've attached it instead. */
export const attached = (text: string) => text.replace(PASTE, "").trim();

/** What to send next, once an answer is there: short things people ask for all the time. */
export const NEXT: Record<AgentId, string[]> = {
  voss: ["Give me the short version", "What would change your mind?", "Find a second source"],
  chassis: ["Suggest three improvements", "Make it look better", "Make the buttons bigger"],
  quill: ["Make it shorter", "Make it warmer", "Try a bolder version"],
  vee: ["Make the hook stronger", "Make it shorter", "Try another angle"],
  milo: ["What’s the strongest case against?", "What should I do first?", "How sure are you?"],
  pip: ["What can I drop?", "Make it a checklist", "Do the hardest one first"],
  blip: ["Explain it more simply", "Give me an example", "Tell me more"],
};
