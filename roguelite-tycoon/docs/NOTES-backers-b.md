# Notes from backers-b (Pim and Odd, Oriel)
- `pimodd.h` is 740, not 620 (the coat has to be absurdly long). Anyone aligning the TOP of a backer (src/ui/draft.js uses `620 * f.s`) should use `(backer.h || 620) * f.s`, or the hats poke out above.
- Extra fields, same meaning as Brack: `right` (how far the art runs past the origin), `speech` and `wide` (calm red area for words, relative to the origin).
- `talk`: a number 0..1 opens the jaw by that much; `true` lets them chatter by themselves. For pimodd also `'pim'` or `'odd'` to say who is speaking; otherwise they take turns.
