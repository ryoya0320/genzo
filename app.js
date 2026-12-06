'use strict';
/* film — ふたりで撮るフィルム現像型メッセージアプリ */
const APP_VERSION = '2026-12-06-genzo9';
const FILM_MAX = 24;
const firebaseConfig = {apiKey: "AIzaSyCfqydG9N6dbmB9mz32TJCeTmrqdr1nb-8", authDomain: "futari-infinity.firebaseapp.com", projectId: "futari-infinity", storageBucket: "futari-infinity.firebasestorage.app", messagingSenderId: "1043800474616", appId: "1:1043800474616:web:e9d37610254433acba4c0d"};
const VAPID_PUBLIC_KEY = 'BFGIWbjGRxoX3x2YW-Hdvy6rgBHcwZmWr1Qc--fFjkbexO6cdHND97EMShgJ3NuWL0ijfKZGbbEhwiWbZI7Wo9k';
const PUSH_WORKER_URL = 'https://eternity-push.eternity-73a2e8d5.workers.dev';
const APP_URL = 'https://ryoya0320.github.io/genzo/';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid2 = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const fmtDate = ts => { const d = new Date(ts || 0); return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate(); };
const fmtTime = ts => { const d = new Date(ts || 0); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

let toastTimer = null;
function showToast(msg){
  const t = $('toast'); if(!t) return;
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}

/* ---------- 状態 ---------- */
const LS_KEY = 'genzo_state_v1';
let S = {uid:'', email:'', name:'', room:'', messages:[], deletedMsgIds:[], filmDeletedIds:[], deletedFilmNos:[], albumDeletedIds:[], film:{no:1, frames:[]}, films:[], members:{}, pushSubs:{}, lastRead:{}, unread:0};
function saveLocal(){ try{ localStorage.setItem(LS_KEY, JSON.stringify(S)); }catch(e){} }
function loadLocal(){ try{ const j = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); if(j && typeof j === 'object'){ S = Object.assign(S, j); if(!S.film) S.film = {no:1, frames:[]}; } }catch(e){} }
function myName(){ const m = S.members && S.members[S.uid]; return (m && m.name) || S.name || (S.email ? S.email.split('@')[0] : 'あなた'); }
function partnerUid(){
  const ms = S.members || {}; let best = '', bestSeen = -1;
  Object.keys(ms).forEach(k => { const m = ms[k] || {}; if(k !== S.uid && (m.email || '') !== (S.email || '') && (m.lastSeen || 0) > bestSeen){ best = k; bestSeen = m.lastSeen || 0; } });
  return best;
}
function partnerName(){ const p = partnerUid(); const m = p && S.members[p]; return (m && m.name) || 'パートナー'; }

/* ---------- Firebase ---------- */
let auth = null, db = null, firebaseReady = false, authReady = false;
try{
  if(window.firebase && firebase.apps.length === 0) firebase.initializeApp(firebaseConfig);
  auth = firebase.auth(); db = firebase.firestore(); firebaseReady = true;
}catch(e){ console.warn('firebase init failed', e); }
const roomRef = () => db.collection('filmrooms').doc(S.room);

/* ---------- 画面切り替え ---------- */
function showView(name){
  ['auth','room','main'].forEach(v => $('view-' + v).classList.toggle('hidden', v !== name));
}
function switchPage(name){
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
  document.querySelectorAll('.bottomnav button').forEach(b => b.classList.toggle('active', b.dataset.page === name));
  document.querySelector('main').style.overflowY = name === 'chat' ? 'hidden' : 'auto';
  if(name === 'chat'){ S.unread = 0; saveLocal(); renderBadge(); markRead(); setTimeout(() => { const b = $('chatBox'); if(b) b.scrollTop = b.scrollHeight; }, 30); }
  if(name === 'album') renderAlbumList();
}
function renderBadge(){ const b = $('chatBadge'); if(!b) return; b.textContent = S.unread || 0; b.classList.toggle('hidden', !S.unread); }

/* ---------- 認証 ---------- */
function authErrorText(e){
  const c = (e && e.code) || '';
  if(c.includes('user-not-found') || c.includes('wrong-password') || c.includes('invalid-credential')) return 'メールアドレスかパスワードが違います';
  if(c.includes('email-already-in-use')) return 'このメールアドレスは登録済みです。ログインしてね';
  if(c.includes('weak-password')) return 'パスワードは6文字以上にしてね';
  if(c.includes('invalid-email')) return 'メールアドレスの形式が違います';
  return 'うまくいきませんでした（' + (c || 'unknown') + '）';
}
async function doLogin(){
  const email = $('authEmail').value.trim(), pass = $('authPass').value;
  if(!email || !pass){ $('authMsg').textContent = 'メールアドレスとパスワードを入れてね'; return; }
  try{ await auth.signInWithEmailAndPassword(email, pass); }
  catch(e){ $('authMsg').textContent = authErrorText(e); }
}
async function doSignup(){
  const email = $('authEmail').value.trim(), pass = $('authPass').value;
  if(!email || !pass){ $('authMsg').textContent = 'メールアドレスとパスワードを入れてね'; return; }
  try{ await auth.createUserWithEmailAndPassword(email, pass); showToast('登録できたよ'); }
  catch(e){ $('authMsg').textContent = authErrorText(e); }
}
async function doGoogle(){
  try{ await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }
  catch(e){ $('authMsg').textContent = authErrorText(e); }
}
async function doLogout(){
  stopSync();
  try{ await auth.signOut(); }catch(e){}
  S.uid = ''; S.room = ''; saveLocal(); showView('auth');
}

/* ---------- 部屋 ---------- */
function genCode(){
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'; let c = '';
  for(let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return c;
}
async function createRoom(){
  const name = $('myNameInput').value.trim(); if(name) S.name = name;
  for(let tries = 0; tries < 5; tries++){
    const code = genCode();
    const ref = db.collection('filmrooms').doc(code);
    const snap = await ref.get();
    if(snap.exists) continue;
    await ref.set({createdAt: Date.now(), updatedAt: Date.now(), members:{}, messages:[], deletedMsgIds:[], filmDeletedIds:[], deletedFilmNos:[], albumDeletedIds:[], film:{no:1, frames:[]}, films:[], pushSubs:{}, lastRead:{}});
    S.room = code; saveLocal(); enterMain(); return;
  }
  $('roomMsg').textContent = 'コードを作れなかった。もう一度試してね';
}
async function joinRoom(code){
  code = String(code || '').trim().toLowerCase();
  if(code.length < 4){ $('roomMsg').textContent = '部屋コードを入れてね'; return false; }
  const name = $('myNameInput') ? $('myNameInput').value.trim() : ''; if(name) S.name = name;
  try{
    const snap = await db.collection('filmrooms').doc(code).get();
    if(!snap.exists){ $('roomMsg').textContent = 'その部屋は見つかりませんでした'; return false; }
    S.room = code; saveLocal(); enterMain(); return true;
  }catch(e){ $('roomMsg').textContent = '参加できませんでした（' + ((e && e.code) || 'error') + '）'; return false; }
}
function enterMain(){
  startConfigWatch();
  showView('main');
  startSync();
  renderAll();
}
function leaveRoom(){
  stopSync(); S.room = ''; S.messages = []; S.film = {no:1, frames:[]}; S.films = []; S.members = {}; S.pushSubs = {}; saveLocal();
  showView('room');
}

/* ---------- 同期 ---------- */
let unsub = null, syncStarted = false, lastTouchAt = 0;
function startSync(){
  if(!firebaseReady || !auth || !auth.currentUser || !S.room || syncStarted) return;
  syncStarted = true;
  touchMember(true);
  ensurePushRegistration();
  unsub = roomRef().onSnapshot(snap => {
    if(!snap.exists) return;
    applyRemote(snap.data() || {});
  }, err => { console.warn('sync error', err); });
  roomRef().get().then(snap => { if(snap.exists) applyRemote(snap.data() || {}); }).catch(() => {});
}
function stopSync(){ if(unsub){ try{ unsub(); }catch(e){} unsub = null; } syncStarted = false; }
function mergeMessages(local, remote){
  const tomb = new Set([...(S.deletedMsgIds || []), ...((remote && remote.deletedMsgIds) || [])]);
  const map = new Map();
  (local || []).forEach(m => { if(m && m.id) map.set(m.id, m); });
  (remote || []).forEach(m => { if(m && m.id && !map.has(m.id)) map.set(m.id, m); });
  return [...map.values()].filter(m => !tomb.has(m.id)).sort((a, b) => (a.ts - b.ts) || String(a.id).localeCompare(String(b.id)));
}
function applyRemote(d){
  let changed = false;
  if(Array.isArray(d.deletedMsgIds)){ const before = (S.deletedMsgIds || []).length; S.deletedMsgIds = [...new Set([...(S.deletedMsgIds || []), ...d.deletedMsgIds])].slice(-300); if(S.deletedMsgIds.length !== before) changed = true; }
  if(Array.isArray(d.filmDeletedIds)){ S.filmDeletedIds = [...new Set([...(S.filmDeletedIds || []), ...d.filmDeletedIds])].slice(-300); }
  if(Array.isArray(d.deletedFilmNos)){ S.deletedFilmNos = [...new Set([...(S.deletedFilmNos || []), ...d.deletedFilmNos])].slice(-100); }
  if(Array.isArray(d.albumDeletedIds)){ S.albumDeletedIds = [...new Set([...(S.albumDeletedIds || []), ...d.albumDeletedIds])].slice(-300); }
  if(Array.isArray(d.messages)){
    const before = S.messages.length;
    const prevLast = before ? S.messages[S.messages.length - 1].id : '';
    S.messages = mergeMessages(S.messages, d.messages);
    if(S.messages.length !== before) changed = true;
    const last = S.messages[S.messages.length - 1];
    if(last && last.id !== prevLast && last.from !== S.uid && !last.sys){
      const chatActive = $('page-chat').classList.contains('active');
      if(!chatActive){ S.unread = (S.unread || 0) + 1; renderBadge(); }
      onPartnerMessage(last);
    }
  }
  if(d.members && typeof d.members === 'object'){
    Object.keys(d.members).forEach(k => { const r = d.members[k] || {}; const l = (S.members || {})[k] || {}; if(!l.lastSeen || (r.lastSeen || 0) >= (l.lastSeen || 0)) S.members[k] = r; });
    changed = true;
  }
  if(d.pushSubs && typeof d.pushSubs === 'object'){ S.pushSubs = Object.assign({}, S.pushSubs, d.pushSubs); }
  if(d.lastRead && typeof d.lastRead === 'object'){ S.lastRead = Object.assign({}, S.lastRead, d.lastRead); }
  if(d.film && typeof d.film === 'object'){
    if((d.film.no || 1) !== (S.film.no || 1)){ S.film = d.film; changed = true; }
    else{
      const ids = new Set(S.film.frames.map(f => f.id));
      (d.film.frames || []).forEach(f => { if(f && f.id && !ids.has(f.id)){ S.film.frames.push(f); changed = true; } });
      S.film.frames.sort((a, b) => a.ts - b.ts);
      const ftomb = new Set(S.filmDeletedIds || []);
      const fbefore = S.film.frames.length;
      S.film.frames = S.film.frames.filter(f => !ftomb.has(f.id));
      if(S.film.frames.length !== fbefore) changed = true;
    }
  }
  if(Array.isArray(d.films)){
    const byNo = new Map(S.films.map(f => [f.no, f]));
    d.films.forEach(f => { if(f && typeof f.no === 'number') byNo.set(f.no, f); });
    const ntomb = new Set(S.deletedFilmNos || []);
    const atomb = new Set(S.albumDeletedIds || []);
    S.films = [...byNo.values()].filter(f => !ntomb.has(f.no)).sort((a, b) => a.no - b.no);
    S.films.forEach(f => { f.frames = (f.frames || []).filter(fr => !atomb.has(fr.id)); });
    changed = true;
  }
  saveLocal();
  renderAll();
  if(changed) touchMember(false);
}
async function pushFields(obj){
  if(!firebaseReady || !S.room) return;
  try{ await roomRef().set(Object.assign({}, obj, {updatedAt: Date.now()}), {merge: true}); }
  catch(e){ console.warn('push failed', e); }
}
function touchMember(force){
  if(!S.uid || !S.room) return;
  const now = Date.now();
  const cur = (S.members || {})[S.uid] || {};
  if(!force && cur.name === myName() && now - (cur.lastSeen || 0) < 60000 && now - lastTouchAt < 60000) return;
  lastTouchAt = now;
  S.members[S.uid] = {email: S.email, name: myName(), lastSeen: now};
  saveLocal();
  pushFields({members: S.members});
}
function markRead(){
  if(!S.uid || !S.room) return;
  S.lastRead[S.uid] = Date.now(); saveLocal();
  pushFields({lastRead: S.lastRead});
}

/* ---------- チャット ---------- */
function renderChat(){
  const box = $('chatBox'); if(!box) return;
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 90;
  box.innerHTML = S.messages.map(m => {
    if(m.sys) return '<div class="msg sys">' + esc(m.text) + '</div>';
    const mine = m.from === S.uid;
    return '<div class="msg ' + (mine ? 'mine' : 'theirs') + '" data-mid="' + esc(m.id) + '">' + (mine ? '' : '<span class="mname">' + esc(m.name || 'パートナー') + '</span>') + esc(m.text) + '</div>';
  }).join('') || '<div class="msg sys">まだメッセージはないよ</div>';
  if(atBottom || $('page-chat').classList.contains('active')) box.scrollTop = box.scrollHeight;
}
async function sendChat(){
  const inp = $('chatInput'); const text = inp.value.trim(); if(!text) return;
  const m = {id: uid2(), from: S.uid, name: myName(), text, ts: Date.now()};
  S.messages.push(m); inp.value = ''; saveLocal(); renderChat();
  await pushFields({messages: S.messages});
  sendPushToPartner('film', myName() + ': ' + text);
}
function addSystemMessage(text){
  const m = {id: uid2(), from: 'sys', sys: true, text, ts: Date.now()};
  S.messages.push(m); saveLocal(); renderChat();
  pushFields({messages: S.messages});
}
function onPartnerMessage(m){
  // プッシュが有効な端末ではプッシュが届くので、ローカル通知は出さない（二重通知の防止）
  if(pushActive()) return;
  if(('Notification' in window) && Notification.permission === 'granted'){
    registerSW().then(reg => { if(reg) reg.showNotification('film', {body: (m.name || 'パートナー') + ': ' + (m.text || ''), icon: 'icon-192.png'}); }).catch(() => {});
  }
}

/* ---------- プッシュ通知 ---------- */
let swRegPromise = null, pushSubSaved = false, myPushState = '';
function pushSupported(){ return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window); }
function registerSW(){
  if(!('serviceWorker' in navigator)) return Promise.resolve(null);
  if(!swRegPromise) swRegPromise = navigator.serviceWorker.register('./sw.js', {scope: './'}).catch(e => { console.warn('sw failed', e); return null; });
  return swRegPromise;
}
function urlBase64ToUint8Array(b64){
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(raw.length);
  for(let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function pushActive(){ return pushSubSaved === true || myPushState === '有効'; }
async function ensurePushRegistration(){
  try{
    if(!pushSupported() || !auth || !auth.currentUser || !S.uid || !S.room) return;
    if(Notification.permission !== 'granted'){ myPushState = '未設定'; renderPushState(); return; }
    const reg = await registerSW(); if(!reg) return;
    let sub = await reg.pushManager.getSubscription();
    if(!sub) sub = await reg.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)});
    const json = sub.toJSON();
    S.pushSubs[S.uid] = json; pushSubSaved = true; myPushState = '有効';
    saveLocal(); renderPushState();
    pushFields({pushSubs: S.pushSubs});
  }catch(e){ console.warn('push register failed', e); myPushState = '未設定'; renderPushState(); }
}
async function enablePush(){
  if(!pushSupported()){ showToast('この端末は通知に対応していません'); return; }
  try{
    const p = await Notification.requestPermission();
    if(p !== 'granted'){ showToast('通知が許可されなかったよ'); renderPushState(); return; }
    await ensurePushRegistration();
    showToast('通知を有効にしたよ');
    const sub = (S.pushSubs || {})[S.uid];
    if(sub) postPush(sub, 'film テスト', '通知テストだよ');
  }catch(e){ showToast('うまくいかなかったよ'); }
}
function renderPushState(){
  const el = $('pushStateText'); if(!el) return;
  el.textContent = 'プッシュ通知：' + (pushActive() ? '有効' : (myPushState || '未設定')) + '（iPhoneはホーム画面に追加したアイコンから開いたときだけ届きます）';
}
function partnerPushSubscription(){
  const pid = partnerUid(); if(!pid) return null;
  return (S.pushSubs || {})[pid] || null;
}
async function postPush(subscription, title, body){
  if(!auth || !auth.currentUser) return {ok: false};
  const doFetch = async tok => {
    const res = await fetch(PUSH_WORKER_URL + '/notify', {method: 'POST', headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok}, body: JSON.stringify({subscription, title, body})});
    return {status: res.status, ok: res.ok};
  };
  try{
    let tok = await auth.currentUser.getIdToken();
    let r = await doFetch(tok);
    if(r.status === 401){ tok = await auth.currentUser.getIdToken(true); r = await doFetch(tok); }
    return r;
  }catch(e){ return {ok: false}; }
}
function sendPushToPartner(title, body){
  const sub = partnerPushSubscription(); if(!sub) return;
  postPush(sub, title, body).catch(() => {});
}

/* ---------- 管理設定（メンテナンス・BAN） ---------- */
const OWNER_EMAIL = 'r3815027@gmail.com';
let appConfig = {maintenance: false, message: ''};
let banConfig = {uids: [], rooms: [], uidUntil: {}};
let configWatchStarted = false;
function isOwner(){ return (S.email || '').toLowerCase() === OWNER_EMAIL; }
function isBanned(){
  if(isOwner()) return false;
  if(S.uid && banConfig.uids.includes(S.uid)) return true;
  if(S.uid && banConfig.uidUntil && typeof banConfig.uidUntil[S.uid] === 'number' && banConfig.uidUntil[S.uid] > Date.now()) return true;
  if(S.room && banConfig.rooms.map(r => String(r).toLowerCase()).includes(S.room)) return true;
  return false;
}
function applyAccessState(){
  const el = $('blockScreen'); if(!el) return;
  const banned = isBanned();
  const maintOn = !!appConfig.maintenance && !isOwner();
  if(banned){
    $('blockTitle').textContent = '利用停止中';
    $('blockMessage').textContent = 'このアカウントは現在利用できません。';
    el.classList.remove('hidden');
  }else if(maintOn){
    $('blockTitle').textContent = 'メンテナンス中';
    $('blockMessage').textContent = appConfig.message || 'ただいまメンテナンス中です。少し待ってから開いてね。';
    el.classList.remove('hidden');
  }else{
    el.classList.add('hidden');
  }
}
function startConfigWatch(){
  if(configWatchStarted || !firebaseReady || !auth || !auth.currentUser) return;
  configWatchStarted = true;
  db.collection('config').doc('genzo').onSnapshot(snap => {
    const d = snap.exists ? (snap.data() || {}) : {};
    appConfig = {maintenance: !!d.maintenance, message: d.message || ''};
    applyAccessState();
  }, () => {});
  db.collection('config').doc('genzoBans').onSnapshot(snap => {
    const d = snap.exists ? (snap.data() || {}) : {};
    banConfig = {uids: Array.isArray(d.uids) ? d.uids : [], rooms: Array.isArray(d.rooms) ? d.rooms : [], uidUntil: (d.uidUntil && typeof d.uidUntil === 'object' && !Array.isArray(d.uidUntil)) ? d.uidUntil : {}};
    applyAccessState();
  }, () => {});
}

/* ---------- 写真（チャンク保存） ---------- */
const mediaMetaCache = {}; // id -> meta
const mediaFullCache = {}; // id -> dataURL
function loadImageFromFile(file){
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => res({img, url});
    img.onerror = rej;
    img.src = url;
  });
}
function drawScaled(img, maxDim, quality){
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(img, 0, 0, w, h);
  return cv.toDataURL('image/jpeg', quality);
}
async function uploadPhoto(file){
  const {img, url} = await loadImageFromFile(file);
  const full = drawScaled(img, 1280, 0.82);
  const thumb = drawScaled(img, 320, 0.7);
  URL.revokeObjectURL(url);
  const b64 = full.split(',')[1];
  const CHUNK = 700000;
  const total = Math.ceil(b64.length / CHUNK);
  const mediaId = uid2();
  const ref = roomRef().collection('media').doc(mediaId);
  await ref.set({type: 'photo', mime: 'image/jpeg', by: S.uid, name: myName(), ts: Date.now(), total, size: b64.length, thumb});
  for(let i = 0; i < total; i++){
    await ref.collection('chunks').doc('c' + i).set({i, d: b64.slice(i * CHUNK, (i + 1) * CHUNK)});
  }
  mediaMetaCache[mediaId] = {thumb};
  return mediaId;
}
async function getMediaMeta(id){
  if(mediaMetaCache[id]) return mediaMetaCache[id];
  try{
    const snap = await roomRef().collection('media').doc(id).get();
    if(!snap.exists) return null;
    mediaMetaCache[id] = snap.data();
    return mediaMetaCache[id];
  }catch(e){ return null; }
}
async function getMediaFull(id){
  if(mediaFullCache[id]) return mediaFullCache[id];
  const meta = await getMediaMeta(id); if(!meta) return null;
  try{
    const qs = await roomRef().collection('media').doc(id).collection('chunks').orderBy('i').get();
    let b64 = ''; qs.forEach(doc => { b64 += (doc.data() || {}).d || ''; });
    const url = 'data:' + (meta.mime || 'image/jpeg') + ';base64,' + b64;
    mediaFullCache[id] = url; return url;
  }catch(e){ return null; }
}

/* ---------- フィルム ---------- */
function renderFilm(){
  const n = S.film.frames.length;
  $('filmNo').textContent = S.film.no || 1;
  $('filmRemain').textContent = Math.max(0, FILM_MAX - n);
  $('filmBar').style.width = Math.round(n / FILM_MAX * 100) + '%';
  const partnerFrames = S.film.frames.filter(f => f.by && f.by !== S.uid).length;
  $('partnerStatus').textContent = '🎞 ' + partnerName() + ' は ' + partnerFrames + ' 枚 ・ あなたは ' + (n - partnerFrames) + ' 枚';
  const dev = $('developBtn');
  dev.disabled = n === 0;
  dev.textContent = n >= FILM_MAX ? '🎞 現像する（満タン！）' : '現像する（' + n + ' 枚）';
  dev.classList.toggle('hidden', n === 0);
  $('filmCard').disabled = n >= FILM_MAX;
  $('camBtn').disabled = n >= FILM_MAX;
  $('partnerInitial').textContent = (partnerName() || '？').slice(0, 1);
  $('filmHint').textContent = n >= FILM_MAX ? 'フィルムが満タン！現像してね。' : '現像するまで、中身は誰にも見られないよ。';
  const wrap = $('frameListWrap'), list = $('frameList');
  wrap.classList.toggle('hidden', n === 0);
  list.innerHTML = S.film.frames.map((f, i) => '<div class="frame-row"><span>' + (i + 1) + '枚目 ・ ' + esc(f.name || '') + ' ・ ' + esc(fmtTime(f.ts)) + '</span>' + (f.by === S.uid ? '<button class="frame-del" data-del-frame="' + esc(f.id) + '">削除</button>' : '') + '</div>').join('');
  list.querySelectorAll('[data-del-frame]').forEach(b => b.onclick = () => deleteFrame(b.dataset.delFrame));
}async function onShootFile(file){
  if(!file) return;
  if(S.film.frames.length >= FILM_MAX){ showToast('フィルムが満タンだよ。現像してね'); return; }
  $('filmCard').disabled = true; $('camBtn').disabled = true; $('filmMsg').textContent = 'フィルムに入れている…';
  try{
    const mediaId = await uploadPhoto(file);
    const frame = {id: mediaId, by: S.uid, name: myName(), ts: Date.now()};
    S.film.frames.push(frame); saveLocal(); renderFilm();
    await pushFields({film: S.film});
    addSystemMessage('📷 ' + myName() + ' が写真を撮った（' + S.film.frames.length + '/' + FILM_MAX + '）');
    sendPushToPartner('film', '📷 ' + myName() + ' がフィルムに撮ったよ（' + S.film.frames.length + '/' + FILM_MAX + '枚）');
    showToast('フィルムに入れたよ（' + S.film.frames.length + '/' + FILM_MAX + '）');
  }catch(e){ console.warn('shoot failed', e); showToast('うまく撮れなかった。もう一度試してね'); }
  $('filmMsg').textContent = ''; renderFilm();
  $('shootInput').value = '';
}
async function doDevelop(){
  const n = S.film.frames.length;
  if(n === 0) return;
  if(n < FILM_MAX && !confirm('まだ ' + n + ' 枚だけど、現像する？')) return;
  if(!confirm('フィルム No.' + S.film.no + ' を現像しますか？\n現像すると写真が全部見られるようになります。')) return;
  const overlay = $('developOverlay'), txt = $('devText');
  overlay.classList.remove('hidden');
  const steps = ['現像液につけています…', '像が浮かび上がってきました…', '定着しています…', '乾かしています…'];
  let si = 0; txt.textContent = steps[0];
  const iv = setInterval(() => { si = Math.min(si + 1, steps.length - 1); txt.textContent = steps[si]; }, 750);
  const film = {no: S.film.no, frames: S.film.frames.slice(), developedAt: Date.now()};
  S.films.push(film);
  S.film = {no: S.film.no + 1, frames: []};
  saveLocal();
  await pushFields({films: S.films, film: S.film});
  addSystemMessage('🎞 フィルム No.' + film.no + ' が現像できた！アルバムで見てね');
  sendPushToPartner('film', '🎞 フィルム No.' + film.no + ' が現像できたよ！');
  setTimeout(() => {
    clearInterval(iv); overlay.classList.add('hidden');
    switchPage('album'); openAlbumFilm(film.no);
  }, 3000);
}

/* ---------- 削除（写真・フィルム） ---------- */
async function deleteMediaCompletely(mediaId){
  try{
    const ref = roomRef().collection('media').doc(mediaId);
    const chunks = await ref.collection('chunks').get();
    for(const ch of chunks.docs) await ch.ref.delete();
    await ref.delete();
  }catch(e){ console.warn('media delete failed', e); }
}
async function deleteFrame(frameId){
  const idx = S.film.frames.findIndex(f => f.id === frameId);
  if(idx < 0) return;
  if(!confirm((idx + 1) + '枚目の写真を削除しますか？\n現像前なので中身は確認できません。削除すると元に戻せません。')) return;
  S.film.frames.splice(idx, 1);
  S.filmDeletedIds = [...new Set([...(S.filmDeletedIds || []), frameId])].slice(-300);
  saveLocal(); renderFilm();
  await pushFields({film: S.film, filmDeletedIds: S.filmDeletedIds});
  deleteMediaCompletely(frameId);
  addSystemMessage('🗑 ' + myName() + ' が写真を1枚削除した');
  showToast('削除したよ');
}
async function deleteCurrentFilm(){
  const n = S.film.frames.length;
  if(n === 0) return;
  if(!confirm('フィルム No.' + S.film.no + '（' + n + '枚）を削除しますか？\n撮った写真がすべて消えて、新しいフィルムになります。')) return;
  if(!confirm('本当に削除しますか？元に戻せません。')) return;
  const ids = S.film.frames.map(f => f.id);
  S.filmDeletedIds = [...new Set([...(S.filmDeletedIds || []), ...ids])].slice(-300);
  const no = S.film.no;
  S.film = {no: no + 1, frames: []};
  saveLocal(); renderFilm();
  await pushFields({film: S.film, filmDeletedIds: S.filmDeletedIds});
  for(const id of ids) deleteMediaCompletely(id);
  addSystemMessage('🗑 フィルム No.' + no + ' が削除されました');
  showToast('フィルムを削除したよ');
}
async function deleteAlbumFilm(){
  const no = viewerState.filmNo;
  const film = S.films.find(f => f.no === no);
  if(!film) return;
  if(!confirm('フィルム No.' + no + '（' + film.frames.length + '枚）を削除しますか？\nアルバムから写真がすべて消えます。')) return;
  if(!confirm('本当に削除しますか？元に戻せません。')) return;
  const ids = film.frames.map(f => f.id);
  S.deletedFilmNos = [...new Set([...(S.deletedFilmNos || []), no])].slice(-100);
  S.films = S.films.filter(f => f.no !== no);
  saveLocal();
  await pushFields({films: S.films, deletedFilmNos: S.deletedFilmNos});
  for(const id of ids) deleteMediaCompletely(id);
  addSystemMessage('🗑 フィルム No.' + no + ' が削除されました');
  renderAlbumList();
  showToast('フィルムを削除したよ');
}

/* ---------- アルバムの削除 ---------- */
async function deleteAlbumPhoto(){
  const film = S.films.find(f => f.no === viewerState.filmNo);
  if(!film) return;
  const fr = film.frames[viewerState.idx];
  if(!fr) return;
  if(!confirm('この写真をアルバムから削除しますか？\n相手のアルバムからも消えます。元に戻せません。')) return;
  S.albumDeletedIds = [...new Set([...(S.albumDeletedIds || []), fr.id])].slice(-300);
  film.frames = film.frames.filter(x => x.id !== fr.id);
  let filmGone = false;
  if(film.frames.length === 0){
    S.deletedFilmNos = [...new Set([...(S.deletedFilmNos || []), film.no])].slice(-100);
    S.films = S.films.filter(f => f.no !== film.no);
    filmGone = true;
  }
  saveLocal();
  await pushFields({films: S.films, albumDeletedIds: S.albumDeletedIds, deletedFilmNos: S.deletedFilmNos});
  deleteMediaCompletely(fr.id);
  addSystemMessage('🗑 ' + myName() + ' がアルバムの写真を1枚削除した');
  $('viewer').classList.add('hidden');
  if(filmGone) renderAlbumList(); else openAlbumFilm(film.no);
  showToast('削除したよ');
}
async function deleteWholeAlbum(){
  if(!S.films.length) return;
  const total = S.films.reduce((a, f) => a + (f.frames || []).length, 0);
  if(!confirm('アルバムをすべて削除しますか？\nフィルム ' + S.films.length + '本・写真 ' + total + '枚が全部消えます。相手のアルバムからも消えます。')) return;
  if(!confirm('本当に削除しますか？元に戻せません。')) return;
  const ids = [];
  S.films.forEach(f => { (f.frames || []).forEach(fr => ids.push(fr.id)); });
  S.deletedFilmNos = [...new Set([...(S.deletedFilmNos || []), ...S.films.map(f => f.no)])].slice(-100);
  S.albumDeletedIds = [...new Set([...(S.albumDeletedIds || []), ...ids])].slice(-300);
  S.films = [];
  saveLocal();
  await pushFields({films: S.films, albumDeletedIds: S.albumDeletedIds, deletedFilmNos: S.deletedFilmNos});
  for(const id of ids) deleteMediaCompletely(id);
  addSystemMessage('🗑 アルバムがすべて削除されました');
  renderAlbumList();
  showToast('アルバムを削除したよ');
}

/* ---------- アルバム ---------- */
let viewerState = {filmNo: null, idx: 0};
function renderAlbumList(){
  const el = $('albumList'); if(!el) return;
  $('albumDetail').classList.add('hidden'); el.classList.remove('hidden');
  $('albumWipeBtn').classList.toggle('hidden', !S.films.length);
  if(!S.films.length){ el.innerHTML = '<div class="card"><p class="muted">まだ現像したフィルムはないよ。フィルムを撮って現像してみてね。</p></div>'; return; }
  el.innerHTML = '';
  S.films.slice().sort((a, b) => b.no - a.no).forEach(f => {
    const btn = document.createElement('button');
    btn.className = 'album-item';
    btn.innerHTML = '<img alt="" id="cover-' + f.no + '"><span><span class="ai-t">フィルム No.' + f.no + '</span><br><span class="muted">' + f.frames.length + '枚 ・ ' + fmtDate(f.developedAt) + ' 現像</span></span>';
    btn.onclick = () => openAlbumFilm(f.no);
    el.appendChild(btn);
    if(f.frames.length) getMediaMeta(f.frames[0].id).then(meta => { const img = $('cover-' + f.no); if(img && meta && meta.thumb) img.src = meta.thumb; });
  });
}
async function openAlbumFilm(no){
  const film = S.films.find(f => f.no === no); if(!film) return;
  viewerState.filmNo = no;
  $('albumList').classList.add('hidden');
  $('albumDetail').classList.remove('hidden');
  $('albumDetailTitle').textContent = 'フィルム No.' + no + '（' + film.frames.length + '枚）';
  const grid = $('albumGrid'); grid.innerHTML = '';
  film.frames.forEach((fr, i) => {
    const img = document.createElement('img');
    img.alt = (i + 1) + '枚目';
    img.onclick = () => openViewer(i);
    grid.appendChild(img);
    getMediaMeta(fr.id).then(meta => { if(meta && meta.thumb) img.src = meta.thumb; });
  });
}
async function openViewer(idx){
  const film = S.films.find(f => f.no === viewerState.filmNo); if(!film) return;
  viewerState.idx = Math.max(0, Math.min(idx, film.frames.length - 1));
  const fr = film.frames[viewerState.idx];
  $('viewer').classList.remove('hidden');
  $('viewerImg').src = '';
  $('viewerInfo').textContent = (viewerState.idx + 1) + ' / ' + film.frames.length + ' ・ ' + (fr.name || '') + ' ・ ' + fmtTime(fr.ts);
  const url = await getMediaFull(fr.id);
  if(url) $('viewerImg').src = url;
}

/* ---------- 描画まとめ ---------- */
function renderAll(){
  if(!S.room) return;
  renderFilm(); renderChat(); renderBadge();
  $('partnerNameText').textContent = partnerName();
  $('myEmailText').textContent = S.email || '—';
  $('shareCode').textContent = S.room.toUpperCase();
  if(document.activeElement !== $('moreName')) $('moreName').value = myName();
  renderPushState();
}

/* ---------- 自動更新 ---------- */
async function checkAppUpdate(){
  try{
    const res = await fetch('version.json?ts=' + Date.now(), {cache: 'no-store'});
    if(!res.ok) return;
    const j = await res.json();
    if(!j || !j.version || j.version === APP_VERSION) return;
    const inp = $('chatInput');
    if(inp && (document.activeElement === inp || inp.value.trim())) return; // 入力中は邪魔しない
    let attempts = {};
    try{ attempts = JSON.parse(localStorage.getItem('genzo_update_attempts') || '{}'); }catch(e){}
    const att = attempts[j.version] || {n: 0, t: 0};
    if(att.n >= 4 || Date.now() - att.t < 60000) return;
    attempts[j.version] = {n: att.n + 1, t: Date.now()};
    try{ localStorage.setItem('genzo_update_attempts', JSON.stringify(attempts)); }catch(e){}
    const url = new URL(location.href); url.searchParams.set('u', String(Date.now()));
    location.replace(url.toString());
  }catch(e){}
}
setInterval(checkAppUpdate, 30000);
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible'){ checkAppUpdate(); touchMember(false); } });
setTimeout(checkAppUpdate, 4000);

/* ---------- 初期化・イベント ---------- */
let pendingInvite = '';
try{ pendingInvite = (new URLSearchParams(location.search).get('invite') || '').toLowerCase(); }catch(e){}
function init(){
  loadLocal();
  $('versionText').textContent = APP_VERSION;
  registerSW();
  $('authLogin').onclick = doLogin;
  $('authSignup').onclick = doSignup;
  $('authGoogle').onclick = doGoogle;
  $('roomCreate').onclick = () => createRoom().catch(e => { $('roomMsg').textContent = '作れませんでした（' + ((e && e.code) || 'error') + '）'; });
  $('roomJoin').onclick = () => joinRoom($('roomCodeInput').value);
  $('logoutBtn1').onclick = doLogout;
  $('logoutBtn2').onclick = doLogout;
  $('leaveRoom').onclick = () => { if(confirm('部屋を出ますか？（データは消えません）')) leaveRoom(); };
  document.querySelectorAll('.bottomnav button[data-page]').forEach(b => b.onclick = () => switchPage(b.dataset.page));
  $('gearBtn').onclick = () => switchPage('more');
  $('partnerBtn').onclick = () => switchPage('more');
  $('chatSend').onclick = sendChat;
  $('chatInput').addEventListener('keydown', e => { if(e.key === 'Enter' && !e.shiftKey){ e.preventDefault(); sendChat(); } });
  $('camBtn').onclick = () => $('shootInput').click();
  $('filmCard').onclick = () => $('shootInput').click();
  $('shootInput').addEventListener('change', e => { const f = e.target.files && e.target.files[0]; onShootFile(f); });
  $('developBtn').onclick = doDevelop;
  $('deleteFilmBtn').onclick = deleteCurrentFilm;
  $('albumDeleteBtn').onclick = deleteAlbumFilm;
  $('viewerDelete').onclick = deleteAlbumPhoto;
  $('albumWipeBtn').onclick = deleteWholeAlbum;
  $('albumBack').onclick = renderAlbumList;
  $('viewerClose').onclick = () => $('viewer').classList.add('hidden');
  $('viewerPrev').onclick = () => openViewer(viewerState.idx - 1);
  $('viewerNext').onclick = () => openViewer(viewerState.idx + 1);
  $('saveName').onclick = () => { S.name = $('moreName').value.trim(); saveLocal(); touchMember(true); renderAll(); showToast('名前を保存したよ'); };
  $('copyInvite').onclick = async () => {
    const link = APP_URL + '?invite=' + S.room;
    try{ await navigator.clipboard.writeText(link); $('shareMsg').textContent = '招待リンクをコピーしたよ'; }
    catch(e){ $('shareMsg').textContent = link; }
  };
  $('pushEnable').onclick = enablePush;
  if(!firebaseReady || !auth){ $('authMsg').textContent = 'Firebaseに接続できませんでした'; return; }
  auth.onAuthStateChanged(async user => {
    if(!authReady){
      authReady = true;
      if(user){
        S.uid = user.uid; S.email = user.email || ''; saveLocal();
        if(S.room){ enterMain(); }
        else if(pendingInvite){ showView('room'); const ok = await joinRoom(pendingInvite); if(!ok) showView('room'); }
        else showView('room');
      }else{ showView('auth'); }
      return;
    }
    if(user){
      S.uid = user.uid; S.email = user.email || ''; saveLocal();
      if(S.room){ if(!syncStarted) enterMain(); }
      else if(pendingInvite){ joinRoom(pendingInvite); }
      else showView('room');
    }
  });
}
document.addEventListener('DOMContentLoaded', init);
