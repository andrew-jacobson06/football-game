export type KickingSettings = {
  distanceCurve: { distance: number; baselinePercent: number; accuracyWeight: number }[];
  rules: { referenceRating: number; ratingPointsPerLogit: number; fieldGoalOffset: number; extraPointDistance: number; clutchSeconds: number };
  /** Highest power first, including the constant. */
  clutchCoefficients: number[];
};
export function validateKickingSettings(settings: KickingSettings | undefined): asserts settings is KickingSettings {
  if (!settings) throw new Error("Missing SQLite kicking configuration. Restart the API to apply migrations.");
  const curve = settings.distanceCurve, rules = settings.rules;
  if (!Array.isArray(curve) || curve.length < 2 || new Set(curve.map(r => r.distance)).size !== curve.length || curve.some(r =>
    !Number.isFinite(r.distance) || r.distance < 0 || !Number.isFinite(r.baselinePercent) || r.baselinePercent <= 0 || r.baselinePercent >= 100 ||
    !Number.isFinite(r.accuracyWeight) || r.accuracyWeight < 0 || r.accuracyWeight > 1))
    throw new Error("Kicking curve requires unique distances, probabilities between 0 and 100, and accuracy weights from 0 to 1.");
  if (!rules || [rules.referenceRating,rules.ratingPointsPerLogit,rules.fieldGoalOffset,rules.extraPointDistance,rules.clutchSeconds].some(n => !Number.isFinite(n)) || rules.referenceRating < 0 || rules.referenceRating > 100 || rules.ratingPointsPerLogit <= 0 || rules.fieldGoalOffset < 0 || rules.extraPointDistance < rules.fieldGoalOffset || rules.clutchSeconds < 0 || rules.clutchSeconds > 900)
    throw new Error("Invalid kicking reference rating, distance, rating scale or clutch clock limit.");
  if (!Array.isArray(settings.clutchCoefficients) || settings.clutchCoefficients.length !== 7 || settings.clutchCoefficients.some(c => !Number.isFinite(c)))
    throw new Error("Kicking clutch polynomial requires seven finite coefficients, highest power first.");
}
