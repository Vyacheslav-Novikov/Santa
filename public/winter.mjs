const FLIGHT_PAUSE = 13_000;
const FIRST_FLIGHT_DELAY = 2_200;
const GIFT_COLORS = ['red', 'cream', 'green', 'red', 'cream'];

export function startWinter() {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 850px)');
  const snow = document.querySelector('.snow');
  const sky = document.querySelector('.flight-sky');
  const sleigh = sky.querySelector('.sleigh');
  let timer;
  let flying = false;

  function updateSnow() {
    snow.replaceChildren();
    if (motion.matches) return;
    const flakes = document.createDocumentFragment();
    const count = compact.matches ? 42 : 68;
    for (let index = 0; index < count; index++) {
      const flake = document.createElement('span');
      flake.className = 'flake';
      flake.textContent = '❄︎';
      const time = 7 + Math.random() * 10;
      flake.style.setProperty('--x', Math.random() * 100 + '%');
      flake.style.setProperty('--size', 4.5 + Math.random() * 4 + 'px');
      flake.style.setProperty('--time', time + 's');
      flake.style.setProperty('--delay', -time * Math.random() + 's');
      flake.style.setProperty('--drift', -60 + Math.random() * 120 + 'px');
      flake.style.setProperty('--brightness', .30 + Math.random() * .55);
      flakes.append(flake);
    }
    snow.append(flakes);
  }

  function scheduleFlight(delay) {
    clearTimeout(timer);
    if (!flying && !motion.matches && !document.hidden) timer = setTimeout(fly, delay);
  }

  function dropGift(color, index, point, delay) {
    const gift = document.createElement('span');
    gift.className = 'falling-gift gift-' + color;
    gift.style.left = point.x + 'px';
    gift.style.top = point.y + 'px';
    gift.style.setProperty('--gift-size', 10 + (index % 3) * 2 + 'px');
    sky.append(gift);
    const fall = (compact.matches ? 66 : 94) + (index % 3) * 12;
    const turn = index % 2 === 0 ? 1 : -1;
    const animation = gift.animate([
      { transform: 'translate(-50%, -50%) rotate(0deg)', opacity: 0, offset: 0 },
      { transform: `translate(calc(-50% - 8px), calc(-50% - 8px)) rotate(${20 * turn}deg)`, opacity: 1, offset: .23 },
      { transform: `translate(calc(-50% - 14px), calc(-50% + ${fall * .45}px)) rotate(${75 * turn}deg)`, opacity: 1, offset: .67 },
      { transform: `translate(calc(-50% - 18px), calc(-50% + ${fall}px)) rotate(${145 * turn}deg)`, opacity: 0, offset: 1 },
    ], { delay, duration: 1_350 + index * 95 });
    animation.finished.then(() => gift.remove(), () => gift.remove());
  }

  function fly() {
    if (!sleigh.complete) {
      scheduleFlight(500);
      return;
    }
    if (!sleigh.naturalWidth) return;
    const width = sky.clientWidth;
    const { offsetWidth: sleighWidth, offsetHeight: sleighHeight } = sleigh;
    const duration = compact.matches ? 6_000 : 7_000;
    const height = compact.matches ? 22 : 33;
    const trajectory = Array.from({ length: 9 }, (_, index) => {
      const offset = index / 8;
      return {
        offset,
        x: width - (width + sleighWidth) * offset,
        y: height + 7 * Math.cos(offset * 2 * Math.PI) - 6 * offset,
      };
    });
    flying = true;
    const flight = sleigh.animate(trajectory.map(({ offset, x, y }) => ({
      offset, opacity: 1, transform: `translate(${x}px, ${y}px)`,
    })), { duration });
    for (const [index, color] of GIFT_COLORS.entries()) {
      const { x, y, offset } = trajectory[index + 2];
      dropGift(color, index, { x: x + sleighWidth * .91, y: y + sleighHeight * .22 }, duration * offset);
    }
    flight.finished.then(() => {
      flying = false;
      scheduleFlight(FLIGHT_PAUSE);
    }, () => {
      flying = false;
    });
  }

  function updateMotion() {
    updateSnow();
    scheduleFlight(FIRST_FLIGHT_DELAY);
  }

  motion.addEventListener('change', updateMotion);
  compact.addEventListener('change', updateSnow);
  document.addEventListener('visibilitychange', () => scheduleFlight(FIRST_FLIGHT_DELAY));
  updateMotion();
}
