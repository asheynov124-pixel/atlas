// Crew stories: what people say, and when they say it. A speaker is a number: world times ten, plus their place in it.
const Tales = (C => {
  // One hello each, told when they are hired. A plain string is the person hired; [n, text] is somebody else.
  const HELLO = {
    pops: ['First day on the job', 'Boss! I sold an ice pop! To a customer! On purpose!', [3, 'You sold it to me, Pip.'], 'And you came BACK. That’s called a regular.'],
    cards: ['Wish you were here', 'I read every postcard before I sell it. Someone should.', 'They’re blank, of course. The suspense is terrible.'],
    bikes: ['Brakes are extra', 'All bikes checked and ready, boss.', [0, 'Mine only turns left.'], 'It’s an island. You’ll get there.'],
    tacos: ['The secret sauce', 'People ask what’s in the sauce. I say: love.', [2, 'It’s mostly lime.'], 'I love lime, Rusty.'],
    bumper: ['Please do not bump', 'New safety sign on the Bumper Boats: “Please do not bump.”', [1, 'And how is that going?'], 'We’ve had some very polite collisions.'],
    surf: ['Lesson one', 'Lesson one: the sea is your friend.', 'Lesson two: your friend is enormous and not paying attention.'],
    arcade: ['High score', 'I’ve held the high score on every machine since the pier opened.', [4, 'Isn’t that because you have the keys?'], 'I have the keys because I’m GOOD, Buster.'],
    hotel: ['A proper welcome', 'Welcome to the Grand Hotel. The pillows have pillows.', [3, 'And the towels?'], 'The towels have a waiting list.'],
    ferry: ['All aboard', 'Ferry leaves at nine sharp!', [7, 'It is quarter past.'], 'Nine sharp-ISH. The sea doesn’t own a watch.'],
    power: ['Free electricity', 'I’ve worked out how to run the whole coast on the tide.', 'It comes in, it goes out, and it has never once asked for a day off.', [0, 'Can we do that with me?'], 'You’d need to be saltier.'],
    bubble: ['Open for bubbles', 'Welcome to the Bubble Bar! We serve bubbles.', [12, 'We’re on the sea floor. Bubbles are free.'], 'Ah, but mine come with a STRAW.'],
    kelp: ['Slow and steady', 'Kelp grows two feet a day. I’ve named every foot.', 'That one’s Gerald. That one’s also Gerald. It’s been a long season.'],
    sub: ['Where to?', 'Sub Taxi! Where to?', [10, 'Up.'], 'I only do along.'],
    clam: ['Priority post', 'Every letter goes in a clam. Completely secure.', [12, 'And how do people open it?'], 'They ask nicely. Some of them wait years.'],
    eel: ['A shocking interview', 'I shook hands with all the eels on my first day.', [11, 'Why is your hair like that?'], 'I shook hands with all the eels on my first day.'],
    reef: ['Five starfish', 'We’re officially a five-starfish resort!', [13, 'Five stars?'], 'No. Five starfish. They checked in on Monday and they won’t leave.'],
    whale: ['Quiet, please', 'Silence, everyone. The whales are about to sing.', [14, 'When do they finish?'], 'Thursday.'],
    wreck: ['Mind your step', 'Welcome to the Wreck Museum. Everything here is original, including me.', [15, 'You’re a ghost?'], 'I prefer “long-serving staff”.'],
    pearl: ['A safe deposit', 'Your savings are perfectly safe. Each one is guarded by an oyster.', [17, 'Do oysters bite?'], 'No. But they never, ever forget.'],
    vent: ['Turn it down', 'The forge runs at four hundred degrees. I wear a cardigan.', [10, 'Doesn’t it burn?'], 'It’s a very good cardigan.'],
    kite: ['Hold on tight', 'Kites! Kites for sale!', [21, 'Where’s the shop?'], 'It was here a second ago. We used a very big kite as the sign.'],
    wash: ['Whiter than white', 'I wash clouds. White ones, grey ones, the occasional sheep.', [20, 'Sheep?'], 'From below, it’s an easy mistake.'],
    gull: ['On its way', 'PARCEL.', [21, 'Lovely! Is that a bite out of it?'], 'DELIVERY FEE.'],
    balloon: ['Up, up and away', 'My tours last one hour, dear. Or until we find the ground.', [20, 'Which is usually first?'], 'The sandwiches.'],
    rain: ['Vintage weather', 'This bottle is a light drizzle, from a Tuesday in spring.', [23, 'It tastes like water.'], 'You’ve got a wonderful nose for it.'],
    bolt: ['Same place twice', 'They say lightning never strikes the same place twice.', 'So I gave it a map, a schedule and a small bonus.'],
    ship: ['Dress for dinner', 'Aboard my airship, one dresses for dinner!', [22, 'NO TROUSERS.'], '...One makes exceptions for birds.'],
    star: ['Lights on', 'I look after the stars. Mostly dusting.', [24, 'What happens when one falls?'], 'I say “make a wish” very loudly, and fetch the ladder.'],
    coco: ['A tough nut', 'Every coconut is opened by hand!', [31, 'What happened to your hand?'], 'Every coconut is opened by FOOT!'],
    zip: ['Look down', 'The trick to the zipline is to never look down.', [30, 'What’s down?'], 'I couldn’t tell you.'],
    spring: ['Just right', 'The water’s perfect. Not too hot, not too cold.', [33, 'It’s boiling.'], 'I said it’s perfect. I didn’t say it’s for swimming.'],
    grill: ['How would you like it?', 'On my grill you may have it well done.', [32, 'Or?'], 'That is the menu.'],
    pots: ['One careful owner', 'I make every pot from fresh volcanic ash.', [31, 'This one’s cracked.'], 'It’s called character. It costs double.'],
    cable: ['Going up', 'Cable car’s running smoothly, boss!', [34, 'We’ve been hanging here for an hour.'], 'Smoothly!'],
    gems: ['A real gem', 'Found a ruby the size of my head!', [35, 'That’s your lamp, Ruby.'], 'Found a LAMP the size of my head!'],
    glass: ['Handle with care', 'One breath too many and it’s ruined. That is glass.', [34, 'Achoo!'], 'And THAT is now a modern sculpture.'],
    dragon: ['Seat belts', 'The dragon is completely tame.', [35, 'It ate my sandwich.'], 'Tamely.'],
    heart: ['Rumble', 'Mm. Hello. I look after the middle.', [38, 'The middle of what?'], 'Mm. All of it.', 'Do any of you know... a person who sells postcards?'],
  };
  const w = (S, i) => S.worlds[i] || { open: false, own: [0], crew: [], resets: 0, life: 0 }, crew = (S, i) => w(S, i).crew.filter(Boolean).length, full = (S, i) => w(S, i).crew.length && w(S, i).crew.every(Boolean), low = (S, i) => Math.min(...w(S, i).own);
  // Bigger scenes. The postcards run through them all, in this order.
  const BIG = [
    ['meet', 0, 'The first staff meeting', 'Hire three people on The Shore', S => crew(S, 0) >= 3, [[0, 'I call this meeting to order! First item: snacks.'], [1, 'Second item. This came for me today, and I don’t know anyone who’d send it.'], [2, 'It’s a postcard. The edges are burnt.'], [1, 'It says: “Dear Odette. Your shop looks nice from here. Yours, R.”'], [0, 'From where?'], [1, 'That’s the thing. There’s no stamp. And it’s still warm.']]],
    ['boost', 0, 'Double time', 'Use the free 2× boost', S => S.boost > 0, [[4, 'Why is everyone running?'], [5, 'The boss pressed the button.'], [4, 'What does the button do?'], [5, 'No idea, but I’ve taught nine lessons since breakfast and I only had two students.']]],
    ['s25', 0, 'A lot of carts', 'Own 25 of everything on The Shore', S => low(S, 0) >= 25, [[8, 'Twenty-five ferries, boss. In one harbour.'], [7, 'And twenty-five Grand Hotels. I have to ask which one I’m in.'], [8, 'We’ve stopped needing the sea. You can walk across.']]],
    ['sfull', 0, 'Everybody’s here', 'Hire the full crew on The Shore', S => full(S, 0), [[9, 'That’s ten of us. I’ve drawn a chart.'], [3, 'I’ve made tacos.'], [9, 'Everyone went to the tacos.'], [1, 'Another card came. “Dear Odette. So many lights now. It must be nice to have company. R.”'], [3, 'That’s a lonely sort of letter. Next time, we write back.']]],
    ['ssell', 0, 'Back to one cart', 'Sell up on The Shore', S => w(S, 0).resets > 0, [[0, 'You sold EVERYTHING?'], [7, 'The investors were very persuasive. One of them had a tiny dog.'], [0, 'So it’s just me and one cart again.'], [7, 'And several hundred people cheering you on.'], [0, '...Hi, everyone. It’s two flavours. We’re out of one.']]],
    ['wear', 0, 'Looking sharp', 'Wear an outfit', S => !!S.wear, [[7, 'May I say, boss, that is a remarkable outfit.'], [6, 'Does it actually help?'], [7, 'Profits are up. I’ve ordered one for the hotel.'], [6, 'For the staff?'], [7, 'For the hotel.']]],
    ['mult', 0, 'Bigger, forever', 'Buy bigger profits in the pearl shop', S => S.mult > 0, [[1, 'The boss spent pearls on “bigger profits, forever”.'], [2, 'How long’s forever?'], [1, 'It said on the box. “Forever. Batteries not included.”']]],
    ['fair', 0, 'Festival!', 'Earn some money at a festival', S => S.worlds[C.FEST] && S.worlds[C.FEST].life > 50 || S.prize > 0 || S.keeps > 0, [[0, 'There’s a festival on, and the boss is AT it!'], [3, 'Good. Everyone needs a weekend.'], [0, 'When’s ours?'], [3, 'You eat ice pops for a living, Pip.'], [0, 'It’s called quality control.']]],
    ['dopen', 1, 'Special delivery', 'Hire Shelly Stamp', S => S.worlds[1] && S.worlds[1].crew[3], [[13, 'Boss, I’ve a card for an Odette, on the surface. It came up through a crack in the floor.'], [12, 'Through the FLOOR?'], [13, '“Dear Odette. Do fish write back? They never write to me. R.”'], [12, 'I’ll take it up myself. Off the meter.'], [13, 'You said you only do along.'], [12, 'Special occasion.']]],
    ['dfull', 1, 'The whale verdict', 'Hire the full crew on The Deep', S => full(S, 1), [[16, 'I have asked the whales about these postcards. They hear everything.'], [18, 'And?'], [16, 'They hear a hum, far off, under the rock. Very low. Slightly out of tune.'], [19, 'I hear it too, at the vents. I thought it was my cardigan.']]],
    ['dsell', 1, 'Under new management', 'Sell up on The Deep', S => w(S, 1).resets > 0, [[17, 'Sold again! That’s the fourth time I’ve come with the furniture.'], [15, 'Do you mind?'], [17, 'Not at all. This lot brought cushions.']]],
    ['kopen', 2, 'Hot feathers', 'Hire Beaky', S => S.worlds[2] && S.worlds[2].crew[2], [[22, 'POST. ODETTE.'], [21, 'Beaky, your tail’s smoking.'], [22, 'COLLECTED FROM MOUNTAIN. MOUNTAIN IS HOT. MOUNTAIN SAID PLEASE.'], [21, 'The mountain SAID please?'], [22, 'VERY POLITE MOUNTAIN.']]],
    ['kfull', 2, 'From up here', 'Hire the full crew on The Sky', S => full(S, 2), [[27, 'I turned the big telescope around. There’s an island out there with a light in the middle.'], [23, 'Is it a harbour, dear?'], [27, 'It’s a volcano. And there’s someone waving.'], [26, 'Then we wave back! Hard to port! All hands, WAVE!']]],
    ['ksell', 2, 'What goes up', 'Sell up on The Sky', S => w(S, 2).resets > 0, [[24, 'We’ve sold the sky.'], [25, 'All of it?'], [24, 'They kept asking where it ended. I just said “that’s the good part”.']]],
    ['vopen', 3, 'Nobody ever visits', 'Hire three people on The Volcano', S => crew(S, 3) >= 3, [[30, 'Funny thing about this island. There’s a mailbox.'], [32, 'So?'], [30, 'It’s at the top of the crater. It’s full of postcards nobody’s picked up, all to the same person.'], [31, 'Who lives up there?'], [30, 'Down there, I think. The cards are all signed R.']]],
    ['boom', 3, 'Was that you?', 'Set off an eruption', S => S.hot > 0, [[33, 'Magnificent! Dinner for six hundred, cooked in one minute!'], [34, 'My pots! They’re... actually, they’re finished. That’s perfect.'], [35, 'The cable car went to the moon and back.'], [33, 'And the mountain said something after. Did you hear? It said “pardon me”.']]],
    ['vfull', 3, 'Yours, R.', 'Hire the full crew on The Volcano', S => full(S, 3), [[39, 'Mm. So. It’s me. I’m R.'], [1, 'You’re Rumble? You wrote all of these?'], [39, 'I could see your little shop from the top. It had its light on. I thought: someone there likes letters.'], [1, 'Why didn’t you ever send your address?'], [39, 'It says “volcano”. People get funny about it.'], [1, 'Well. I brought a chair, and four hundred postcards. Shall we start on the replies?']]],
    ['vsell', 3, 'It grows back', 'Sell up on The Volcano', S => w(S, 3).resets > 0, [[37, 'We sold the volcano, and it simply made another business.'], [36, 'It does that. You should see it with rocks.']]],
    ['end', 0, 'Wish you were here', 'Have a full crew in all four worlds at once', S => [0, 1, 2, 3].every(i => full(S, i)), [[1, 'Today’s post. One card. No burns on it at all.'], [0, 'Read it! Read it!'], [1, '“Dear everyone. Company came. The kettle is always on. I am the kettle. Yours, Rumble.”'], [3, 'I’m not crying. It’s the lime.'], [0, 'So... same time tomorrow, boss?']]],
  ];
  const LIST = []; C.WORLDS.slice(0, C.FEST).forEach((q, wi) => {
    for (const [id, a, name, how, when, lines] of BIG) if (a === wi && id !== 'end') LIST.push({ id: '+' + id, wi, name, how, when, lines, gold: 3 });
    q.biz.forEach((b, i) => { const [name, ...L] = HELLO[b.id]; LIST.push({ id: b.id, wi, i, name, how: 'Hire ' + b.who, when: S => !!(S.worlds[wi] && S.worlds[wi].crew[i]), lines: L.map(x => typeof x === 'string' ? [wi * 10 + i, x] : x), gold: 1 }) });
  });
  { const [id, wi, name, how, when, lines] = BIG[BIG.length - 1]; LIST.push({ id: '+' + id, wi, name, how, when, lines, gold: 10 }) }
  const find = id => LIST.find(t => t.id === id), who = n => C.WORLDS[Math.floor(n / 10)].biz[n % 10].who;
  /** Unlock whatever has been earned. A story stays unlocked after selling up. S.tales: 1 is waiting, 2 is read. */
  function unlock(S) { const out = LIST.filter(t => !S.tales[t.id] && t.when(S)); for (const t of out) S.tales[t.id] = 1; return out }
  /** Finish a story. The first time pays its pearls. */
  function finish(S, id) { const t = find(id); if (!t || S.tales[id] !== 1) return 0; S.tales[id] = 2; S.gold += t.gold; return t.gold }
  const waiting = S => LIST.filter(t => S.tales[t.id] === 1);
  return { LIST, find, who, unlock, finish, waiting };
})(typeof Core !== 'undefined' ? Core : require('./core.js'));
if (typeof module !== 'undefined') module.exports = Tales;
