import { resid } from "./cause.js";

// The archived marginal test drops 2 * max_lag rows from the 64-day fit.
// For the adjusted view, hold the other recovered parents fixed on both axes.
// This visual check uses the fitted graph, without reading the private rule.
export function quoteEvidence(deployment, fitDays, sources, dept, today, parents) {
  const scores = deployment.scores.correlation.filter(edge => edge.target === dept + ":unit");
  const maxLag = Math.max(...scores.map(edge => edge.lag));
  const orders = deployment.days.filter(day => day.t >= fitDays[0] + 2 * maxLag && day.t <= fitDays[1]);
  const byDay = new Map(deployment.days.map(day => [day.t, day]));
  const price = orders.map(day => day.settled[dept].unit + day.req[dept].discount);
  const columns = new Map();
  const center = values => {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return values.map(value => value - mean);
  };
  for (const [row, source] of Object.entries(sources)) {
    for (let lag = 1; lag < today; lag++) {
      columns.set(row + "@" + (today - lag), orders.map(order => byDay.get(order.t - lag).q[source]));
    }
  }
  const slots = new Map();
  const rawY = center(price);
  let xExtent = 0, yExtent = Math.max(...rawY.map(Math.abs));
  for (const [key, x] of columns) {
    const others = [...parents].filter(parent => parent !== key).map(parent => columns.get(parent));
    const rawX = center(x), adjustedX = resid(x, others), adjustedY = resid(price, others);
    xExtent = Math.max(xExtent, ...rawX.map(Math.abs), ...adjustedX.map(Math.abs));
    yExtent = Math.max(yExtent, ...adjustedY.map(Math.abs));
    const [row, day] = key.split("@");
    const score = scores.find(edge => edge.var === sources[row] && edge.lag === today - Number(day));
    slots.set(key, {rawX, rawY, adjustedX, adjustedY, r: score.r});
  }
  return { slots, xExtent, yExtent, n: orders.length };
}
