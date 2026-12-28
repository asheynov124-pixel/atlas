# Trailer

34 seconds, 1080 x 1920, drawn from the game's own `art.js`. Work in a scratch folder with these four files copied beside each other and `render.cjs` pointed at `art.js`.

1. `record.cjs <index.html>` films the real game; join its clips and cut them into `gp/0001.jpg` onward at 30 a second
2. `render.cjs full 0 1` draws all 1020 frames into `out/` (or `full 0 4` to `full 3 4` side by side)
3. `audio.py` writes the music and sounds to `a.wav`
4. Join `out/%04d.jpg` at 30 a second with `a.wav` using ffmpeg
