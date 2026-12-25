# Notes from backers-c (Crake, the Hare)
- `draw(c, t, { mood, talk, gust, say })`. Origin bottom right, faces left, box 420 x 620, nothing needed to the right of the origin (`right: 0`).
- `say` (0..1, default 0) clears the calm area behind the backer's words. Ease it to 1 BEFORE printing text in the exported `speech` box ({x,y,w,h,col,by}, relative to the origin, like Brack's). Crake slides up a black shop pane; the Hare's trousers lose their pinstripe and he tucks the paper moon out of sight. If you print speech elsewhere (draft, sky), leave `say` out.
- The Hare's ears are bent against y = -620. Put that edge exactly at the top of the screen (or of the panel) or the joke is lost.
- `drawSmall(c, mood)` fits 100 x 100, `bust(c, mood)` fits and clips to 200 x 200, both from the top left.
- Call `bake(design scale * device pixels)` when `kit.gen` or the scale changes; unbaked modules bake themselves at 2.
- Crake claps on `pleased` and `laugh`: use `laugh` on a cracked bottle, that is the character.
