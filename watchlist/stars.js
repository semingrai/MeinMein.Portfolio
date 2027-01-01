// Twinkling stars like the portfolio's, with the Andromeda constellation drifting through.

const canvas = document.getElementById('stars');
const ctx = canvas.getContext('2d');
// Alpheratz, Delta, Mirach, Almach, then the branch from Mirach: Mu, Nu, 51 Andromedae
const ANDROMEDA = [[0, .30], [.17, .24], [.34, .20], [.56, .05], [.30, .08], [.27, -.02], [.44, -.12]];
const LINES = [[0, 1, 2, 3], [2, 4, 5, 6]];
const between = (a, b) => a + Math.random() * (b - a);
let W, H, stars, andromeda;

function build() {
  W = canvas.width = innerWidth;
  H = canvas.height = innerHeight;
  stars = Array.from({ length: Math.min(200, Math.round(W * H / 6000)) }, () => ({
    x: between(0, W), y: between(0, H), size: between(.8, 2.3),
    light: between(.3, .8), twinkle: between(.005, .025), dx: between(-.15, .15), dy: between(-.1, .1),
  }));
  const scale = between(260, 380), angle = between(0, Math.PI * 2), speed = between(.3, .6);
  andromeda = {
    x: between(0, W * .7), y: between(0, H * .7), dx: Math.cos(angle) * speed, dy: Math.sin(angle) * speed,
    stars: ANDROMEDA.map(([x, y]) => ({ x: x * scale, y: y * scale, size: between(2, 4), light: between(.5, .8), twinkle: between(.008, .028) })),
  };
}

function dot(x, y, size, star) {
  star.light += star.twinkle;
  if (star.light > .9 || star.light < .2) star.twinkle *= -1;
  const glow = ctx.createRadialGradient(x, y, 0, x, y, size * 2.5);
  glow.addColorStop(0, `rgba(255, 255, 255, ${star.light})`);
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, size * 2.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = `rgba(255, 255, 255, ${star.light})`;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, Math.PI * 2);
  ctx.fill();
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  for (const s of stars) {
    s.x = (s.x + s.dx + W) % W;
    s.y = (s.y + s.dy + H) % H;
    dot(s.x, s.y, s.size, s);
  }
  andromeda.x += andromeda.dx;
  andromeda.y += andromeda.dy;
  if (andromeda.x < -100) andromeda.dx = Math.abs(andromeda.dx);
  if (andromeda.x > W) andromeda.dx = -Math.abs(andromeda.dx);
  if (andromeda.y < -50) andromeda.dy = Math.abs(andromeda.dy);
  if (andromeda.y > H) andromeda.dy = -Math.abs(andromeda.dy);
  ctx.strokeStyle = 'rgba(255, 255, 255, .25)';
  for (const line of LINES) {
    ctx.beginPath();
    for (const i of line) ctx.lineTo(andromeda.x + andromeda.stars[i].x, andromeda.y + andromeda.stars[i].y);
    ctx.stroke();
  }
  for (const s of andromeda.stars) dot(andromeda.x + s.x, andromeda.y + s.y, s.size, s);
  if (!still) requestAnimationFrame(draw);
}

const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
build();
draw();
addEventListener('resize', () => {
  if (innerWidth === W && Math.abs(innerHeight - H) < 120) return; // a phone's address bar sliding away
  build();
  if (still) draw();
});
