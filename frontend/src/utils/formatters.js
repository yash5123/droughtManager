export function formatNumber(n, decimals = 0) {
  if (n === null || n === undefined) return ' - ';
  return n.toLocaleString('en-IN', { maximumFractionDigits: decimals });
}

export function formatDate(d) {
  if (!d) return ' - ';
  return new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function formatTime(d) {
  if (!d) return ' - ';
  return new Date(d).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}
