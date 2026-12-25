# Notes from backers-b (Pim and Odd, Oriel)
- `pimodd.h` is 740 and `oriel.h` is 710, not 620 (long coat; long neck). Anyone aligning the TOP of a backer (src/ui/draft.js uses `620 * f.s`) should use `(backer.h || 620) * f.s`, or hats and spools poke out above.
- Extra fields, same meaning as Brack: `right` (how far the art runs past the origin; 380 for both), `speech` and `wide` (calm red area for words, relative to the origin). On wide screens put the origin 100 to 200 units left of the right edge: more of the red, the showbills and the memory tags appear.
- `talk`: a number 0..1 opens the jaw by that much; `true` lets them chatter by themselves. For pimodd also `'pim'` or `'odd'` to say who is speaking; otherwise they take turns every 1.1 s.
- Both figures move on 2s and keep their last drawn frame (one offscreen canvas per module), so draw one instance per screen frame. `bust(c, mood)` is 200x200 and `drawSmall(c, mood)` is 100x100, both from the top left, like Brack.
- `layer: 'front'` draws nothing: neither of them reaches in front of the glass.
