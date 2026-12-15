export const PLAYERS = { aarya: 'Aarya', ananya: 'Ananya' };
export const ROLES = Object.keys(PLAYERS);
export const ZONE = 'Asia/Kolkata';
export const GAMES = [
  { id: 'wordle', name: 'Wordle', icon: '▦', color: '#a1d6a3', type: 'tries', max: 6, url: 'https://www.nytimes.com/games/wordle/index.html', importable: true, description: 'Guess the five-letter word.' },
  { id: 'strands', name: 'Strands', icon: '⌗', color: '#c1b4ff', type: 'hints', url: 'https://www.nytimes.com/games/strands', importable: true, description: 'Find every word in the theme.' },
  { id: 'krillion', name: 'Krillion', icon: '≋', color: '#8ca6f6', type: 'score', max: 700, importable: true, url: 'https://krillion.io/', description: 'Enter the Daily Dive total.' },
  { id: 'noillirk', name: 'Noillirk', icon: '✦', color: '#a5d8af', type: 'score', url: 'https://playdaily.org/noillirk', description: 'Use your first Daily Climb total.' },
  { id: 'stranded', name: 'Stranded', icon: '◉', color: '#b9a6f9', type: 'score', max: 3000, importable: true, url: 'https://stranded.run/', description: 'Enter the total across all six prompts.' },
  { id: 'poople', name: 'Poople', icon: '⇄', color: '#ecc191', type: 'tries', url: 'https://poople.io/', description: 'Enter the total guesses in the daily word ladder.' },
  { id: 'dartwords', name: 'Dartwords', icon: '◎', color: '#fa9fad', type: 'tries', max: 10, importable: true, url: 'https://www.dartwords.com/', description: 'Find the target word in the fewest throws.' },
  { id: 'pourly', name: 'Pourly', icon: '◒', color: '#8cdbe0', type: 'percent', max: 100, url: 'https://playpourly.com/', description: 'Use the final daily accuracy across all three pours.' },
  { id: 'size-it-up', name: 'Size It Up', icon: '◩', color: '#e1c989', type: 'score', url: 'https://magnitudle.com/size-it-up', description: 'Use the full daily score across all five sizes.' },
  { id: 'balance-it', name: 'Balance It', icon: '◇', color: '#c8dc8b', type: 'score', url: 'https://hunchdaily.com/balance-game/', description: 'Use the daily total for all five objects.' },
  { id: 'wonderhop', name: 'Wonderhop', icon: '✳', color: '#f0aefa', type: 'sum', url: 'https://wonderhop.io/', parts: ['Sky', 'Abyss', 'Past', 'Future'], description: 'Add the scores from all four mini-games.' },
  { id: 'perceptle', name: 'Perceptle', icon: '◈', color: '#8fbbfb', type: 'score', importable: true, url: 'https://perceptle.com/?utm_source=playlin', description: 'Use the final score from the five perception tests.' },
];
export const TIMED = new Set(['tries', 'hints']);
export const LABELS = { tries: 'Fewest tries', hints: 'Fewest hints', score: 'Highest score', percent: 'Highest %', sum: 'Four-game total' };
export const metricLabel = type => ({ tries: 'Tries', hints: 'Hints used', score: 'Final score', percent: 'Final accuracy (%)' })[type];
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

export function dayKey(date = new Date()) {
  const parts = Object.fromEntries(dayFormat.formatToParts(date).map(({type, value}) => [type, value]));
  return [parts.year, parts.month, parts.day].join('-');
}

export function adjacentDay(date, days) {
  return new Date(Date.parse(date + 'T12:00:00Z') + days * 86400000).toISOString().slice(0, 10);
}

export function parseShare(game, input) {
  const text = input.trim();
  if (game.id === 'wordle') {
    const result = text.match(/^Wordle\s+[\d,.]+\s+([1-6X])\/6\*?\s*$/im);
    if (result) return { metric: result[1].toUpperCase() === 'X' ? 0 : Number(result[1]), solved: result[1].toUpperCase() !== 'X' };
  }
  if (game.id === 'strands') {
    const lines = text.split(/\r?\n/).map(line => line.trim());
    const grid = lines.filter(line => /^(?:[🔵🟡💡]\uFE0F?)+$/u.test(line)).join('');
    if (lines.some(line => /^Strands\s+#?[\d,.]+$/i.test(line)) && grid.includes('🟡')) {
      return { metric: (grid.match(/💡/gu) || []).length, solved: true };
    }
  }
  if (game.id === 'dartwords' && /dart\s*words/i.test(text)) {
    const result = text.match(/\b(10|[1-9]|X)\s*\/\s*10\b/i) || text.match(/\b(10|[1-9])\s+(?:darts?|tries|guesses)\b/i);
    if (result) return { metric: result[1].toUpperCase() === 'X' ? 0 : Number(result[1]), solved: result[1].toUpperCase() !== 'X' };
  }
  const scoreFormats = {
    krillion: { title: /krillion/i, result: /\b([\d,]+)\s*(?:\/\s*700\b|points\b|pts\b)/i },
    stranded: { title: /stranded/i, result: /\b([\d,]+)\s*(?:\/\s*3,?000\b|points\b|pts\b)/i },
    perceptle: { title: /perceptle/i, result: /\b([\d,]+)\s*(?:\/\s*[\d,]+\b|points\b|pts\b)/i },
  };
  const format = scoreFormats[game.id];
  if (format?.title.test(text)) {
    const result = text.match(format.result);
    const metric = Number(result?.[1].replaceAll(',', ''));
    if (Number.isFinite(metric) && metric <= (game.max ?? 1000000)) return { metric, solved: true };
  }
  return null;
}

export function validate(game, values) {
  const solved = game.type !== 'tries' || values.solved;
  const limit = game.max ?? 1000000;
  const raw = game.parts ? values.parts : [values.metric];
  if (!solved) return { metric: 0, solved: false };
  const minimum = game.type === 'tries' ? 1 : 0;
  const numbers = raw.map(value => value == null || String(value).trim() === '' ? NaN : Number(value));
  if (numbers.some(n => !Number.isFinite(n) || n < minimum || n > limit ||
      (['tries', 'hints'].includes(game.type) && !Number.isInteger(n)))) {
    throw new Error('Enter a valid ' + (game.parts ? 'score for each mini-game.' : metricLabel(game.type).toLowerCase() + '.'));
  }
  const metric = numbers.reduce((total, value) => total + value, 0);
  return game.parts ? { metric, solved, parts: numbers } : { metric, solved };
}

function exactTime(timestamp) {
  return BigInt(timestamp.seconds) * 1000000000n + BigInt(timestamp.nanoseconds);
}
export const elapsed = entry => entry.startedAt
  ? Math.max(0, (stampMillis(entry.finishedAt) ?? Date.now()) - stampMillis(entry.startedAt))
  : null;
export const stampMillis = stamp => stamp ? stamp.seconds * 1000 + stamp.nanoseconds / 1000000 : null;
export function clockText(ms) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map(n => String(n).padStart(2, '0')).join(':');
}

export function winner(game, a, b) {
  const rank = difference => difference > 0 ? 'aarya' : difference < 0 ? 'ananya' : 'tie';
  if (game.type === 'tries') {
    if (a.solved !== b.solved) return a.solved ? 'aarya' : 'ananya';
    if (!a.solved) return 'tie';
    return rank(b.metric - a.metric) !== 'tie' ? rank(b.metric - a.metric) : rank(exactTime(b.finishedAt) - exactTime(a.finishedAt));
  }
  if (game.type === 'hints') {
    const byHints = rank(b.metric - a.metric);
    return byHints !== 'tie' ? byHints : rank(
      (exactTime(b.finishedAt) - exactTime(b.startedAt)) - (exactTime(a.finishedAt) - exactTime(a.startedAt))
    );
  }
  return rank(a.metric - b.metric);
}

export function tally(date, aarya, ananya) {
  const totals = { aarya: 0, ananya: 0 };
  const rows = [];
  for (const game of GAMES) {
    const a = aarya[game.id], b = ananya[game.id];
    if (a?.metric === undefined || b?.metric === undefined) continue;
    const won = winner(game, a, b);
    if (won !== 'tie') totals[won] += 1;
    rows.push({ game, won, aarya: a, ananya: b });
  }
  const won = totals.aarya === totals.ananya ? 'tie' : totals.aarya > totals.ananya ? 'aarya' : 'ananya';
  return { date, rows, totals, won };
}

export function statistics(rounds, today) {
  return Object.fromEntries(['overall', ...GAMES.map(game => game.id)].map(id => {
    const players = Object.fromEntries(ROLES.map(role => [role, { wins: 0, current: 0, best: 0 }]));
    let previous;
    for (const round of [...rounds].sort((a, b) => a.date.localeCompare(b.date))) {
      const won = id === 'overall' ? round.won : round.rows.find(row => row.game.id === id)?.won;
      for (const role of ROLES) {
        const stats = players[role];
        if (previous !== adjacentDay(round.date, -1) || won !== role) stats.current = 0;
        if (won === role) {
          stats.wins++;
          stats.current++;
          stats.best = Math.max(stats.best, stats.current);
        }
      }
      previous = round.date;
    }
    if (previous !== today && previous !== adjacentDay(today, -1)) {
      for (const role of ROLES) players[role].current = 0;
    }
    return [id, players];
  }));
}
