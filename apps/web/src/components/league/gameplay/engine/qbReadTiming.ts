export type TimingRange = { min: number; max: number };

/** Coefficients are highest power first; checks use Read Defense, read changes use Poise. */
const CURVES = {
  opennessMin: [-3.501507903750e-11, 1.230270888988e-8, -.000001661589564, .000106201836253, -.003149460900686, .031317431498367, .4],
  opennessMax: [1.052871654756e-10, -3.325538501568e-8, .000003975746646, -.000221890550611, .005685028818723, -.057149478051911, .6],
  betweenMin: [-1.261688765357e-12, 1.415645166819e-9, -.000000319858070, .000028000102384, -.001022911531289, .009674074801845, .4],
  betweenMax: [6.420260011187e-11, -2.129880028976e-8, .000002713199992, -.000165247222642, .004789878726539, -.055871689494076, .5],
};
const polynomial = (coefficients: number[], x: number) => coefficients.reduce((sum, coefficient) => sum*x+coefficient,0);
const ordered = (a: number, b: number): TimingRange => ({min:Math.min(a,b),max:Math.max(a,b)});
export function calculateQBReadTiming(poise: number, readDefense: number) {
  if (!Number.isFinite(poise) || poise<0 || poise>100) throw new Error("QB Poise must be between 0 and 100 for read timing.");
  if (!Number.isFinite(readDefense) || readDefense<0 || readDefense>100) throw new Error("QB Read Defense must be between 0 and 100 for openness-check timing.");
  const raw = Object.fromEntries(Object.entries(CURVES).map(([name,coefficients])=>[name,polynomial(coefficients,name.startsWith("openness")?readDefense:poise)]));
  return {poise,readDefense,opennessCheck:ordered(raw.opennessMin,raw.opennessMax),betweenReads:ordered(raw.betweenMin,raw.betweenMax)};
}
export function sampleReadInterval(range: TimingRange, random:()=>number = Math.random) {
  return range.min+random()*(range.max-range.min);
}

/** Hurry Up outputs are seconds, replacing the former 5–10 second range. */
export function calculateHurryUpRunoff(poise: number): TimingRange {
  if (!Number.isFinite(poise) || poise<0 || poise>100) throw new Error("QB Poise must be between 0 and 100 for Hurry Up runoff.");
  return ordered(
    polynomial([-2.852504585499e-9,.000000998118928,-.000135414603138,.008856325889147,-.277358273007832,3.167088704731581,15],poise),
    polynomial([-5.034386558999e-9,.000001716162429,-.000226102712032,.014306736776105,-.432552990180343,4.870877190982096,20],poise),
  );
}
