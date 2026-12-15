import { adjacentDay, dayKey, GAMES, ROLES, TIMED } from './games.mjs';

const key = 'daily-duel-preview-v1';
const clone = value => structuredClone(value);
const timestamp = ms => ({ seconds: Math.floor(ms / 1000), nanoseconds: (ms % 1000) * 1000000 });

function result(game, index, date, side) {
  const base = Date.parse(date + 'T05:30:00Z') + index * 720000;
  const data = { solved: true, metric: Math.round((game.max ?? 2000) * (0.48 + ((index * 13 + side * 7) % 47) / 100)) };
  if (TIMED.has(game.type)) {
    data.metric = game.type === 'hints' ? (index + side) % 3 : 2 + (index + side) % 3;
    data.startedAt = timestamp(base + side * 5000);
    data.finishedAt = timestamp(base + 40000 + side * 8000);
  }
  if (game.type === 'percent') data.metric = 81.4 + side * 3.2;
  if (game.parts) { data.parts = [124, 87 + side * 10, 98, 155]; data.metric = 464 + side * 10; }
  return data;
}

function seed() {
  const rounds = {};
  const today = dayKey();
  for (const offset of [0, -1, -2, -3, -4]) {
    const date = adjacentDay(today, offset);
    const build = (role, count, side) => Object.fromEntries(GAMES.slice(0, count)
      .map((game, index) => [game.id, result(game, index, date, (index + side + Math.abs(offset)) % 3 === 0 ? 1 : 0)]));
    rounds[date] = {
      status: offset ? { aarya: true, ananya: true } : {},
      aarya: build('aarya', offset ? GAMES.length : 3, 0),
      ananya: build('ananya', offset ? GAMES.length : 5, 1),
    };
  }
  return rounds;
}

export function demo() {
  let rounds;
  try { rounds = JSON.parse(localStorage.getItem(key)); } catch {}
  rounds ??= seed();
  const listeners = new Set();
  const get = date => rounds[date] ??= { status: {}, aarya: {}, ananya: {} };
  const sync = () => {
    try { localStorage.setItem(key, JSON.stringify(rounds)); } catch {}
    for (const notify of listeners) notify();
  };
  return {
    watch(date, role, callback) {
      const other = ROLES.find(player => player !== role);
      const notify = () => {
        const round = get(date);
        callback(clone({ status: round.status, own: round[role], partner: round.status[role] && round.status[other] ? round[other] : undefined }));
      };
      listeners.add(notify);
      notify();
      return () => listeners.delete(notify);
    },
    async change(date, role, game, action, data) {
      const round = get(date);
      if (round.status[role]) throw new Error('This round has already been submitted.');
      const current = round[role][game.id] ??= {};
      if (action === 'start') current.startedAt ??= timestamp(Date.now());
      if (action === 'stop' && current.startedAt) current.finishedAt ??= timestamp(Date.now());
      if (action === 'save') Object.assign(current, data);
      sync();
    },
    async submit(date, role) {
      const round = get(date);
      if (GAMES.some(game => round[role][game.id]?.metric === undefined)) throw new Error('Save every game result first.');
      round.status[role] = true;
      sync();
    },
    async history() {
      return clone(Object.entries(rounds)
        .filter(([, round]) => ROLES.every(role => round.status[role]))
        .map(([date, { aarya, ananya }]) => ({ date, aarya, ananya })));
    }
  };
}
