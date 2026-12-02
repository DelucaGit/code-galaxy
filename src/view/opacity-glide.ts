const SETTLED_OPACITY_DIFFERENCE = 0.002;

export function glidedOpacity(opacity: number, goal: number, fractionOfTheWay: number): number {
  const difference = goal - opacity;
  return Math.abs(difference) < SETTLED_OPACITY_DIFFERENCE ? goal : opacity + difference * fractionOfTheWay;
}
