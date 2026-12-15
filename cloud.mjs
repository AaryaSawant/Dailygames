import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-app.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, sendPasswordResetEmail, signOut
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-auth.js';
import {
  collection, doc, getDoc, getDocs, getFirestore, onSnapshot, runTransaction, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/12.6.0/firebase-firestore.js';
import { GAMES, ROLES } from './games.mjs';

export function cloud(config) {
  const app = initializeApp(config);
  const auth = getAuth(app);
  const db = getFirestore(app);
  const board = date => doc(db, 'rounds', date);
  const entry = (date, role) => doc(db, 'rounds', date, 'entries', role);
  const value = snap => snap.exists() ? snap.data() : {};
  return {
    auth: callback => onAuthStateChanged(auth, callback),
    async identify(uid) {
      const snap = await getDoc(doc(db, 'members', uid));
      return snap.data()?.role;
    },
    login: (email, password) => signInWithEmailAndPassword(auth, email, password),
    reset: email => sendPasswordResetEmail(auth, email),
    logout: () => signOut(auth),
    watch(date, role, update, error) {
      let status = {}, own = {}, partner;
      let statusReady = false, ownReady = false, stopped = false;
      const other = ROLES.find(player => player !== role);
      const publish = () => {
        if (!stopped && statusReady && ownReady) update({ status, own, partner });
      };
      const stopOwn = onSnapshot(entry(date, role), snap => {
        own = value(snap).games ?? {};
        ownReady = true;
        publish();
      }, error);
      const stopBoard = onSnapshot(board(date), snap => {
        status = value(snap);
        statusReady = true;
        publish();
        if (status[role] && status[other] && !partner) {
          getDoc(entry(date, other)).then(result => {
            autoReveal(value(result).games);
          }, error);
        }
      }, error);
      function autoReveal(games) {
        partner = games;
        publish();
      }
      return () => { stopped = true; stopOwn(); stopBoard(); };
    },
    async change(date, role, game, action, data) {
      await runTransaction(db, async tx => {
        const ref = entry(date, role);
        const [progress, snap] = await Promise.all([tx.get(board(date)), tx.get(ref)]);
        if (progress.data()?.[role]) throw new Error('This round has already been submitted.');
        const games = value(snap).games ?? {};
        const current = games[game.id] ?? {};
        if (action === 'start' && !current.startedAt) current.startedAt = serverTimestamp();
        if (action === 'stop' && current.startedAt && !current.finishedAt) current.finishedAt = serverTimestamp();
        if (action === 'save') Object.assign(current, data);
        games[game.id] = current;
        tx.set(ref, { games });
      });
    },
    submit(date, role) {
      return runTransaction(db, async tx => {
        const [progress, snap] = await Promise.all([tx.get(board(date)), tx.get(entry(date, role))]);
        if (progress.data()?.[role]) return;
        if (GAMES.some(game => snap.data()?.games?.[game.id]?.metric === undefined)) {
          throw new Error('Save every game result first.');
        }
        tx.set(board(date), { [role]: true }, { merge: true });
      });
    },
    async history() {
      const dates = (await getDocs(collection(db, 'rounds'))).docs.filter(d => d.data().aarya && d.data().ananya);
      return Promise.all(dates.map(async ({id: date}) => {
        const [a, b] = await Promise.all(ROLES.map(role => getDoc(entry(date, role))));
        return { date, aarya: value(a).games, ananya: value(b).games };
      }));
    }
  };
}
