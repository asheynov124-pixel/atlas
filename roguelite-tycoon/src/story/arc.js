// The seven backers' own stories, told at the tea stall, a beat at a time, to people they have come to trust.
import { talks } from './build.js';

const beat = (backer, rows) => talks('dawn', 'arc.' + backer, rows.map(([n, favour, lines]) => [
  String(n), 60 + n, (f) => f.favour[backer] >= favour, lines,
  { once: true, tag: 'arc', after: n > 1 ? `arc.${backer}.${n - 1}` : null },
]));

export const ARCS = [
  // The storm that got away.
  ...beat('brack', [
    [1, 1, [
      ['brack', "There was one storm got away. I don't discuss it."],
      ['brack', "Nine rings across. I held it till my hands smoked."],
      ['crake', "You said seven last time."],
      ['brack', "It's GROWN."],
    ]],
    [2, 2, [
      ['brack', "You want to know how I went deaf? Thunder! Close up! Worth every bit!"],
      ['oriel', "You told me it was the quiet afterwards that did it."],
      ['brack', "WHAT?"],
      ['oriel', "Nothing. Drink your tea."],
    ]],
    [3, 3, [
      ['brack', "Small weather. Here. I'm going to talk quietly. Don't make a thing of it."],
      ['brack', "That storm. I raised it. From a drizzle. Fed it off my own roof."],
      ['brack', "It slept in the gutter. It had a way of going round twice before it settled."],
    ]],
    [4, 4, [
      ['brack', "It wasn't nine rings. It was four. I could have held four in one hand."],
      ['brack', "And for the first time in my life I thought: careful, now. So I let go."],
      ['brack', "That's what careful gets you. I've still got the leash."],
    ]],
    [5, 5, [
      ['narr', "Rain on the boat. Very light. It goes round twice and settles over Brack's end."],
      ['odd', "Roof's leaking on you, you great barn."],
      ['pim', "ONLY on you! What a compliment!"],
      ['narr', "Brack can't hear it. The lightning can. The lightning is wagging."],
      ['brack', "WHAT? What's everybody looking at?"],
    ]],
  ]),
  // The letter in the bottom drawer.
  ...beat('lees', [
    [1, 1, [
      ['lees', "There's a drawer I don't open, dear. Bottom left. It isn't locked."],
      ['hare', "What's in it? I'll give you five to one it's money."],
      ['lees', "A letter. It came three hundred years ago. I'm letting it improve."],
    ]],
    [2, 2, [
      ['tam', "Three hundred years is a considerable time to leave a letter."],
      ['lees', "Everything's better for waiting. Cheese. Grudges. Husbands, once you've got them under a good..."],
      ['narr', "She is asleep. Nobody likes to ask how that ended."],
    ]],
    [3, 3, [
      ['lees', "It was from a man with a boat. He said he had a question to put to me."],
      ['lees', "I thought, well, a good question will keep."],
      ['crake', "And did he?"],
      ['lees', "Oh no, dear. He was only a man. He kept about forty years."],
    ]],
    [4, 4, [
      ['lees', "I opened the drawer. Then I thought, in for a penny, and opened the letter."],
      ['lees', "The ink's gone. Not a word on it. It's very good paper."],
      ['lees', "It was at its best the day it came. Some things are. One ought to check."],
    ]],
    [5, 5, [
      ['lees', "I sold a bottle young tonight. Straight off the pour. Never went near the shelf."],
      ['brack', "WERE YOU ILL?"],
      ['lees', "It was thin and sharp and it tasted of that same afternoon. I had two."],
    ]],
  ]),
  // One birthday between two.
  ...beat('pimodd', [
    [1, 1, [
      ['pim', "Would you tell my brother his half of the coat is dragging?"],
      ['odd', "Tell mine it's dragging because he's shrunk."],
      ['crake', "You are buttoned into the same coat."],
      ['pim', "And yet, by hard work, we don't speak!"],
    ]],
    [2, 2, [
      ['oriel', "When's your birthday? I've got one here with no name on it."],
      ['pim', "Spring! A glorious one! Bunting!"],
      ['odd', "I haven't got one. Ask him why."],
      ['pim', "...Who wants tea? I'm sure I heard somebody want tea."],
    ]],
    [3, 3, [
      ['odd', "He sold it. Our birthday. One day, two owners, and he flogs it."],
      ['odd', "I've been thirty-one for sixty years. Do you know how DULL thirty-one is?"],
      ['pim', "And hasn't he kept well!"],
    ]],
    [4, 4, [
      ['pim', "Between ourselves, and not a word to the other collar."],
      ['pim', "It was a bad winter. He'd gone blue. I sold the one thing we had and I bought a coat."],
      ['pim', "I told him I'd won it at cards. He said it was ugly."],
      ['narr', "Odd, eight inches away, is looking very hard at a button."],
    ]],
    [5, 5, [
      ['odd', "Oi. You."],
      ['narr', "He isn't talking to you. It takes Pim a moment."],
      ['odd', "Happy birthday."],
      ['pim', "But it's not. I sold it."],
      ['odd', "I KNOW you sold it. I'm wearing it. Happy birthday."],
    ]],
  ]),
  // The window that was put back wrong.
  ...beat('crake', [
    [1, 1, [
      ['crake', "I have mended every window in the world. Once each."],
      ['crake', "People were grateful. It went on for years. It was unbearable."],
      ['hare', "So what did you do?"],
      ['crake', "I went round again with a brick."],
    ]],
    [2, 2, [
      ['lees', "There's a pane missing from your cloak, dear. Left shoulder."],
      ['crake', "There is."],
      ['lees', "It must let the cold in."],
      ['crake', "Yes. That one always did."],
    ]],
    [3, 3, [
      ['crake', "A kitchen window. Small. It faced the water. She had stood at it most of a year."],
      ['crake', "A gale took it out. I fitted a new pane. Flat, clear, not one bubble. My best."],
      ['crake', "She looked through it and told me I'd put it back wrong."],
    ]],
    [4, 4, [
      ['crake', "I measured that glass four times. It was perfect. She meant the view."],
      ['crake', "There used to be a boat in it."],
      ['crake', "So I break the others and look inside. In case that is where it goes."],
    ]],
    [5, 5, [
      ['crake', "Someone paid with this tonight. Kitchen glass. Salt on the one side."],
      ['oriel', "Hold it up. There's something in it. Crake, there's a sail."],
      ['narr', "Crake tries it against the gap in the cloak. It fits. Crake takes it off again."],
      ['crake', "No. It's her window. I know the address."],
    ]],
  ]),
  // What Tam left out.
  ...beat('tam', [
    [1, 1, [
      ['tam', "I sold my name first. One soon gets used to 'you there'."],
      ['brack', "What was it?"],
      ['tam', "Short. It suited me. I'd tell you, but it isn't mine to hand round."],
    ]],
    [2, 2, [
      ['tam', "The face went next. A pleasant one. I hear it is doing well."],
      ['hare', "I've SEEN it! On a man who sells eels! He smiles a lot more than you did!"],
      ['tam', "He would. He got it for almost nothing."],
    ]],
    [3, 3, [
      ['tam', "The man who bought my name came by. He has three children. They all have it now."],
      ['tam', "The smallest one shouts it at dogs."],
      ['crake', "Buy it back. You can afford to."],
      ['tam', "I can afford to. You'll notice that I stopped there."],
    ]],
    [4, 4, [
      ['tam', "I did ask him what he'd take for it. He said he would have to talk to his wife."],
      ['tam', "I have never had to talk to anybody. I withdrew the offer."],
      ['oriel', "Were you sorry?"],
      ['tam', "I left that out."],
    ]],
    [5, 5, [
      ['tam', "I never lie. I leave things out. I'd like to put one back."],
      ['tam', "Your grandmother's first night here, she'd lost the path. I had a lantern."],
      ['tam', "She asked me if there was any harm in it. I told her what it paid."],
    ]],
  ]),
  // One memory that is her own.
  ...beat('oriel', [
    [1, 1, [
      ['oriel', "I remember three mothers. One has a wooden leg. I think she's somebody else's."],
      ['lees', "And the other two?"],
      ['oriel', "Both cross with me."],
    ]],
    [2, 2, [
      ['oriel', "How was the wedding? No. That wasn't you. Sorry. It was lovely. There was a fight."],
      ['brack', "That was MY wedding!"],
      ['oriel', "Was it? You were so thin."],
    ]],
    [3, 3, [
      ['oriel', "I went through every spool for one that's mine. I found a girl on a pier with a plum."],
      ['oriel', "I thought, that's me, that's my plum. Then somebody called her Edith."],
      ['crake', "You might be Edith."],
      ['oriel', "I wrote and asked. Edith would like it back."],
    ]],
    [4, 4, [
      ['oriel', "I know what happened now. There wasn't room. So I'd sell one of mine to fit one of theirs."],
      ['oriel', "And each time I thought, well, I'll remember what it was."],
      ['odd', "And do you?"],
      ['oriel', "No."],
    ]],
    [5, 5, [
      ['oriel', "Tell me something. Anybody. I don't want to buy it, I just want to hear it."],
      ['brack', "You dropped a cup yesterday. You swore at it in a sailor's voice."],
      ['hare', "You always take the broken chair and tell us it's the good one."],
      ['oriel', "...That was me? I was there for that?"],
      ['oriel', "Nobody touch it. That one's mine."],
    ]],
  ]),
  // The Moon's runaway husband.
  ...beat('hare', [
    [1, 1, [
      ['hare', "Don't look up. Is she looking? She's looking."],
      ['crake', "She is the Moon. She looks at everyone."],
      ['hare', "She looks at me with her head on one side."],
    ]],
    [2, 2, [
      ['pim', "MARRIED! To the MOON! Oh, tell us everything!"],
      ['hare', "Lovely woman. Out every night."],
      ['odd', "And you walked out on her."],
      ['hare', "I ran. Be fair. I put the work in."],
    ]],
    [3, 3, [
      ['hare', "It was only a bet. I said she couldn't hold the sea back till morning. I gave her evens."],
      ['hare', "She's very proud. So now, once in a long while, she does it again. To make the point."],
      ['brack', "This whole MARKET is your BET?"],
      ['hare', "I've never said that aloud before. Nine to one I regret it."],
    ]],
    [4, 4, [
      ['hare', "I told her I'd be home by dawn. She said, whose dawn?"],
      ['hare', "They don't get one up there. So, strictly, I'm not late."],
      ['lees', "How long is it now, dear?"],
      ['hare', "Nine hundred years. Strictly."],
    ]],
    [5, 5, [
      ['hare', "This, behind my back. She gave it me when I left. I've never dared open it."],
      ['narr', "He unfolds the paper moon. In silver: 'I can see you. I am the Moon. Sit down.'"],
      ['narr', "There is a patch of light on the bench, one hare wide. He sits in it."],
      ['hare', "Nobody say anything. I had forty to one against this."],
    ]],
  ]),
];
