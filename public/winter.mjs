import { animateGifts, animateReindeer } from './winter-scene.mjs';

const FLIGHT_DURATION = 7_000;
const FLIGHT_PAUSE = 7_000;
const FIRST_FLIGHT_DELAY = 2_200;

export function startWinter() {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const compact = matchMedia('(max-width: 850px)');
  const snow = document.querySelector('.snow');
  const sky = document.querySelector('.flight-sky');
  const sleigh = sky.querySelector('.sleigh');
  const sleighImage = sleigh.querySelector('.sleigh-art');
  const village = document.querySelector('.village');
  let timer;
  let flying = false;
  let nextFlight;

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
    nextFlight = performance.now() + delay;
    resumeFlight();
  }

  function resumeFlight() {
    clearTimeout(timer);
    if (!flying && !motion.matches && !document.hidden) {
      timer = setTimeout(fly, Math.max(0, nextFlight - performance.now()));
    }
  }

  function fly() {
    if (!sleighImage.complete || !village.complete) {
      scheduleFlight(500);
      return;
    }
    if (!sleighImage.naturalWidth || !village.naturalWidth) return;
    const width = sky.clientWidth;
    const { offsetWidth: sleighWidth, offsetHeight: sleighHeight } = sleigh;
    const height = compact.matches ? 22 : 33;
    const positionAt = (offset) => ({
      x: width - (width + sleighWidth) * offset,
      y: height + 7 * Math.cos(offset * 2 * Math.PI) - 6 * offset,
    });
    const trajectory = Array.from({ length: 9 }, (_, index) => ({ offset: index / 8, ...positionAt(index / 8) }));
    flying = true;
    const flight = sleigh.animate(trajectory.map(({ offset, x, y }) => ({
      offset, opacity: 1, transform: `translate(${x}px, ${y}px)`,
    })), { duration: FLIGHT_DURATION });
    const legMotion = animateReindeer(sleigh, sleighImage);
    animateGifts(sky, village, (release) => {
      const { x, y } = positionAt(release);
      return { x: x + sleighWidth * .91, y: y + sleighHeight * .22 };
    }, FLIGHT_DURATION);
    const finishFlight = () => {
      legMotion.forEach((animation) => animation.cancel());
      flying = false;
      scheduleFlight(FLIGHT_PAUSE);
    };
    flight.finished.then(finishFlight, finishFlight);
  }

  function updateMotion() {
    updateSnow();
    scheduleFlight(FIRST_FLIGHT_DELAY);
  }

  motion.addEventListener('change', updateMotion);
  compact.addEventListener('change', updateSnow);
  document.addEventListener('visibilitychange', resumeFlight);
  updateMotion();
}
