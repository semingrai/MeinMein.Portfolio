// The first screen's background: the Andromeda galaxy, turning slowly.
// The disc is painted once, face on, then tilted and turned on every frame.

const canvas = document.getElementById('galaxy');
const ctx = canvas.getContext('2d');
const SIZE = 1500, R = SIZE / 2;
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const bell = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

function makeCanvas(paint) {
  const c = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
  const g = c.getContext('2d');
  g.translate(R, R);
  paint(g);
  return c;
}

function glow(g, x, y, r, rgb, alpha) {
  const fill = g.createRadialGradient(x, y, 0, x, y, r);
  fill.addColorStop(0, `rgba(${rgb}, ${alpha})`);
  fill.addColorStop(.45, `rgba(${rgb}, ${alpha * .35})`);
  fill.addColorStop(1, `rgba(${rgb}, 0)`);
  g.fillStyle = fill;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

// Two long arms, wound tightly like Andromeda's
const onArm = (t, arm, spread) => {
  const r = R * (.14 + .8 * t);
  const a = arm * Math.PI + Math.log(r / R * 9) * 3.3 + bell() * spread;
  return [Math.cos(a) * r, Math.sin(a) * r, r / R];
};

const disc = makeCanvas(g => {
  g.globalCompositeOperation = 'lighter';
  glow(g, 0, 0, R * .98, '120, 130, 190', .2);
  glow(g, 0, 0, R * .55, '255, 214, 170', .3);
  for (let i = 0; i < 1500; i++) { // soft clouds of light
    const [x, y, far] = onArm(Math.random() ** .8, i % 2, .5);
    glow(g, x, y, 22 + Math.random() * 62, far < .36 ? '255, 205, 160' : Math.random() < .12 ? '255, 130, 160' : '125, 160, 255', .055 * (1.15 - far));
  }
  g.globalCompositeOperation = 'source-over';
  for (let i = 0; i < 900; i++) { // dark dust along the inside of each arm
    const [x, y, far] = onArm(Math.random(), i % 2 + .24, .16);
    glow(g, x, y, 12 + Math.random() * 34, '14, 8, 10', .2 * (1.1 - far));
  }
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 15000; i++) { // single stars
    const [x, y, far] = onArm(Math.random() ** .75, i % 2, i % 3 ? .55 : 1.7);
    g.fillStyle = `rgba(${far < .34 ? '255, 226, 190' : '205, 220, 255'}, ${Math.random() * .75 * (1.2 - far)})`;
    const s = Math.random() < .03 ? 2.6 : .7 + Math.random();
    g.fillRect(x, y, s, s * 2.2); // taller, because the tilt squashes them
  }
});

const core = makeCanvas(g => {
  g.globalCompositeOperation = 'lighter';
  glow(g, 0, 0, R * .5, '255, 205, 150', .5);
  glow(g, 0, 0, R * .2, '255, 232, 200', .85);
  glow(g, 0, 0, R * .07, '255, 252, 240', 1);
});

let W, H, turn = 0;
function size() {
  W = canvas.width = canvas.offsetWidth;
  H = canvas.height = canvas.offsetHeight;
}

function draw() {
  if (scrollY < H) {
    const scale = Math.max(W * 1.15, 900) / SIZE;
    ctx.clearRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W * (W < 700 ? .84 : .47), H * (W < 700 ? .02 : .1)); // the core sits in the open space beside the title
    ctx.rotate(-.42);
    ctx.scale(scale, scale * .36);
    ctx.save();
    ctx.rotate(turn);
    ctx.drawImage(disc, -R, -R);
    ctx.restore();
    ctx.scale(.62, 1.1);
    ctx.drawImage(core, -R, -R);
    ctx.restore();
  }
  turn -= .0006;
  if (!still) requestAnimationFrame(draw);
}

size();
draw();
addEventListener('resize', () => {
  if (canvas.offsetWidth === W && Math.abs(canvas.offsetHeight - H) < 120) return;
  size();
  if (still) draw();
});
