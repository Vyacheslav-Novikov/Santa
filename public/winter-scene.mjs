// The polygons follow the joints of the 810 × 270 sleigh illustration.
const SLEIGH_BODY = [
  [0, 0], [810, 0], [810, 270], [383, 270], [383, 213], [360, 209], [344, 201],
  [328, 205], [305, 214], [305, 270], [286, 270], [286, 210], [268, 204],
  [249, 201], [220, 199], [220, 270], [217, 270], [217, 211], [186, 207],
  [172, 203], [153, 199], [128, 205], [128, 270], [90, 270], [90, 205],
  [75, 200], [55, 194], [38, 187], [16, 182], [0, 184],
];

const LEGS = [
  { pivot: [65, 179], clip: [[0, 174], [39, 169], [59, 165], [74, 174], [84, 185], [88, 223], [0, 231]], swing: 16, delay: 0 },
  { pivot: [163, 193], clip: [[126, 197], [144, 184], [164, 177], [186, 190], [216, 204], [217, 248], [132, 252]], swing: -19, delay: -65 },
  { pivot: [260, 185], clip: [[221, 190], [245, 174], [266, 175], [282, 190], [287, 219], [285, 238], [213, 233]], swing: 18, delay: -185 },
  { pivot: [340, 198], clip: [[304, 206], [318, 187], [341, 183], [365, 191], [385, 202], [389, 251], [303, 258]], swing: -17, delay: -265 },
];

const toPercent = ([x, y]) => (x / 8.1) + '% ' + (y / 2.7) + '%';
const polygon = (points) => 'polygon(' + points.map(toPercent).join(', ') + ')';

export function animateReindeer(sleigh, image) {
  if (!image.style.clipPath) {
    sleigh.style.setProperty('--sleigh-image', 'url(' + JSON.stringify(image.currentSrc) + ')');
    image.style.clipPath = polygon(SLEIGH_BODY);
    for (const { pivot, clip } of LEGS) {
      const leg = document.createElement('span');
      leg.className = 'reindeer-legs';
      leg.style.clipPath = polygon(clip);
      leg.style.transformOrigin = toPercent(pivot);
      sleigh.insertBefore(leg, image);
    }
  }
  return Array.from(sleigh.querySelectorAll('.reindeer-legs'), (leg, index) => {
    const { swing, delay } = LEGS[index];
    const rotation = (amount) => ({ transform: 'rotate(' + amount * swing + 'deg)', easing: 'ease-in-out' });
    return leg.animate([rotation(-.72), rotation(1), rotation(-.72)], {
      duration: 545, delay, iterations: Infinity,
    });
  });
}

// Roof ridges, eaves and snow positions measured on the 1,000px-wide village artwork.
const GIFT_ROUTES = [
  { release: .30, color: 'red', impact: [858, 380], roof: [[869, 382]] },
  { release: .42, color: 'cream', impact: [702, 170], roof: [[735, 235], [767, 287], [805, 346], [865, 376]], ground: [921, 566] },
  { release: .54, color: 'green', impact: [505, 228], roof: [[486, 248], [463, 289], [432, 337], [406, 364]], ground: [371, 561] },
  { release: .65, color: 'red', ground: [391, 564] },
  { release: .77, color: 'cream', impact: [244, 319], roof: [[261, 346], [280, 382], [303, 411]], ground: [329, 563] },
];

export function animateGifts(sky, village, positionAt, flightDuration) {
  const scale = village.offsetWidth / 1000;
  const imageTop = village.offsetTop;
  const scenePoint = ([x, y]) => ({ x: x * scale, y: imageTop + y * scale });

  GIFT_ROUTES.forEach(({ release, color, impact, roof, ground }, index) => {
    const size = Math.max(10, Math.min(17, (20 + 2 * (index % 3)) * scale));
    const gift = document.createElement('span');
    gift.className = 'falling-gift gift-' + color;
    gift.style.setProperty('--gift-size', size + 'px');
    sky.append(gift);

    const start = positionAt(release);
    const frames = [];
    let elapsed = 0;
    let rotation = 0;
    const turn = index % 2 === 0 ? 1 : -1;

    function add(point, delay, angle, opacity = 1, easing = 'linear') {
      elapsed += delay;
      frames.push({
        time: elapsed, opacity, easing,
        transform: `translate(${point.x - size / 2}px, ${point.y - size}px) rotate(${angle}deg)`,
      });
    }

    function fall(from, to, duration, lift) {
      const spin = rotation;
      for (const progress of [.25, .5, .75, 1]) {
        const x = from.x + (to.x - from.x) * progress;
        const y = from.y + (to.y - from.y) * progress ** 2 - lift * 4 * progress * (1 - progress);
        add({ x, y }, duration / 4, spin + 84 * turn * progress);
      }
      rotation += 84 * turn;
    }

    add(start, 0, 0);
    const firstContact = scenePoint(impact ?? ground);
    fall(start, firstContact, 820 + 35 * index, 15 * scale);

    let rest = firstContact;
    if (roof) {
      const points = roof.map(scenePoint);
      const first = points[0];
      add({ x: (rest.x + first.x) / 2, y: (rest.y + first.y) / 2 - 12 * scale }, 100, rotation + 25 * turn, 1, 'ease-in');
      add(first, 135, rotation + 64 * turn);
      rest = first;
      for (const [pointIndex, point] of points.slice(1).entries()) {
        rotation += 80 * turn;
        add(point, 177 - 14 * pointIndex, rotation);
        rest = point;
      }
      if (ground) {
        const floor = scenePoint(ground);
        fall(rest, floor, 530, 0);
        rest = floor;
      }
    }

    if (ground) {
      const bounce = 9 * scale;
      add({ x: rest.x + 3 * scale * turn, y: rest.y - bounce }, 105, rotation + 24 * turn, 1, 'ease-in');
      rest = { x: rest.x + 6 * scale * turn, y: rest.y };
    }

    add(rest, ground ? 128 : 70, 0);
    add(rest, ground ? 1_700 : 2_000, 0, 1, 'ease-out');
    add(rest, 240, 0, 0);
    const animation = gift.animate(frames.map(({ time, ...frame }) => ({ ...frame, offset: time / elapsed })), {
      delay: flightDuration * release, duration: elapsed,
    });
    animation.finished.then(() => gift.remove(), () => gift.remove());
  });
}
