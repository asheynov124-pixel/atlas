// Meridian, THE LAND-GRABBER. A timetable of management styles over seven key days, bent every day by thirteen readings of the city.
// policy core: x = (KN time knots + NF reactions) * 16 numbers
var KN = 7, NF = 13, KT = [0, 5, 10, 16, 26, 42, 60];
function feats(o) {
  var f = [], c = function (v, a) { return v > a ? a : v < -a ? -a : v; }, d, b;
  f.push(c((o[163] - o[164]) * 10, 1.5));          // income lead
  f.push(c((o[167] - o[168]) * 3, 1.5));           // plots lead
  f.push(o[169] - 0.5);                            // districts I lead
  f.push(o[170] - 0.5);                            // districts he leads
  f.push(c((o[161] - o[163]) * 6, 2));             // cash per income
  f.push(c((o[162] - o[164]) * 6, 2));             // his
  var em = 0, tm = 0, un = 0, th = 0, mt = 0, tw = 0;
  for (d = 0; d < 8; d++) { b = d * 20; em += o[b + 16]; tm += o[b + 5] * o[b]; un += o[b + 6]; th += o[b + 7]; tw += o[b + 15]; }
  f.push(em / 4 - 1);                              // free land
  f.push(c(tm / (o[167] * 4 + 0.05) * 2, 1.5));    // my trouble
  f.push(c(th * 3, 1.5));                          // mine at risk
  f.push(c(tw * 3, 1.5));                          // his at risk
  f.push(c((o[183] - 0.5) * 4, 1.5));              // money lead
  f.push(c(o[163] * 2 - 1, 1.5));                  // absolute wealth
  f.push(o[169] > 0.86 ? 1 : o[170] > 0.7 ? -1 : 0); // closing in / alarm
  return f;
}
function policy(x) {
  return { act: function (o) {
    var t = o[160] * 60, i, k = 0, j, f = feats(o), v = [];
    if (t > 60) t = 60;
    while (k < KN - 2 && t >= KT[k + 1]) k++;
    var w = (t - KT[k]) / (KT[k + 1] - KT[k]);
    for (i = 0; i < 16; i++) {
      var s = x[k * 16 + i] * (1 - w) + x[(k + 1) * 16 + i] * w;
      for (j = 0; j < NF; j++) s += f[j] * x[(KN + j) * 16 + i];
      v.push(s > 1 ? 1 : s < -1 ? -1 : s);
    }
    return v;
  } };
}

var X = [0,0.2,0,0,0,0,0,0,0,0.6,-1,0.1,0.3,0.3,1,0.6,0,0.2,0,0,0,0,0,0,0,0.6,-1,0.1,0.3,0.3,1,0.6,0,0.2,0,0,0,0,0,0,0,0.6,-1,0.1,0.3,0.3,1,0.6,0,0.2,0,0,0,0,0,0,0,-0.1,-1,-0.6,0.3,0.3,1,0.6,0,0.2,0,0,0,0,0,0,0,-0.1,-1,-0.6,0.3,0.3,1,0.6,0,0.2,0,0,0,0,0,0,0,-0.1,-1,-0.6,0.3,0.3,1,0.6,0,0.2,0,0,0,0,0,0,0,-0.1,-1,-0.6,0.3,0.3,1,0.6,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0];
function createBot(info) { return policy(X); }
