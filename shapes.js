// Cut-paper seaweed. Each piece rests off to one side and slides in as the day fills up.
function frond(len, lobes, reach, bend) {
  const left = [], right = [], side = (sign, list) => {
    for (let i = 0; i < lobes; i++) {
      const y0 = -len * i / lobes, step = len / lobes, size = reach * (.55 + .45 * Math.sin(Math.PI * (i + .8) / (lobes + .6))) * (.9 + .1 * Math.sin(i * 2.3 + sign));
      const spine = f => Math.sin(Math.PI * (i + f) / lobes) * bend, lift = step * .22;
      list.push([spine(0) + sign * reach * .2, y0], [spine(.3) + sign * size * .86, y0 - step * .12 - lift], [spine(.5) + sign * size, y0 - step * .42 - lift], [spine(.7) + sign * size * .8, y0 - step * .68 - lift]);
    }
  };
  side(-1, left); side(1, right); right.reverse();
  left.push([0, -len * 1.12]);
  const p = [...left, ...right], n = p.length, f = x => x.toFixed(1);
  let d = `M${f(p[0][0])} ${f(p[0][1])}`;
  for (let i = 0; i < n; i++) {
    const [a, b, c, e] = [p[(i + n - 1) % n], p[i], p[(i + 1) % n], p[(i + 2) % n]], k = .19;
    d += `C${f(b[0] + (c[0] - a[0]) * k)} ${f(b[1] + (c[1] - a[1]) * k)} ${f(c[0] - (e[0] - b[0]) * k)} ${f(c[1] - (e[1] - b[1]) * k)} ${f(c[0])} ${f(c[1])}`;
  }
  return d + 'Z';
}
// colour, shape, [x, y, turn] when open, [x, y, turn] when full
const PIECES = [
  ['--a', frond(300, 5, 84, 24), [500, 250, -62], [440, 262, -74]],
  ['--b', frond(250, 4, 70, -20), [440, 80, -100], [420, 120, -84]],
  ['--c', frond(230, 4, 62, 18), [318, -60, 176], [262, -20, 196]],
  ['--a', frond(240, 4, 66, -16), [40, -110, 170], [76, -30, 160]],
  ['--b', frond(200, 4, 56, 14), [-110, 200, 74], [-30, 190, 70]],
  ['--c', frond(180, 3, 58, -14), [470, 30, -128], [420, 6, -122]]];
export function shapes(full) {
  const t = Math.max(0, Math.min(1, full));
  return PIECES.map(([color, d, a, b]) => {
    const [x, y, r] = a.map((v, i) => v + (b[i] - v) * t);
    return { d, fill: `var(${color})`, transform: `translate(${x}px,${y}px) rotate(${r}deg)` };
  });
}
