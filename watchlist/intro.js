// Opening: the top 5 covers slam onto a pile from 5 up to 1,
// then deal themselves out into their places on the page.
// Any click, key or scroll skips it.

const wait = ms => new Promise(r => setTimeout(r, ms));
const TILT = [-3, 6, -8, 5, -11]; // one per rank, number 1 lies nearly straight

export async function playIntro(covers) {
  if (!covers.length || document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const slots = [...document.querySelectorAll('.top-card .poster')];
  const stage = document.createElement('div');
  stage.className = 'intro';
  stage.setAttribute('aria-hidden', 'true');
  const flood = Object.assign(document.createElement('div'), { className: 'intro-flood' });
  const number = Object.assign(document.createElement('div'), { className: 'intro-number' });
  stage.append(flood, number);
  const cards = covers.map(({ cover }, i) => {
    const img = Object.assign(new Image(), { src: cover, alt: '', className: 'intro-card' });
    img.style.zIndex = covers.length - i;
    stage.append(img);
    return img;
  });

  document.body.append(stage);
  document.body.classList.add('intro-on');

  let over = false; // set once skipped or finished, so run() stops touching the page
  let skip;
  const skipped = new Promise(r => { skip = r; });
  const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'];
  events.forEach(e => addEventListener(e, skip, { passive: true }));

  async function run() {
    await Promise.race([Promise.allSettled([...cards.map(c => c.decode()), document.fonts.ready]), wait(1500)]);

    for (let i = covers.length - 1; i >= 0; i--) {
      if (over) return;
      const last = i === 0;
      const rest = `translate(-50%, -50%) rotate(${TILT[i]}deg)`;
      number.textContent = i + 1;
      flood.style.background = covers[i].color;
      flood.animate([{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(75% at 50% 50%)' }], { duration: 320, easing: 'ease-out' });
      number.animate([{ transform: 'translate(-50%, -50%) scale(1.25)', opacity: 0 }, { transform: 'translate(-50%, -50%)', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.9,.3,1)' });
      cards[i].style.opacity = 1;
      cards[i].style.transform = rest;
      await cards[i].animate([
        { transform: `translate(-50%, -50%) rotate(${TILT[i] * 3}deg) scale(2.3)`, opacity: 0 },
        { transform: `${rest} scale(.96)`, opacity: 1, offset: 0.75 },
        { transform: rest, opacity: 1 },
      ], { duration: last ? 420 : 290, easing: 'cubic-bezier(.5,0,.8,.6)' }).finished;
      await wait(last ? 480 : 90);
    }

    if (over) return;

    // Uncover the page and send each card to its slot.
    const clear = { duration: 450, easing: 'ease-out', fill: 'forwards' };
    stage.classList.add('dealing');
    flood.animate([{ opacity: 1 }, { opacity: 0 }], clear);
    number.animate([{ opacity: 1 }, { opacity: 0 }], { ...clear, duration: 200 });
    document.body.classList.add('intro-dealing');
    await Promise.all(cards.map((card, i) => {
      const to = slots[i].getBoundingClientRect();
      const x = to.left + to.width / 2 - innerWidth / 2;
      const y = to.top + to.height / 2 - innerHeight / 2;
      return card.animate([
        { transform: `translate(-50%, -50%) rotate(${TILT[i]}deg)` },
        { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(${to.width / card.offsetWidth})` },
      ], { duration: 720, delay: (covers.length - 1 - i) * 70, easing: 'cubic-bezier(.6,0,.1,1)', fill: 'forwards' }).finished;
    }));
  }

  // The timeout is a safety net, so the page can never stay covered.
  await Promise.race([run().catch(console.error), skipped, wait(8000)]);
  over = true;
  events.forEach(e => removeEventListener(e, skip));
  document.body.classList.remove('intro-on', 'intro-dealing');
  stage.remove();
}
