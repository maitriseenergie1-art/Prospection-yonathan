// Minutes avant le prochain envoi : tirage dans l'intervalle, puis écart aléatoire de ± jitter %.
export function nextDelayMinutes(min: number, max: number, jitter: number, random: () => number = Math.random) {
  const base = min + random() * (max - min);
  return Math.max(1, base * (1 + (random() * 2 - 1) * jitter / 100));
}
