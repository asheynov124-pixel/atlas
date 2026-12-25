cd "$(dirname "$0")"; python3 - <<'P'
import glob
js='\n'.join(open(f).read() for f in ['1_core.js','2_plan.js','3_build.js','4_ground.js','5_live.js','6_hud.js','7_main.js'])
open('../index.html','w').write(open('shell.html').read().replace('/*JS*/',js))
P
