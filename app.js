'use strict';
/* film — 一緒に書く日記×アルバムアプリ */
const APP_VERSION = '1.8.1';
const CONFIG = {maxPhotos: 10};
const firebaseConfig = {apiKey: "AIzaSyCfqydG9N6dbmB9mz32TJCeTmrqdr1nb-8", authDomain: "futari-infinity.firebaseapp.com", projectId: "futari-infinity", storageBucket: "futari-infinity.firebasestorage.app", messagingSenderId: "1043800474616", appId: "1:1043800474616:web:e9d37610254433acba4c0d"};
const VAPID_PUBLIC_KEY = 'BFGIWbjGRxoX3x2YW-Hdvy6rgBHcwZmWr1Qc--fFjkbexO6cdHND97EMShgJ3NuWL0ijfKZGbbEhwiWbZI7Wo9k';
const PUSH_WORKER_URL = 'https://eternity-push.eternity-73a2e8d5.workers.dev';
const APP_URL = 'https://myfilm.us.ci/';

const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid2 = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
const fmtDate = ts => { const d = new Date(ts || 0); return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate(); };
const fmtTime = ts => { const d = new Date(ts || 0); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const DOW = ['日', '月', '火', '水', '木', '金', '土'];
const pad2 = n => String(n).padStart(2, '0');
const dateStrOf = d => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
const todayStr = () => dateStrOf(new Date());
const dateLabel = ds => { const p = String(ds || '').split('-'); if(p.length !== 3) return ds || ''; const d = new Date(+p[0], +p[1] - 1, +p[2]); return (+p[1]) + '/' + (+p[2]) + '（' + DOW[d.getDay()] + '）'; };

let toastTimer = null;
function showToast(msg){
  const t = $('toast'); if(!t) return;
  t.textContent = msg; t.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2600);
}
let lastSyncToastAt = 0;
function notifySyncProblem(msg){
  const now = Date.now();
  if(now - lastSyncToastAt < 12000) return;
  lastSyncToastAt = now;
  showToast(msg);
}

/* ---------- 状態 ---------- */
const LS_KEY = 'genzo_state_v1';
let S = {uid:'', email:'', name:'', avatar:'', birth:'', theme:'pastel', themeChosen:false, bgImage:'', room:'', friendCode:'', coins:null, coinLog:[], items:[], frame:'', equipped:{frame:'',nameColor:'',bubble:'',title:'',buddy:'',bg:''}, lastBonus:'', coinGifts:{}, gifts:{}, dailyQ:null, qState:null, qPacks:{}, walletLog:[], loginBonus:null, entries:[], members:{}, pushSubs:{}, lastRead:{}, reminders:{}, typing:{}, anniversary:'', roomType:'', homeNotes:{}, qNudge:null, roomPlay:null, roomName:'', memos:{}};
let localPreview = false;
function saveLocal(){ try{ localStorage.setItem(LS_KEY, JSON.stringify(S)); }catch(e){} }
function loadLocal(){ try{ const j = JSON.parse(localStorage.getItem(LS_KEY) || 'null'); if(j && typeof j === 'object'){ const keep = {uid:j.uid||'', email:j.email||'', name:j.name||'', avatar:j.avatar||'', birth:j.birth||'', theme:j.theme||'pastel', themeChosen:!!j.themeChosen, bgImage:j.bgImage||'', room:j.room||'', friendCode:j.friendCode||'', members:j.members||{}, pushSubs:j.pushSubs||{}, lastRead:j.lastRead||{}, reminders:j.reminders||{}, typing:j.typing||{}}; S = Object.assign(S, keep); maybeAdoptSumoneTheme(); } }catch(e){} }
function maybeAdoptSumoneTheme(){
  if(S.themeChosen) return;
  if(!S.theme || S.theme === 'dark'){
    S.theme = 'pastel';
    saveLocal();
  }
}
function myName(){ const m = S.members && S.members[S.uid]; return (m && m.name) || S.name || (S.email ? S.email.split('@')[0] : 'あなた'); }
function partnerUid(){
  const ms = S.members || {}; let best = '', bestSeen = -1;
  Object.keys(ms).forEach(k => { const m = ms[k] || {}; if(k !== S.uid && (m.email || '') !== (S.email || '') && (m.lastSeen || 0) > bestSeen){ best = k; bestSeen = m.lastSeen || 0; } });
  return best;
}
function currentRoomType(){
  if(S.roomType) return S.roomType;
  const r = (typeof myRooms !== 'undefined' ? myRooms : []).find(x => x.code === S.room);
  return (r && r.roomType) || '';
}
function isLoverRoom(){ return currentRoomType() === 'lover'; }
function roomHasAnniversary(){ return currentRoomType() !== 'friend'; }
function isGroup(){ return otherUids().length >= 2; }
function roomUsesGroupWording(){ return currentRoomType() === 'group' || isGroup(); }
function weWord(){ return roomUsesGroupWording() ? 'みんな' : 'ふたり'; }
function fallbackOtherLabel(){ return roomUsesGroupWording() ? 'メンバー' : '相手'; }
function partnerName(){ const p = partnerUid(); const m = p && S.members[p]; return (m && m.name) || fallbackOtherLabel(); }
function otherUids(){ return Object.keys(S.members || {}).filter(k => k !== S.uid); }
function memberLabel(uid){ const m = S.members && S.members[uid]; return (m && m.name) || 'メンバー'; }
function othersLabel(){
  const os = otherUids();
  if(!os.length) return fallbackOtherLabel();
  return os.map(k => memberLabel(k)).join('、');
}
function anniversaryCopy(){
  const lover = isLoverRoom() && !roomUsesGroupWording();
  const group = roomUsesGroupWording();
  return {
    label: lover ? 'ふたりの記念日' : (group ? '部屋の記念日' : '記念日'),
    help: lover
      ? '記念日を入れると、ホームに付き合った日数と次の記念日までの日数が出るよ。'
      : '記念日を入れると、ホームに一緒に過ごした日数と次の記念日までの日数が出るよ。',
    emptySub: lover
      ? '設定の「部屋」から、ふたりの記念日を入れられるよ'
      : (group ? '設定の「部屋」から、部屋の記念日を入れられるよ' : '設定の「部屋」から、記念日を入れられるよ'),
    daysPrefix: lover ? '付き合って ' : '一緒に ',
    calLabel: lover ? '💞 ふたりの記念日' : (group ? '🎉 部屋の記念日' : '📅 記念日')
  };
}
function applyRoomWording(){
  const block = $('anniversaryBlock'); if(block) block.classList.toggle('hidden', !roomHasAnniversary());
  const copy = anniversaryCopy();
  const lab = $('anniversaryLabel'); if(lab) lab.textContent = copy.label;
  const msg = $('anniversaryMsg');
  if(msg && /記念日を入れると/.test(msg.textContent || '')) msg.textContent = copy.help;
}
function othersAvatarHtml(){
  const os = otherUids();
  if(os.length === 1) return avaInner(os[0], memberLabel(os[0]));
  if(os.length >= 2) return '👥';
  return '🎞';
}

/* ---------- Firebase ---------- */
let auth = null, db = null, firebaseReady = false, authReady = false;
try{
  if(window.firebase && firebase.apps.length === 0) firebase.initializeApp(firebaseConfig);
  auth = firebase.auth(); db = firebase.firestore(); firebaseReady = true;
}catch(e){ console.warn('firebase init failed', e); try{ showToast('Firebaseに接続できませんでした'); }catch(e2){} }
const roomRef = () => db.collection('diaryrooms').doc(S.room);
const entriesRef = () => roomRef().collection('entries');
const messagesRef = () => roomRef().collection('messages');

const bootAt = Date.now();

/* ---------- 画面切り替え ---------- */
function showView(name){
  ['splash','auth','profile','room','main'].forEach(v => $('view-' + v).classList.toggle('hidden', v !== name));
}
function switchPage(name){
  // 以前は talks を chat に書き換えてトーク一覧を飛ばしていた。一覧を出すため、その書き換えはやめた。
  document.querySelectorAll('.page').forEach(p => p.classList.toggle('active', p.id === 'page-' + name));
  document.querySelectorAll('.bottomnav button').forEach(b => b.classList.toggle('active', b.dataset.page === name || (name === 'chat' && b.dataset.page === 'talks') || (name === 'shop' && b.dataset.page === 'more') || (name === 'album' && b.dataset.page === 'home')));
  document.querySelector('main').scrollTop = 0;
  if(name === 'home'){ homeAnimPending = true; renderTimeline(); renderHomeRooms(); renderHomeAnniversary(); renderHomeDaily(); renderHomeNotes(); renderHomeAlbum(); renderHomeNextMemo(); fetchMyRooms().then(() => { try{ renderHomeDaily(); renderHomeNotes(); renderHomeRooms(); renderHomeAnniversary(); renderHomeAlbum(); renderHomeNextMemo(); }catch(e){} }); maybeShowBonus(); }
  if(name === 'album'){ renderAlbum(); }
  if(name === 'cal'){ calAnimPending = true; renderCalendar(); renderHomeRooms(); renderCalTimeline(); fetchMyRooms().then(() => { try{ renderHomeRooms(); }catch(e){} }); }
  if(name === 'more'){ renderSettingsHead(); renderFontBtns(); renderPinSettings(); renderCoinCard(); renderDressUp(); renderMemberMoney(); applyRoomWording(); const anniInput = $('anniversaryInput'); if(anniInput && document.activeElement !== anniInput) anniInput.value = S.anniversary || ''; fetchMyRooms().then(() => { try{ renderRoomSettings(); renderSettingsHead(); applyRoomWording(); renderHomeAnniversary(); }catch(e){} }); if(!localPreview){ ensureFriendCode(); loadFriendsData(); } }
  if(name === 'questions'){ renderQuestionsPage(); }
  if(name === 'shop'){ shopAnimPending = true; renderShop(); }
  if(name === 'talks'){ talkAnimPending = true; renderTalkList(); fetchMyRooms().then(() => { try{ renderTalkList(); }catch(e){} }); loadFriendsData().then(() => { try{ renderTalkList(); }catch(e){} }); }
  document.body.classList.toggle('chat-full', name === 'chat');
  if(name === 'chat'){ renderChat(); scrollChatBottom(); markChatRead(); setOtherInputsDisabled(true); renderTyping(); if(typingTimer) clearInterval(typingTimer); typingTimer = setInterval(renderTyping, 2000); }
  else { setOtherInputsDisabled(false); if(typingTimer){ clearInterval(typingTimer); typingTimer = null; } }
}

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
let pendingSignup = null;
let pendingSuAvatar = '';
async function doSignup(){
  const name = ($('suName').value || '').trim();
  const email = ($('suEmail').value || '').trim();
  const pass = $('suPass').value, pass2 = $('suPass2').value;
  const msg = $('suMsg');
  if(!name){ msg.textContent = '名前を入れてね'; return; }
  if(!email || !pass){ msg.textContent = 'メールアドレスとパスワードを入れてね'; return; }
  if(pass.length < 6){ msg.textContent = 'パスワードは6文字以上にしてね'; return; }
  if(pass !== pass2){ msg.textContent = 'パスワードが一致しません。もう一度確認してね'; return; }
  if(!auth){ msg.textContent = '読み込み中…少し待ってからもう一度押してね'; return; }
  pendingSignup = {name, birth: ($('suBirth').value || ''), avatar: pendingSuAvatar || ''};
  const btn = $('suSubmit');
  if(btn){ btn.disabled = true; btn.textContent = '登録中…'; }
  msg.textContent = '登録中…';
  try{
    await Promise.race([
      auth.createUserWithEmailAndPassword(email, pass),
      new Promise((_, rej) => setTimeout(() => rej({code: 'timeout'}), 15000))
    ]);
    showToast('登録できたよ');
    const u = auth.currentUser;
    if(u){
      if(S.uid && S.uid !== u.uid){ S.room = ''; }
      S.uid = u.uid; S.email = u.email || email;
      applyPendingSignup();
      saveLocal();
      enterMain();
    }
  }catch(e){
    pendingSignup = null;
    msg.textContent = (e && e.code === 'timeout') ? '通信が遅いみたい。もう一度押してみて' : authErrorText(e);
  }
  if(btn){ btn.disabled = false; btn.textContent = '登録する'; }
}
function applyPendingSignup(){
  if(!pendingSignup) return;
  S.name = pendingSignup.name;
  if(pendingSignup.avatar) S.avatar = pendingSignup.avatar;
  if(pendingSignup.birth) S.birth = pendingSignup.birth;
  pendingSignup = null;
  saveLocal();
  saveUserProfile();
}
async function doGoogle(){
  try{ await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }
  catch(e){ $('authMsg').textContent = authErrorText(e); }
}
async function doForgotPassword(){
  const email = ($('authEmail').value || '').trim();
  const msg = $('authMsg');
  if(!email){ msg.textContent = '先にメールアドレスを入れてね'; return; }
  if(!auth){ msg.textContent = '読み込み中…少し待ってからもう一度押してね'; return; }
  try{
    await auth.sendPasswordResetEmail(email);
    msg.textContent = '再設定用のメールを送ったよ。届かないときは迷惑メールも見てね';
  }catch(e){
    const c = (e && e.code) || '';
    if(c.includes('invalid-email')) msg.textContent = 'メールアドレスの形式が違います';
    else if(c.includes('too-many-requests')) msg.textContent = '送信が続いたみたい。少し待ってからもう一度試してね';
    else msg.textContent = '再設定メールを送れませんでした（' + (c || 'unknown') + '）';
  }
}
async function doLogout(){
  stopSync();
  try{ await auth.signOut(); }catch(e){}
  S.uid = ''; S.room = ''; S.friendCode = ''; friendCodeEnsured = false; myRooms = []; friendRequests = []; friendsList = []; roomInvites = []; saveLocal(); showView('auth');
}

/* ---------- 部屋 ---------- */
async function restoreRoomByUid(){
  try{
    const q = await db.collection('diaryrooms').where('members.' + S.uid + '.lastSeen', '>', 0).get();
    if(q.empty) return false;
    let best = '', bestUpd = -1, bestDm = '', bestDmUpd = -1;
    q.docs.forEach(d => { const data = d.data() || {}; if(data.deletedAt) return; const u = data.updatedAt || 0;
      if(isDmRoom({type: data.type, code: d.id})){ if(u > bestDmUpd){ bestDmUpd = u; bestDm = d.id; } }
      else if(u > bestUpd){ bestUpd = u; best = d.id; } });
    if(!best) best = bestDm;
    if(!best) return false;
    S.room = best; saveLocal(); return true;
  }catch(e){ console.warn('restore room failed', e); showToast('部屋の復元に失敗したよ。通信を確認してね'); return false; }
}

let myRooms = [];
let homeAnimPending = true, talkAnimPending = true, calAnimPending = true;
async function fetchMyRooms(){
  if(localPreview) return myRooms;
  try{
    const q = await db.collection('diaryrooms').where('members.' + S.uid + '.lastSeen', '>', 0).get();
    myRooms = q.docs.filter(d => !(d.data() || {}).deletedAt).map(d => { const data = d.data() || {}; return {code: d.id, owner: data.owner || '', members: data.members || {}, createdAt: data.createdAt || 0, updatedAt: data.updatedAt || 0, lastMsg: data.lastMsg || null, lastRead: data.lastRead || {}, type: data.type || '', roomType: data.roomType || '', roomName: data.roomName || '', dailyQ: data.dailyQ || null}; });
    myRooms.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    const cur = myRooms.find(r => r.code === S.room);
    if(cur && cur.roomType) S.roomType = cur.roomType;
  }catch(e){ if(S.uid) showToast('部屋一覧を読めなかったよ'); }
  return myRooms;
}
function roomDisplayName(r){
  if(r && r.roomName) return r.roomName;
  const names = Object.values((r && r.members) || {}).map(m => (m && m.name) || '').filter(Boolean);
  return names.length ? names.join(' & ') : '（メンバーなし）';
}
function nextMainRoom(excludeCode){
  return myRooms.find(r => r.code !== excludeCode && !isDmRoom(r)) || myRooms.find(r => r.code !== excludeCode) || null;
}
function activateRoom(code){
  stopSync();
  S.room = code; S.entries = []; S.members = {}; S.pushSubs = {}; S.lastRead = {}; S.typing = {}; S.reminders = {}; S.dailyQ = null; S.qState = null; S.qPacks = {}; S.walletLog = []; S.coinGifts = {}; S.gifts = {}; S.anniversary = ''; S.roomType = ''; S.homeNotes = {}; S.qNudge = null; S.roomPlay = null; S.roomName = ''; S.memos = {}; memoEditing = null; chatMessages = [];
  if(localPreview) applyPreviewRoom(code);
  skipKickCheckUntil = Date.now() + 20000;
  saveLocal();
  enterMain();
}
function switchRoom(code){
  if(!code || code === S.room) return;
  activateRoom(code);
  showToast('部屋を切り替えたよ');
}
async function deleteMyRoom(code){
  if(!confirm('この部屋を削除しますか？\n日記・写真・チャットは見られなくなります。\n7日以内なら、運営に問い合わせで復元できます。')) return;
  try{ await db.collection('diaryrooms').doc(code).update({deletedAt: Date.now(), deletedBy: S.uid, updatedAt: Date.now()}); }catch(e){ showToast('削除できませんでした'); return; }
  myRooms = myRooms.filter(x => x.code !== code);
  showToast('部屋を削除したよ');
  if(S.room === code){
    const next = nextMainRoom(code);
    if(next) activateRoom(next.code);
    else { stopSync(); S.room = ''; S.entries = []; S.members = {}; saveLocal(); enterMain(); }
  }
  renderRoomSettings();
}

/* ---------- 友達 ---------- */
let friendRequests = [], friendsList = [], roomInvites = [], friendCodeEnsured = false;
function genFriendCode(){ const chars = 'abcdefghjkmnpqrstuvwxyz23456789'; let c = ''; for(let i = 0; i < 8; i++) c += chars[Math.floor(Math.random() * chars.length)]; return c; }
function userAvaHtml(avatar, name){ return avatar ? '<img src="' + avatar + '" alt="">' : esc((name || '？').slice(0, 1)); }
function syncPublicProfile(){
  if(!db || !S.uid || !S.friendCode) return;
  const data = {uid: S.uid, name: myName(), avatar: S.avatar || '', updatedAt: Date.now()};
  const sub = (S.pushSubs || {})[S.uid];
  if(sub) data.pushSub = sub;
  db.collection('publicProfiles').doc(S.friendCode).set(data, {merge: true}).catch(() => {});
}
async function ensureFriendCode(){
  if(!db || !S.uid || friendCodeEnsured) return;
  try{
    if(S.friendCode){
      const ex = await db.collection('publicProfiles').doc(S.friendCode).get();
      if(!ex.exists || ((ex.data() || {}).uid !== S.uid)) S.friendCode = '';
    }
    if(!S.friendCode){
      const snap = await db.collection('users').doc(S.uid).get();
      const d = snap.exists ? (snap.data() || {}) : {};
      if(d.friendCode){
        const ex2 = await db.collection('publicProfiles').doc(d.friendCode).get();
        if(ex2.exists && ((ex2.data() || {}).uid === S.uid)) S.friendCode = d.friendCode;
      }
    }
    if(!S.friendCode){
      for(let i = 0; i < 5; i++){
        const code = genFriendCode();
        const ref = db.collection('publicProfiles').doc(code);
        const ex3 = await ref.get();
        if(ex3.exists) continue;
        await ref.set({uid: S.uid, name: myName(), avatar: S.avatar || '', updatedAt: Date.now()});
        S.friendCode = code;
        break;
      }
      saveLocal();
      if(S.friendCode) saveUserProfile();
    }else{
      saveLocal();
      syncPublicProfile();
    }
    friendCodeEnsured = true;
  }catch(e){ /* ルール未反映の間は静かに失敗 */ }
  renderFriends();
}
async function loadFriendsData(){
  if(!db || !S.uid) return;
  try{
    const base = db.collection('users').doc(S.uid);
    const rs = await Promise.all([base.collection('friendRequests').get(), base.collection('friends').get(), base.collection('roomInvites').get()]);
    friendRequests = rs[0].docs.map(d => Object.assign({uid: d.id}, d.data() || {}));
    friendsList = rs[1].docs.map(d => Object.assign({uid: d.id}, d.data() || {}));
    roomInvites = rs[2].docs.map(d => Object.assign({id: d.id}, d.data() || {}));
  }catch(e){ /* ルール未反映 */ }
  renderFriends();
  try{ renderTalkList(); }catch(e){}
}
function friendRowHtml(avatar, name, sub, buttons){
  return '<div class="room-item"><div class="chat-ava sm">' + userAvaHtml(avatar, name) + '</div><div class="room-item-main"><b>' + esc(name || 'メンバー') + '</b>' + (sub ? '<br><span class="muted">' + esc(sub) + '</span>' : '') + '</div>' + buttons + '</div>';
}
function renderFriends(){
  const mc = $('myFriendCode'); if(mc) mc.textContent = S.friendCode ? S.friendCode.toUpperCase() : '発行中…';
  const tmc = $('talkMyFriendCode'); if(tmc) tmc.textContent = S.friendCode ? S.friendCode.toUpperCase() : '発行中…';
  const reqHtml = friendRequests.length ? '<p class="muted" style="margin-top:12px">友達申請が届いてるよ</p>' + friendRequests.map(r =>
    friendRowHtml(r.avatar, r.name, '', '<button class="small secondary" data-fr-accept="' + esc(r.uid) + '">承認</button><button class="small secondary" data-fr-reject="' + esc(r.uid) + '">拒否</button>')
  ).join('') : '';
  [$('friendRequestsBlock'), $('talkFriendRequestsBlock')].forEach(rq => {
    if(!rq) return;
    rq.innerHTML = reqHtml;
    rq.querySelectorAll('[data-fr-accept]').forEach(b => b.onclick = () => acceptFriendRequest(b.dataset.frAccept).catch(() => showToast('できませんでした')));
    rq.querySelectorAll('[data-fr-reject]').forEach(b => b.onclick = () => rejectFriendRequest(b.dataset.frReject).catch(() => showToast('できませんでした')));
  });
  const ri = $('roomInvitesBlock');
  if(ri){
    ri.innerHTML = roomInvites.length ? '<p class="muted" style="margin-top:12px">部屋に招待されてるよ</p>' + roomInvites.map(r =>
      friendRowHtml('', r.roomName || '部屋', (r.fromName || 'メンバー') + ' からの招待', '<button class="small secondary" data-ri-accept="' + esc(r.id) + '">参加</button><button class="small secondary" data-ri-reject="' + esc(r.id) + '">断る</button>')
    ).join('') : '';
    ri.querySelectorAll('[data-ri-accept]').forEach(b => b.onclick = () => acceptRoomInvite(b.dataset.riAccept).catch(() => showToast('参加できませんでした')));
    ri.querySelectorAll('[data-ri-reject]').forEach(b => b.onclick = () => rejectRoomInvite(b.dataset.riReject).catch(() => showToast('できませんでした')));
  }
  const tsl = $('talkFriendStartList');
  if(tsl){
    tsl.innerHTML = friendsList.length ? friendsList.map(f =>
      friendRowHtml(f.avatar, f.name, '', '<button class="small secondary" data-talk-start="' + esc(f.uid) + '">トーク</button>')
    ).join('') : '<p class="muted">まだ友達がいないよ。下のフレンドコードで追加してね</p>';
    tsl.querySelectorAll('[data-talk-start]').forEach(b => b.onclick = () => { const f = friendsList.find(x => x.uid === b.dataset.talkStart); if(f) openFriendTalk(f); });
  }
  const fl = $('friendsList');
  if(fl){
    fl.innerHTML = friendsList.length ? friendsList.map(f =>
      friendRowHtml(f.avatar, f.name, '', '<button class="small secondary" data-f-invite="' + esc(f.uid) + '">部屋に招待</button><button class="small secondary danger-btn" data-f-remove="' + esc(f.uid) + '">削除</button>')
    ).join('') : '<p class="muted">まだ友達がいないよ。フレンドコードを交換してみてね</p>';
    fl.querySelectorAll('[data-f-invite]').forEach(b => b.onclick = () => inviteFriendToRoom(b.dataset.fInvite).catch(() => showToast('招待できませんでした')));
    fl.querySelectorAll('[data-f-remove]').forEach(b => b.onclick = () => removeFriend(b.dataset.fRemove).catch(() => showToast('できませんでした')));
  }
}
function wireCopyFriendCode(btnId){
  const b = $(btnId); if(!b) return;
  b.onclick = async () => {
    if(!S.friendCode){ showToast('フレンドコードを発行中…'); return; }
    try{ await navigator.clipboard.writeText(S.friendCode.toUpperCase()); showToast('フレンドコードをコピーしたよ'); }
    catch(e){ showToast(S.friendCode.toUpperCase()); }
  };
}
function wireFriendSearch(inputId, btnId, resultId){
  const btn = $(btnId); if(!btn) return;
  btn.onclick = async () => {
    const box = $(resultId); if(!box) return;
    box.innerHTML = '<p class="muted">探してるよ…</p>';
    try{
      const found = await searchFriendByCode(($(inputId).value || ''));
      if(!found){ box.innerHTML = '<p class="muted">そのコードの人は見つからなかったよ</p>'; return; }
      if(found.uid === S.uid){ box.innerHTML = '<p class="muted">それは自分のコードだよ</p>'; return; }
      if(friendsList.some(f => f.uid === found.uid)){ box.innerHTML = '<p class="muted">' + esc(found.name) + ' とはもう友達だよ</p>'; return; }
      box.innerHTML = friendRowHtml(found.avatar, found.name, 'フレンドコード：' + found.code.toUpperCase(), '<button class="small secondary" data-fr-send="1">友達申請を送る</button>');
      const rb = box.querySelector('[data-fr-send]'); if(rb) rb.onclick = () => sendFriendRequest(found).then(() => { box.innerHTML = '<p class="muted">申請を送ったよ。相手の承認を待ってね</p>'; }).catch(() => showToast('申請を送れませんでした'));
    }catch(e){ box.innerHTML = '<p class="muted">探せなかったよ。コードを確認してね</p>'; }
  };
}
async function searchFriendByCode(code){
  code = String(code || '').trim().toLowerCase();
  if(code.length < 4) return null;
  const snap = await db.collection('publicProfiles').doc(code).get();
  if(!snap.exists) return null;
  const d = snap.data() || {};
  return {code: code, uid: d.uid || '', name: d.name || 'メンバー', avatar: d.avatar || ''};
}
async function sendFriendRequest(target){
  if(!target || !target.uid) return;
  if(target.uid === S.uid){ showToast('それは自分のコードだよ'); return; }
  await db.collection('users').doc(target.uid).collection('friendRequests').doc(S.uid).set({name: myName(), avatar: S.avatar || '', friendCode: S.friendCode || '', ts: Date.now()});
  showToast(target.name + ' に友達申請を送ったよ');
}
async function acceptFriendRequest(uid){
  const req = friendRequests.find(r => r.uid === uid); if(!req) return;
  const now = Date.now();
  await db.collection('users').doc(S.uid).collection('friends').doc(uid).set({name: req.name || 'メンバー', avatar: req.avatar || '', friendCode: req.friendCode || '', since: now});
  await db.collection('users').doc(uid).collection('friends').doc(S.uid).set({name: myName(), avatar: S.avatar || '', friendCode: S.friendCode || '', since: now});
  await db.collection('users').doc(S.uid).collection('friendRequests').doc(uid).delete();
  showToast((req.name || 'メンバー') + ' と友達になったよ');
  loadFriendsData();
}
async function rejectFriendRequest(uid){
  await db.collection('users').doc(S.uid).collection('friendRequests').doc(uid).delete();
  loadFriendsData();
}
async function removeFriend(uid){
  if(!confirm('この友達を削除しますか？')) return;
  await db.collection('users').doc(S.uid).collection('friends').doc(uid).delete();
  try{ await db.collection('users').doc(uid).collection('friends').doc(S.uid).delete(); }catch(e){}
  loadFriendsData();
}
async function inviteFriendToRoom(friendUid){
  if(!S.room){ showToast('先に部屋に入ってね'); return; }
  const roomName = roomDisplayName({members: S.members});
  await db.collection('users').doc(friendUid).collection('roomInvites').doc(S.room + '_' + S.uid).set({roomCode: S.room, roomName: roomName, fromUid: S.uid, fromName: myName(), ts: Date.now()});
  showToast('今の部屋に招待したよ');
}
async function acceptRoomInvite(id){
  const inv = roomInvites.find(r => r.id === id); if(!inv) return;
  const ok = await joinRoom(inv.roomCode);
  if(ok){
    try{ await db.collection('users').doc(S.uid).collection('roomInvites').doc(id).delete(); }catch(e){}
    loadFriendsData();
  }
}
async function rejectRoomInvite(id){
  await db.collection('users').doc(S.uid).collection('roomInvites').doc(id).delete();
  loadFriendsData();
}

let coinSettings = {diary: 100, login: 50, welcome: 1000, comment: 10};
let shopItemsRemote = null;
const DEFAULT_SHOP = [{"id": "frame-pink", "name": "ピンクフレーム", "price": 300, "type": "frame", "value": "frame-pink", "enabled": true}, {"id": "frame-blue", "name": "ブルーフレーム", "price": 300, "type": "frame", "value": "frame-blue", "enabled": true}, {"id": "frame-green", "name": "グリーンフレーム", "price": 300, "type": "frame", "value": "frame-green", "enabled": true}, {"id": "frame-purple", "name": "パープルフレーム", "price": 400, "type": "frame", "value": "frame-purple", "enabled": true}, {"id": "frame-gold", "name": "ゴールドフレーム", "price": 500, "type": "frame", "value": "frame-gold", "enabled": true}, {"id": "frame-sakura", "name": "さくらフレーム", "price": 600, "type": "frame", "value": "frame-sakura", "enabled": true}, {"id": "frame-neon", "name": "ネオンフレーム", "price": 800, "type": "frame", "value": "frame-neon", "enabled": true}, {"id": "frame-rainbow", "name": "レインボーフレーム", "price": 1000, "type": "frame", "value": "frame-rainbow", "enabled": true}, {"id": "nc-pink", "name": "名前カラー・ピンク", "price": 300, "type": "nameColor", "value": "#ff5f9e", "enabled": true}, {"id": "nc-blue", "name": "名前カラー・ブルー", "price": 300, "type": "nameColor", "value": "#4da3ff", "enabled": true}, {"id": "nc-green", "name": "名前カラー・グリーン", "price": 300, "type": "nameColor", "value": "#2e9e5b", "enabled": true}, {"id": "nc-purple", "name": "名前カラー・パープル", "price": 400, "type": "nameColor", "value": "#8b5cf6", "enabled": true}, {"id": "nc-red", "name": "名前カラー・レッド", "price": 400, "type": "nameColor", "value": "#e5484d", "enabled": true}, {"id": "nc-gold", "name": "名前カラー・ゴールド", "price": 800, "type": "nameColor", "value": "#d4a017", "enabled": true}, {"id": "bub-ocean", "name": "吹き出し・オーシャン", "price": 500, "type": "bubble", "value": "ocean", "enabled": true}, {"id": "bub-sunset", "name": "吹き出し・サンセット", "price": 500, "type": "bubble", "value": "sunset", "enabled": true}, {"id": "bub-mint", "name": "吹き出し・ミント", "price": 500, "type": "bubble", "value": "mint", "enabled": true}, {"id": "bub-sakura", "name": "吹き出し・さくら", "price": 600, "type": "bubble", "value": "sakura", "enabled": true}, {"id": "bub-black", "name": "吹き出し・ブラック", "price": 800, "type": "bubble", "value": "black", "enabled": true}, {"id": "bub-gold", "name": "吹き出し・ゴールド", "price": 1000, "type": "bubble", "value": "gold", "enabled": true}, {"id": "title-cat", "name": "称号・🐱 猫マスター", "price": 500, "type": "title", "value": "🐱 猫マスター", "enabled": true}, {"id": "title-star", "name": "称号・⭐ スター", "price": 800, "type": "title", "value": "⭐ スター", "enabled": true}, {"id": "title-flame", "name": "称号・🔥 炎の使い手", "price": 1000, "type": "title", "value": "🔥 炎の使い手", "enabled": true}, {"id": "title-moon", "name": "称号・🌙 夜の住人", "price": 1000, "type": "title", "value": "🌙 夜の住人", "enabled": true}, {"id": "title-sakura", "name": "称号・🌸 桜の精", "price": 1500, "type": "title", "value": "🌸 桜の精", "enabled": true}, {"id": "title-diamond", "name": "称号・💎 ダイヤモンド", "price": 2000, "type": "title", "value": "💎 ダイヤモンド", "enabled": true}, {"id": "title-king", "name": "称号・👑 王様", "price": 3000, "type": "title", "value": "👑 王様", "enabled": true}, {"id": "frame-heart", "name": "ハートフレーム", "price": 900, "type": "frame", "value": "frame-heart", "enabled": true}, {"id": "frame-ice", "name": "アイスフレーム", "price": 900, "type": "frame", "value": "frame-ice", "enabled": true}, {"id": "frame-fire", "name": "炎フレーム", "price": 1200, "type": "frame", "value": "frame-fire", "enabled": true}, {"id": "frame-thunder", "name": "雷フレーム", "price": 1200, "type": "frame", "value": "frame-thunder", "enabled": true}, {"id": "frame-sparkle", "name": "キラキラフレーム", "price": 1500, "type": "frame", "value": "frame-sparkle", "enabled": true}, {"id": "nc-grad-sunset", "name": "名前グラデ・サンセット", "price": 1200, "type": "nameColor", "value": "grad-sunset", "enabled": true}, {"id": "nc-grad-ocean", "name": "名前グラデ・オーシャン", "price": 1200, "type": "nameColor", "value": "grad-ocean", "enabled": true}, {"id": "nc-grad-rainbow", "name": "名前グラデ・レインボー", "price": 1500, "type": "nameColor", "value": "grad-rainbow", "enabled": true}, {"id": "bub-candy", "name": "吹き出し・キャンディ", "price": 700, "type": "bubble", "value": "candy", "enabled": true}, {"id": "bub-forest", "name": "吹き出し・フォレスト", "price": 700, "type": "bubble", "value": "forest", "enabled": true}, {"id": "bub-galaxy", "name": "吹き出し・ギャラクシー", "price": 900, "type": "bubble", "value": "galaxy", "enabled": true}, {"id": "bub-fire", "name": "吹き出し・ファイア", "price": 1200, "type": "bubble", "value": "fire", "enabled": true}, {"id": "title-ramen", "name": "称号・🍜 ラーメン王", "price": 700, "type": "title", "value": "🍜 ラーメン王", "enabled": true}, {"id": "title-gamer", "name": "称号・🎮 ゲーマー", "price": 800, "type": "title", "value": "🎮 ゲーマー", "enabled": true}, {"id": "title-cupid", "name": "称号・💘 恋のキューピッド", "price": 1200, "type": "title", "value": "💘 恋のキューピッド", "enabled": true}, {"id": "title-alien", "name": "称号・👽 宇宙人", "price": 1500, "type": "title", "value": "👽 宇宙人", "enabled": true}, {"id": "title-unicorn", "name": "称号・🦄 ユニコーン", "price": 1500, "type": "title", "value": "🦄 ユニコーン", "enabled": true}, {"id": "title-dragon", "name": "称号・🐉 ドラゴン", "price": 2000, "type": "title", "value": "🐉 ドラゴン", "enabled": true}, {"id": "title-snow", "name": "称号・❄️ 雪の女王", "price": 2000, "type": "title", "value": "❄️ 雪の女王", "enabled": true}, {"id": "title-magma", "name": "称号・🌋 マグマ", "price": 2500, "type": "title", "value": "🌋 マグマ", "enabled": true}, {"id": "gift-star", "name": "⭐ 星を送る", "price": 100, "type": "gift", "value": "⭐", "enabled": true}, {"id": "gift-choco", "name": "🍫 チョコを送る", "price": 200, "type": "gift", "value": "🍫", "enabled": true}, {"id": "gift-flower", "name": "💐 花束を送る", "price": 300, "type": "gift", "value": "💐", "enabled": true}, {"id": "gift-cake", "name": "🎂 ケーキを送る", "price": 500, "type": "gift", "value": "🎂", "enabled": true}, {"id": "gift-ring", "name": "💍 指輪を送る", "price": 2000, "type": "gift", "value": "💍", "enabled": true}, {"id": "theme-sunset", "name": "テーマ・🌇 夕焼け", "price": 1500, "type": "theme", "value": "sunset", "enabled": true}, {"id": "theme-forest", "name": "テーマ・🌲 森", "price": 1500, "type": "theme", "value": "forest", "enabled": true}, {"id": "theme-galaxy", "name": "テーマ・🌌 銀河", "price": 2000, "type": "theme", "value": "galaxy", "enabled": true}, {"id": "buddy-dog", "name": "相棒・🐶 いぬ", "price": 500, "type": "buddy", "value": "🐶", "enabled": true}, {"id": "buddy-cat", "name": "相棒・🐱 ねこ", "price": 500, "type": "buddy", "value": "🐱", "enabled": true}, {"id": "buddy-rabbit", "name": "相棒・🐰 うさぎ", "price": 600, "type": "buddy", "value": "🐰", "enabled": true}, {"id": "buddy-bear", "name": "相棒・🐻 くま", "price": 700, "type": "buddy", "value": "🐻", "enabled": true}, {"id": "buddy-fox", "name": "相棒・🦊 きつね", "price": 800, "type": "buddy", "value": "🦊", "enabled": true}, {"id": "buddy-panda", "name": "相棒・🐼 パンダ", "price": 800, "type": "buddy", "value": "🐼", "enabled": true}, {"id": "buddy-owl", "name": "相棒・🦉 ふくろう", "price": 1000, "type": "buddy", "value": "🦉", "enabled": true}, {"id": "buddy-alien", "name": "相棒・👾 インベーダー", "price": 1200, "type": "buddy", "value": "👾", "enabled": true}, {"id": "buddy-robot", "name": "相棒・🤖 ロボット", "price": 1500, "type": "buddy", "value": "🤖", "enabled": true}, {"id": "buddy-dragon", "name": "相棒・🐲 ドラゴン", "price": 2000, "type": "buddy", "value": "🐲", "enabled": true}, {"id": "bg-dots", "name": "背景・ドット", "price": 800, "type": "bg", "value": "dots", "enabled": true}, {"id": "bg-stripes", "name": "背景・ストライプ", "price": 800, "type": "bg", "value": "stripes", "enabled": true}, {"id": "bg-checker", "name": "背景・チェック", "price": 900, "type": "bg", "value": "checker", "enabled": true}, {"id": "bg-hearts", "name": "背景・ハート", "price": 1000, "type": "bg", "value": "hearts", "enabled": true}, {"id": "bg-waves", "name": "背景・ウェーブ", "price": 1000, "type": "bg", "value": "waves", "enabled": true}, {"id": "bg-stars", "name": "背景・星空", "price": 1200, "type": "bg", "value": "stars", "enabled": true}, {"id": "frame-galaxy", "name": "銀河フレーム", "price": 1800, "type": "frame", "value": "frame-galaxy", "enabled": true}, {"id": "frame-crown", "name": "王冠フレーム", "price": 2000, "type": "frame", "value": "frame-crown", "enabled": true}, {"id": "frame-diamond", "name": "ダイヤフレーム", "price": 2500, "type": "frame", "value": "frame-diamond", "enabled": true}, {"id": "nc-orange", "name": "名前カラー・オレンジ", "price": 300, "type": "nameColor", "value": "#f97316", "enabled": true}, {"id": "nc-teal", "name": "名前カラー・ティール", "price": 300, "type": "nameColor", "value": "#14b8a6", "enabled": true}, {"id": "nc-grad-candy", "name": "名前グラデ・キャンディ", "price": 1200, "type": "nameColor", "value": "grad-candy", "enabled": true}, {"id": "nc-grad-fire", "name": "名前グラデ・ファイア", "price": 1500, "type": "nameColor", "value": "grad-fire", "enabled": true}, {"id": "bub-matcha", "name": "吹き出し・抹茶", "price": 700, "type": "bubble", "value": "matcha", "enabled": true}, {"id": "bub-coffee", "name": "吹き出し・コーヒー", "price": 700, "type": "bubble", "value": "coffee", "enabled": true}, {"id": "bub-neon", "name": "吹き出し・ネオン", "price": 1000, "type": "bubble", "value": "neon", "enabled": true}, {"id": "title-sushi", "name": "称号・🍣 寿司職人", "price": 800, "type": "title", "value": "🍣 寿司職人", "enabled": true}, {"id": "title-basket", "name": "称号・🏀 バスケ部", "price": 800, "type": "title", "value": "🏀 バスケ部", "enabled": true}, {"id": "title-singer", "name": "称号・🎤 歌手", "price": 1200, "type": "title", "value": "🎤 歌手", "enabled": true}, {"id": "title-wizard", "name": "称号・🧙 魔法使い", "price": 1800, "type": "title", "value": "🧙 魔法使い", "enabled": true}, {"id": "title-princess", "name": "称号・👸 プリンセス", "price": 2000, "type": "title", "value": "👸 プリンセス", "enabled": true}, {"id": "title-prince", "name": "称号・🤴 プリンス", "price": 2000, "type": "title", "value": "🤴 プリンス", "enabled": true}, {"id": "gift-ice", "name": "🍦 アイスを送る", "price": 250, "type": "gift", "value": "🍦", "enabled": true}, {"id": "gift-donut", "name": "🍩 ドーナツを送る", "price": 300, "type": "gift", "value": "🍩", "enabled": true}, {"id": "gift-balloon", "name": "🎈 風船を送る", "price": 400, "type": "gift", "value": "🎈", "enabled": true}, {"id": "gift-bear", "name": "🧸 ぬいぐるみを送る", "price": 800, "type": "gift", "value": "🧸", "enabled": true}, {"id": "theme-matcha", "name": "テーマ・🍵 抹茶", "price": 1500, "type": "theme", "value": "matcha", "enabled": true}, {"id": "theme-coffee", "name": "テーマ・☕ コーヒー", "price": 1500, "type": "theme", "value": "coffee", "enabled": true}, {"id": "theme-neon", "name": "テーマ・🌃 ネオンシティ", "price": 2000, "type": "theme", "value": "neon", "enabled": true}];
const SHOP_TYPES = {frame: '🖼 アイコンフレーム', nameColor: '🎨 名前カラー', bubble: '💬 吹き出し', title: '🏅 称号', buddy: '🐾 相棒', bg: '🎞 背景パターン', gift: '🎁 プレゼントを送る', theme: '🌈 プレミアムテーマ'};
function shopCatalog(){ return (shopItemsRemote && shopItemsRemote.length ? shopItemsRemote : DEFAULT_SHOP).filter(it => it && it.enabled !== false); }
function shopItem(id){ return shopCatalog().find(it => it.id === id) || DEFAULT_SHOP.find(it => it.id === id) || null; }
function equippedValue(type){ const it = S.equipped && S.equipped[type] ? shopItem(S.equipped[type]) : null; return it ? it.value : ''; }
function applyEquipped(){
  const bub = equippedValue('bubble');
  if(bub) document.body.dataset.bubble = bub; else delete document.body.dataset.bubble;
  const bgp = equippedValue('bg');
  const layer = $('bgLayer');
  if(layer){ if(bgp) layer.dataset.pattern = bgp; else delete layer.dataset.pattern; }
  try{ applyBg(); }catch(e){}
  const pv = $('profAvatarPreview');
  if(pv) pv.className = 'chat-ava lg' + (equippedValue('frame') ? ' ' + equippedValue('frame') : '');
  const mv = $('myAvatarPreview');
  if(mv) mv.className = 'chat-ava lg' + (equippedValue('frame') ? ' ' + equippedValue('frame') : '');
}
function moodHtmlOf(e){
  if(e && e.moodFace) return ' <img class="mood-face" src="' + e.moodFace + '" alt="気分">';
  return (e && e.mood) ? ' <span class="entry-mood">' + esc(e.mood) + '</span>' : '';
}
function fmtYen(n){ return (n || 0).toLocaleString('ja-JP'); }
async function saveCoins(){
  if(localPreview || !db || !S.uid) return;
  try{ await db.collection('users').doc(S.uid).set({coins: (typeof S.coins === 'number' ? S.coins : 0), walletMigrated: !!S.walletMigrated, coinLog: (S.coinLog || []).slice(0, 30), items: S.items || [], frame: S.frame || '', equipped: S.equipped || {}, lastBonus: S.lastBonus || ''}, {merge: true}); }catch(e){}
}
let walletEnsuring = false;
async function ensureWallet(){
  if(!db || !S.room || walletEnsuring) return;
  walletEnsuring = true;
  try{
    const ref = roomRef();
    await db.runTransaction(async tx => {
      const snap = await tx.get(ref);
      const d = snap.exists ? (snap.data() || {}) : {};
      if(!d.wallet || typeof d.wallet.coins !== 'number'){
        tx.set(ref, {wallet: {coins: (typeof S.coins === 'number' ? S.coins : 0), log: []}}, {merge: true});
      }
    });
  }catch(e){}
  walletEnsuring = false;
}
function addCoins(amount, label, toast){
  if(S.coins === null) S.coins = 0;
  S.coins += amount;
  const entry = {label: label, amount: amount, by: myName(), ts: Date.now()};
  S.walletLog = [entry].concat(S.walletLog || []).slice(0, 60);
  S.coinLog = [entry].concat(S.coinLog || []).slice(0, 30);

  saveCoins(); renderCoinCard(); try{ touchMember(true); }catch(e){}
  ['coinBalance', 'shopBalance', 'topCoin'].forEach(id => { const el = $(id); if(el){ el.classList.remove('coin-pop'); void el.offsetWidth; el.classList.add('coin-pop'); } });
  if(toast) showToast('🪙 ' + label + ' +' + fmtYen(amount) + '円（残高 ' + fmtYen(S.coins) + '円）');
}
function renderCoinCard(){
  const bal = $('coinBalance'); if(!bal) return;
  bal.textContent = S.coins === null ? '—' : fmtYen(S.coins);
  const tc = $('topCoin'); if(tc) tc.textContent = S.coins === null ? '—' : fmtYen(S.coins);
  const earn = $('coinEarnText');
  if(earn) earn.textContent = '日記を書くと +' + fmtYen(coinSettings.diary) + '円、毎日のログインで +' + fmtYen(coinSettings.login) + '円、コメントで +' + fmtYen(coinSettings.comment) + '円もらえるよ（アプリ内だけのお金）。';
  const sel = $('coinSendTo');
  if(sel){
    const others = otherUids();
    sel.innerHTML = others.length ? others.map(u => '<option value="' + esc(u) + '">' + esc((S.members[u] && S.members[u].name) || 'メンバー') + '</option>').join('') : '<option value="">（部屋に他のメンバーがいない）</option>';
  }
  const gifts = $('coinGifts');
  if(gifts){
    const mine = Object.keys(S.coinGifts || {}).map(id => Object.assign({id: id}, S.coinGifts[id])).filter(g => g.to === S.uid && !g.claimed);
    const myGifts = Object.keys(S.gifts || {}).map(id => Object.assign({id: id}, S.gifts[id])).filter(g => g.to === S.uid && !g.claimed);
    gifts.innerHTML = myGifts.map(g => '<div class="room-item"><div class="room-item-main">🎁 <b>' + esc(g.fromName || 'メンバー') + '</b> から ' + esc(g.emoji || '🎁') + ' <b>' + esc(g.name || 'プレゼント') + '</b> が届いてるよ</div><button class="small" data-present-claim="' + esc(g.id) + '">受け取る</button></div>').join('') + mine.map(g => '<div class="room-item"><div class="room-item-main">💰 <b>' + esc(g.fromName || 'メンバー') + '</b> から <b>' + fmtYen(g.amount) + '円</b> 届いてるよ</div><button class="small" data-gift-claim="' + esc(g.id) + '">受け取る</button></div>').join('');
    gifts.querySelectorAll('[data-present-claim]').forEach(b => b.onclick = async () => {
      const g = (S.gifts || {})[b.dataset.presentClaim]; if(!g || g.claimed) return;
      try{
        const upd = {}; upd['gifts.' + b.dataset.presentClaim + '.claimed'] = true;
        await roomRef().update(upd);
        if(S.gifts[b.dataset.presentClaim]) S.gifts[b.dataset.presentClaim].claimed = true;
        addCoins(0, '🎁 ' + (g.fromName || 'メンバー') + 'から' + (g.emoji || '') + (g.name || 'プレゼント') + 'をもらった', true);
      }catch(e){ showToast('受け取れなかった。もう一度試してね'); }
    });
    gifts.querySelectorAll('[data-gift-claim]').forEach(b => b.onclick = async () => {
      const g = (S.coinGifts || {})[b.dataset.giftClaim]; if(!g || g.claimed) return;
      try{
        const upd = {}; upd['coinGifts.' + b.dataset.giftClaim + '.claimed'] = true;
        await roomRef().update(upd);
        if(S.coinGifts[b.dataset.giftClaim]) S.coinGifts[b.dataset.giftClaim].claimed = true;
        addCoins(g.amount, (g.fromName || 'メンバー') + 'から受け取り', true);
      }catch(e){ showToast('受け取れなかった。もう一度試してね'); }
    });
  }
  const log = $('coinLog');
  const hist = (S.walletLog && S.walletLog.length) ? S.walletLog : (S.coinLog || []);
  if(log) log.innerHTML = hist.length ? hist.slice(0, 30).map(l =>
    '<div class="coin-log-row"><span>' + esc(l.label) + (l.by ? ' <span class="muted">（' + esc(l.by) + '）</span>' : '') + '<br><span class="muted" style="font-size:11px">' + esc(new Date(l.ts || 0).toLocaleString('ja-JP', {month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit'})) + '</span></span><span class="' + (l.amount >= 0 ? 'coin-plus' : 'coin-minus') + '">' + (l.amount >= 0 ? '+' : '') + fmtYen(l.amount) + '円</span></div>'
  ).join('') : '<p class="muted">まだ履歴はないよ</p>';
  applyEquipped();
}
function shopDemo(it){ it = Object.assign({}, it, {value: it.value || ''});
  if(it.type === 'frame') return '<span class="coin-frame-demo big ' + esc(it.value) + '">🙂</span>';
  if(it.type === 'nameColor') return it.value.indexOf('grad-') === 0
    ? '<span class="coin-demo-name nc-' + esc(it.value) + '">' + esc(myName()) + '</span>'
    : '<span class="coin-demo-name" style="color:' + esc(it.value) + '">' + esc(myName()) + '</span>';
  if(it.type === 'bubble') return '<span class="coin-demo-bubble bub-' + esc(it.value) + '">やっほー</span>';
  if(it.type === 'gift') return '<span class="shop-gift-emoji">' + esc(it.value) + '</span>';
  if(it.type === 'buddy') return '<span class="shop-gift-emoji">' + esc(it.value) + '</span>';
  if(it.type === 'bg') return '<span class="shop-bg-demo bg-demo-' + esc(it.value) + '"></span>';
  if(it.type === 'theme') return '<span class="shop-theme-demo theme-demo-' + esc(it.value) + '"></span>';
  return '<span class="coin-demo-title">' + esc(it.value) + '</span>';
}
const DAILY_QUESTIONS = [
  '恋人からプレゼント！すぐ開ける vs 当日まで我慢、どちらにしますか？',
  '休みの日は家でまったり派？外で遊ぶ派？',
  '今いちばん食べたいものは？',
  '最近いちばん笑ったことは？',
  '朝型？夜型？',
  '旅行するなら海と山どっち？',
  '好きな季節とその理由は？',
  '今の気分を色で表すと？',
  '子どもの頃の夢はなんだった？',
  '最近買ってよかったものは？',
  '理想のデートプランは？',
  '苦手な食べ物は？',
  '好きな映画やアニメは？',
  '今ほしいものベスト3は？',
  '得意な料理は？作ってほしい料理は？',
  '雨の日は何して過ごす？',
  '最近がんばったことは？',
  '将来住みたい場所は？',
  '好きな音楽のジャンルは？',
  '一週間休みがあったら何する？',
  '朝ごはんはパン派？ごはん派？',
  '好きな動物は？',
  '最近の小さな幸せは？',
  '記念日にしたいことは？',
  'タイムマシンがあったらいつに行く？',
  '宝くじが当たったら何する？',
  '好きなコンビニスイーツは？',
  '運動するなら何がいい？',
  '今の悩みをひとつ言うなら？',
  '相手の好きなところをひとつ！',
  '一緒にやってみたいことは？',
  '好きな飲み物は？',
  '冬の楽しみは？',
  '夏の楽しみは？',
  '最近覚えた言葉や知識は？',
  '部屋の模様替えするならどうしたい？',
  '好きなゲームは？',
  'カラオケで歌う曲は？',
  '理想の朝の過ごし方は？',
  '寝る前にすることルーティンは？',
  '最近見た夢を覚えてる？',
  '好きな香りは？',
  '無人島にひとつだけ持っていくなら？',
  '今の自分に点数をつけるなら何点？理由も！',
  '相手に直してほしいところ、ある？',
  'ふたりの思い出で一番好きなのは？',
  '来年の目標は？',
  '好きな花は？',
  'お風呂はシャワー派？湯船派？',
  'スマホの待ち受けは何？',
  '最近ハマってることは？',
  '好きな曜日は？',
  '誕生日にほしいものは？',
  '一緒に住むならどんな家？',
  '好きな教科だったのは？',
  '怖いものはある？',
  '今いちばん行きたい場所は？',
  '相手に言われて嬉しかった言葉は？',
  '休日の理想の起きる時間は？',
  '好きな味付けは？甘い・辛い・しょっぱい',
  '今日の気分に近いのはどれ？',
  '休みの日の朝ごはん、何がいい？',
  '一緒に見るならどれ？',
  '今いちばん欲しいごほうびは？',
  '連絡するならどれが好き？',
  '天気がいい日にしたいことは？',
  '夜ふかしするなら何する？',
  'プレゼントでもらうならどっち？',
  '疲れた日の回復方法は？',
  '次の休み、どこで過ごす？'
];
const DAILY_CHOICES = {
  '恋人からプレゼント！すぐ開ける vs 当日まで我慢、どちらにしますか？': ['すぐ開ける', '当日まで我慢する'],
  'プレゼントはすぐ開ける派？当日まで我慢する派？': ['すぐ開ける', '当日まで我慢する'],
  '休みの日は家でまったり派？外で遊ぶ派？': ['家でまったり', '外で遊ぶ'],
  '朝ごはんはパン派？ごはん派？': ['パン派', 'ごはん派'],
  'お風呂はシャワー派？湯船派？': ['シャワー派', '湯船派'],
  '今日の気分に近いのはどれ？': ['ごきげん', 'のんびり', 'ちょっと疲れた', 'わくわく'],
  '休みの日の朝ごはん、何がいい？': ['パン', 'ごはん', 'フルーツ', '食べない'],
  '一緒に見るならどれ？': ['映画', 'アニメ', 'ドラマ', 'YouTube'],
  '今いちばん欲しいごほうびは？': ['おいしいごはん', 'ゆっくり寝る', 'おでかけ', '新しいもの'],
  '連絡するならどれが好き？': ['こまめに', '夜にまとめて', '電話', '会って話す'],
  '天気がいい日にしたいことは？': ['散歩', 'カフェ', '家でのんびり', '遠出'],
  '夜ふかしするなら何する？': ['おしゃべり', '動画', 'ゲーム', '読書'],
  'プレゼントでもらうならどっち？': ['実用的なもの', '思い出に残るもの'],
  '疲れた日の回復方法は？': ['寝る', '食べる', '話す', 'ひとり時間'],
  '次の休み、どこで過ごす？': ['家', '近所', '遠出', 'まだ決めてない']
};
function adaptDailyQuestion(text){
  const src = String(text || '');
  if(isLoverRoom()){
    return roomUsesGroupWording() ? src.replace(/ふたり/g, 'みんな') : src;
  }
  const map = {
    '恋人からプレゼント！すぐ開ける vs 当日まで我慢、どちらにしますか？': 'プレゼントはすぐ開ける派？当日まで我慢する派？',
    '理想のデートプランは？': '理想の休日の過ごし方は？'
  };
  let out = map[src] || src;
  if(roomUsesGroupWording()) out = out.replace(/ふたり/g, 'みんな');
  return out;
}
function todayKey(){ const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
function questionFor(dateKey){
  let h = 0; for(const c of dateKey) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return DAILY_QUESTIONS[h % DAILY_QUESTIONS.length];
}
function questionIndexFor(dateKey){
  let h = 0; for(const c of dateKey) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % DAILY_QUESTIONS.length;
}
function allAnswered(q){
  const members = Object.keys(S.members || {});
  if(!members.length || !q) return false;
  return members.every(u => q.answers && q.answers[u]);
}
let questionEnsuring = false;
async function ensureQuestion(){
  if(localPreview || !db || !S.room || questionEnsuring) return;
  const today = todayKey();
  if(!S.qState){
    questionEnsuring = true;
    try{
      const ref = roomRef();
      await db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        const d = snap.exists ? (snap.data() || {}) : {};
        if(!d.qState){
          const migrate = (d.dailyQ && d.dailyQ.date === today && d.dailyQ.answers) ? d.dailyQ.answers : {};
          tx.set(ref, {qState: {idx: questionIndexFor(today), started: today, answers: migrate}}, {merge: true});
        }
      });
    }catch(e){}
    questionEnsuring = false;
    return;
  }
  if(allAnswered(S.qState) && S.qState.started < today){
    const hist = (S.qState.history || []).concat([{n: (S.qState.n || 1), text: currentQuestionText(), answers: S.qState.answers || {}, date: S.qState.started}]).slice(-200);
    const next = {idx: (S.qState.idx + 1) % DAILY_QUESTIONS.length, started: today, answers: {}, n: (S.qState.n || 1) + 1, history: hist};
    S.qState = next;
    try{ await roomRef().set({qState: next}, {merge: true}); }catch(e){}
    renderHomeDaily();
  }
}
function currentQuestionText(){
  const idx = S.qState ? S.qState.idx : questionIndexFor(todayKey());
  return adaptDailyQuestion(DAILY_QUESTIONS[idx % DAILY_QUESTIONS.length]);
}
function currentQuestionChoices(){
  const raw = DAILY_QUESTIONS[(S.qState ? S.qState.idx : questionIndexFor(todayKey())) % DAILY_QUESTIONS.length];
  const adapted = adaptDailyQuestion(raw);
  const choices = DAILY_CHOICES[adapted] || DAILY_CHOICES[raw] || null;
  return choices ? choices.map(c => adaptDailyQuestion(c)) : null;
}
function waitingAnswerUids(){
  const answers = (S.qState && S.qState.answers) || {};
  return Object.keys(S.members || {}).filter(u => !answers[u]);
}
function renderHomeDaily(){
  const box = $('homeDaily'); if(!box) return;
  if(!S.room){ box.innerHTML = ''; return; }
  const q = S.qState;
  const answers = (q && q.answers) || {};
  const mine = !!answers[S.uid];
  const done = allAnswered(q);
  const waiting = waitingAnswerUids().filter(u => u !== S.uid);
  const state = done ? 'みんな回答済み！次の質問は明日' : mine ? (othersLabel() + 'の回答待ち…') : '答えるまで、ほかの人の答えは見えないよ';
  const n = (q && q.n) || 1;
  box.innerHTML = '<div class="home-q-card"><div class="q-hearts" aria-hidden="true">♥ ♥</div><div class="home-q-kicker">#' + n + '番目の質問</div><div class="home-q-text">' + esc(currentQuestionText()) + '</div><p class="muted center" style="margin:0 0 10px">' + esc(state) + '</p><div class="home-q-actions"><button class="primary" id="homeDailyBtn">' + (mine ? '回答を見る' : '答える') + '</button><button class="secondary" id="homeDailyMore">質問ページ</button></div>' +
    (waiting.length && !done ? '<button class="secondary home-q-nudge" id="homeNudgeBtn">' + (roomUsesGroupWording() ? 'メンバーに答えてもらう' : '相手に答えてもらう') + '</button>' : '') +
    '</div>';
  const b = $('homeDailyBtn'); if(b) b.onclick = () => openQuestion();
  const more = $('homeDailyMore'); if(more) more.onclick = () => switchPage('questions');
  const nb = $('homeNudgeBtn'); if(nb) nb.onclick = () => nudgeUnanswered();
}
async function nudgeUnanswered(){
  const waiting = waitingAnswerUids().filter(u => u !== S.uid);
  if(!waiting.length){ showToast('みんなもう答えてるよ'); return; }
  const last = S.qNudge;
  if(last && last.date === todayKey() && (Date.now() - (last.ts || 0) < 30 * 60 * 1000) && last.by === S.uid){
    showToast('さっきお願いしたよ。少し待ってね'); return;
  }
  S.qNudge = {date: todayKey(), ts: Date.now(), by: S.uid, byName: myName()};
  if(!localPreview && db && S.room){
    try{ await roomRef().set({qNudge: S.qNudge, updatedAt: Date.now()}, {merge: true}); }catch(e){}
  }
  waiting.forEach(uid => { try{ sendPushToUser(uid, myName(), '今日の質問、まだかな？よかったら答えてね'); }catch(e){} });
  showToast(roomUsesGroupWording() ? 'メンバーにお願いしたよ' : '相手にお願いしたよ');
}
function heartFor(uid){
  const hearts = ['💗', '💙', '💜', '🧡', '💚'];
  let h = 0; const s = String(uid || '');
  for(let i = 0; i < s.length; i++) h = (h + s.charCodeAt(i) * (i + 3)) % hearts.length;
  return hearts[h];
}
function answerName(uid){
  if(uid === S.uid) return myName();
  const m = (S.members || {})[uid];
  return (m && m.name) || fallbackOtherLabel();
}
function answerStoryHtml(answers){
  return Object.keys(answers || {}).map(uid =>
    '<div class="q-person"><div class="q-person-name">' + esc(answerName(uid)) + ' <span class="q-heart">' + heartFor(uid) + '</span></div><p class="q-person-text">' + esc((answers[uid] && answers[uid].text) || '') + '</p></div>'
  ).join('');
}
function renderHomeNotes(){
  const box = $('homeNotes'); if(!box) return;
  if(!S.room){ box.innerHTML = ''; return; }
  const notes = S.homeNotes || {};
  const ids = Object.keys(notes).filter(uid => notes[uid] && notes[uid].text);
  ids.sort((a, b) => ((notes[b] && notes[b].ts) || 0) - ((notes[a] && notes[a].ts) || 0));
  const mine = notes[S.uid] && notes[S.uid].text ? notes[S.uid].text : '';
  box.innerHTML = '<div class="home-notes"><h3>ホームのメモ</h3><div class="note-stack">' +
    (ids.length ? ids.map(uid => '<div class="sticky-note"><b>' + esc((notes[uid].name) || memberLabel(uid)) + '</b><p>' + esc(notes[uid].text) + '</p></div>').join('') : '<p class="muted">まだメモはないよ。短いひとことを置いておけるよ。</p>') +
    '</div><div class="note-form"><input id="homeNoteInput" maxlength="80" placeholder="メモを書く（80文字まで）" value="' + esc(mine) + '"><button class="secondary" id="homeNoteSave">置く</button></div></div>';
  const save = $('homeNoteSave'); if(save) save.onclick = () => saveHomeNote();
}
async function saveHomeNote(){
  const input = $('homeNoteInput');
  const text = ((input && input.value) || '').trim().slice(0, 80);
  if(!text){ showToast('メモを書いてね'); return; }
  S.homeNotes = Object.assign({}, S.homeNotes || {});
  S.homeNotes[S.uid] = {text: text, name: myName(), ts: Date.now()};
  if(!localPreview && db && S.room){
    try{
      const upd = {}; upd['homeNotes.' + S.uid] = S.homeNotes[S.uid];
      await roomRef().update(upd);
    }catch(e){
      try{ await roomRef().set({homeNotes: S.homeNotes}, {merge: true}); }catch(e2){ showToast('メモを保存できなかったよ'); return; }
    }
  }
  renderHomeNotes();
  showToast('メモを置いたよ');
}
let qMood = '💗';
async function openQuestion(){
  if(S.room && db && !localPreview){
    try{
      const snap = await roomRef().get();
      const d = snap.exists ? (snap.data() || {}) : {};
      S.qState = (d.qState && typeof d.qState === 'object') ? d.qState : S.qState;
    }catch(e){}
  }
  await ensureQuestion();
  const q = S.qState || {idx: questionIndexFor(todayKey()), started: todayKey(), answers: {}};
  const answers = q.answers || {};
  $('qText').textContent = currentQuestionText();
  const qt = document.querySelector('#questionModal h3'); if(qt) qt.textContent = '💌 今日の質問';
  const body = $('qBody');
  if(answers[S.uid]){
    const rows = answerRows(answers, currentQuestionText());
    const waiting = Object.keys(S.members || {}).filter(u => !answers[u]).length;
    body.innerHTML = rows + (waiting
      ? '<p class="muted">' + esc(othersLabel()) + 'はまだ答えていないよ。みんなが答えるまで次の質問には進まないよ</p>'
      : '<p class="muted">みんな回答済み！次の質問は明日届くよ</p>');
  }else{
    const moods = ['💗','😊','🥰','😴','🤔','😆','🥺','🔥'];
    body.innerHTML =
      '<p class="muted">まず今日の気分を選んでね</p><div class="dress-row" id="qMoods">' +
      moods.map(m => '<button class="dress-chip q-mood' + (m === qMood ? ' sel' : '') + '" data-qmood="' + m + '">' + m + '</button>').join('') + '</div>' +
      '<label class="fld"><span>回答</span><textarea id="qInput" rows="3" maxlength="200" placeholder="ここに書いてね"></textarea></label>' +
      '<button id="qSubmit" class="primary" style="width:100%">回答する（+30円）</button>' +
      '<p class="muted">みんなが答えるまで、お互いの回答は見えないし、次の質問にも進まないよ</p>';
    body.querySelectorAll('[data-qmood]').forEach(b => b.onclick = () => { qMood = b.dataset.qmood; openQuestion(); });
    $('qSubmit').onclick = async () => {
      const text = ($('qInput').value || '').trim();
      if(!text){ showToast('回答を書いてね'); return; }
      const myAnswer = {text: text, mood: qMood, ts: Date.now()};
      if(!S.qState) S.qState = q;
      S.qState.answers = Object.assign({}, S.qState.answers || {});
      S.qState.answers[S.uid] = myAnswer;
      if(!localPreview){
        try{
          const upd = {};
          upd['qState.answers.' + S.uid] = myAnswer;
          await roomRef().update(upd);
        }catch(e){
          try{ await roomRef().set({qState: S.qState}, {merge: true}); }catch(e2){}
        }
      }
      addCoins(30, '今日の質問に回答', false);
      try{ sendPushToOthers(myName(), '💌 今日の質問に答えたよ'); }catch(e){}
      renderHomeDaily(); openQuestion();
      showToast('回答したよ');
    };
  }
  $('questionModal').classList.remove('hidden');
}

const QUESTION_PACKS = [
  {id: 'pack-christmas', icon: '🎄', name: 'クリスマス究極の二択', price: 1000, questions: ['プレゼントはサプライズ派？一緒に選ぶ派？', 'クリスマスの夜ごはん、チキンとケーキどっちが主役？', 'イルミネーションとおうち映画、どっちのデートがいい？', 'サンタさんに今お願いするなら何？', 'クリスマスソングで一番好きなのは？']},
  {id: 'pack-food', icon: '🍰', name: 'ふたりの好み、合うかな？', price: 350, questions: ['最後の晩餐に選ぶメニューは？', '苦手な食べ物を相手に食べてもらうなら？', 'コンビニでつい買っちゃうものは？', 'ふたりで作ってみたい料理は？', '甘いものとしょっぱいもの、どっち派？']},
  {id: 'pack-travel', icon: '✈️', name: '旅行にいくなら', price: 350, questions: ['次の旅行、国内と海外どっち？', '旅先で絶対やりたいことは？', '移動中は何して過ごすタイプ？', 'お土産の選び方は？', '泊まるならホテル派？旅館派？']},
  {id: 'pack-marriage', icon: '💍', name: 'もし私たちが結婚したら？', price: 0, loverOnly: true, questions: ['住みたい家のイメージは？', '家事の分担、どうしたい？', '休日の過ごし方は？', 'ペットを飼うなら何？', '理想の夫婦像はどんな感じ？']},
  {id: 'pack-memory', icon: '💭', name: 'ふたりの思い出', price: 0, questions: ['初めて会った日の印象は？', '一番笑った出来事は？', '相手の好きなところを3つ挙げると？', '忘れられないデートは？', '相手に内緒でしていたことは？']},
  {id: 'pack-game', icon: '🎮', name: '一緒にゲームをするとき', price: 350, questions: ['協力プレイと対戦、どっちが好き？', '負けたらどうなるタイプ？', '一緒にやってみたいゲームは？', '相手のプレイスタイルを一言で言うと？', 'ゲーム中の口癖は？']},
  {id: 'pack-money', icon: '💰', name: '究極の二択・お金編', price: 350, questions: ['100万円あったら何に使う？', '節約とご褒美、バランスは？', '相手へのプレゼント予算は？', '貯金と投資、どっち派？', '一番の無駄遣いは何だった？']},
  {id: 'pack-character', icon: '🎬', name: '私たちって、どんなキャラ？', price: 0, questions: ['相手を動物に例えると？', 'ふたりの関係を一言で言うと？', '相手の意外な一面は？', '自分を色に例えると？', 'ふたりで漫才をしたらボケとツッコミどっち？']},
  {id: 'pack-season', icon: '🍁', name: '季節のふたり', price: 350, questions: ['一番好きな季節とその理由は？', '夏の思い出といえば？', '寒い日にしたいことは？', '春に行きたい場所は？', '季節のイベントで一番楽しみなのは？']},
  {id: 'pack-daily', icon: '🏠', name: '日常のふたり', price: 0, questions: ['朝起きて最初にすることは？', '連絡の頻度はどれくらいがちょうどいい？', '寝る前のルーティンは？', '休みの日の理想の起床時間は？', '相手に直してほしい小さな癖は？']},
  {id: 'pack-future', icon: '🌟', name: '未来のふたり', price: 1000, questions: ['10年後のふたりはどうなってる？', '一緒に叶えたい夢は？', '老後はどこで過ごしたい？', '相手にずっと変わらないでほしいところは？', '未来の自分たちに一言！']},
  {id: 'pack-love', icon: '💗', name: 'ときめき補充パック', price: 350, loverOnly: true, questions: ['相手にキュンとした瞬間は？', '言われて嬉しい言葉は？', 'デートで一番好きな時間帯は？', '相手の笑顔が見たくなるのはどんな時？', '今、相手に伝えたいことは？']}
];
function adaptPackText(text){
  let out = String(text || '');
  if(roomUsesGroupWording()) out = out.replace(/ふたり/g, 'みんな').replace(/私たち/g, 'みんな');
  return out;
}
function adaptQuestionPack(p){
  const lover = isLoverRoom();
  let name = p.name;
  let questions = (p.questions || []).slice();
  if(!lover){
    if(p.id === 'pack-christmas') questions[2] = 'イルミネーションとおうち映画、どっちがいい？';
    if(p.id === 'pack-memory') questions[3] = '忘れられないおでかけは？';
    if(p.id === 'pack-marriage'){
      name = 'もし一緒に暮らしたら？';
      questions = ['住みたい家のイメージは？', '家事の分担、どうしたい？', '休日の過ごし方は？', 'ペットを飼うなら何？', '理想の暮らしはどんな感じ？'];
    }
    if(p.id === 'pack-love'){
      name = 'なかよし補充パック';
      questions = ['相手といて嬉しかった瞬間は？', '言われて嬉しい言葉は？', '一緒に過ごすなら好きな時間帯は？', '相手の笑顔が見たくなるのはどんな時？', '今、相手に伝えたいことは？'];
    }
  }
  name = adaptPackText(name);
  questions = questions.map(adaptPackText);
  return Object.assign({}, p, {name: name, questions: questions});
}
function packsForRoom(){
  return QUESTION_PACKS.filter(p => p.loverOnly && !isLoverRoom() ? !!(S.qPacks || {})[p.id] : true).map(adaptQuestionPack);
}
function findRoomPack(pid){
  return packsForRoom().find(x => x.id === pid) || null;
}
function packAnsweredCount(){
  let n = 0;
  Object.keys(S.qPacks || {}).forEach(pid => {
    const p = S.qPacks[pid] || {};
    Object.keys(p.answers || {}).forEach(qi => { if(p.answers[qi] && p.answers[qi][S.uid]) n++; });
  });
  return n;
}
function renderQuestionsPage(){
  const list = $('qPackList'); if(!list) return;
  const hist = (S.qState && S.qState.history) || [];
  const ac = $('qAnsweredCount'); if(ac) ac.textContent = (hist.length + packAnsweredCount()) + '個';
  const pc = $('qPackCount'); if(pc) pc.textContent = Object.keys(S.qPacks || {}).length + '個';
  const daily = $('qDailyCard');
  if(daily){
    const q = S.qState;
    const answers = (q && q.answers) || {};
    const done = allAnswered(q);
    const n = (q && q.n) || 1;
    let state;
    if(done){
      const now = new Date(); const mid = new Date(now); mid.setHours(24, 0, 0, 0);
      const ms = mid - now; const hh = Math.floor(ms / 3600000), mm = Math.floor(ms % 3600000 / 60000);
      state = '次の質問まで あと' + hh + '時間' + mm + '分';
    }else if(answers[S.uid]) state = othersLabel() + 'の回答待ち…';
    else state = '今日の質問に答えてね';
    daily.innerHTML = '<div class="card q-daily-card"><div class="q-daily-ic">💕</div><b>質問' + n + '</b><p class="muted">' + esc(state) + '</p><button id="qDailyOpen" class="primary" style="width:100%">' + (answers[S.uid] ? '回答を確認する' : '答える') + '</button></div>';
    const b = $('qDailyOpen'); if(b) b.onclick = () => openQuestion();
  }
  list.innerHTML = packsForRoom().map(p => {
    const owned = !!(S.qPacks || {})[p.id];
    const ans = owned ? ((S.qPacks[p.id] || {}).answers || {}) : {};
    const doneCount = Object.keys(ans).filter(qi => ans[qi] && ans[qi][S.uid]).length;
    let inner = '<div class="item"><b>' + p.icon + ' ' + esc(p.name) + '</b> <span class="muted">全' + p.questions.length + '問</span>';
    if(!owned){
      inner += '<br><button class="small" data-pack-buy="' + p.id + '">' + (p.price === 0 ? '無料で開く' : '🪙 ' + fmtYen(p.price) + '円で購入') + '</button></div>';
    }else{
      inner += ' <span class="muted">回答済み ' + doneCount + '/' + p.questions.length + '</span>' +
        p.questions.map((qt, i) => {
          const a = ans[i] || {};
          const st = a[S.uid] ? (allAnswered({answers: a}) ? '💕 回答済み' : '⏳ 相手待ち') : '未回答';
          return '<button class="q-pack-q" data-pack-q="' + p.id + ':' + i + '"><span>' + esc(qt) + '</span><span class="muted">' + st + '</span></button>';
        }).join('') + '</div>';
    }
    return inner;
  }).join('');
  list.querySelectorAll('[data-pack-buy]').forEach(b => b.onclick = () => buyPack(b.dataset.packBuy));
  list.querySelectorAll('[data-pack-q]').forEach(b => b.onclick = () => {
    const parts = b.dataset.packQ.split(':');
    openPackQuestion(parts[0], Number(parts[1]));
  });
  const hl = $('qHistoryList');
  if(hl){
    hl.innerHTML = hist.length ? hist.slice().reverse().map(hitem =>
      '<button class="q-pack-q" data-hist-n="' + hitem.n + '"><span><span class="q-num">#' + hitem.n + '</span> ' + esc(hitem.text) + '</span></button>'
    ).join('') : '<p class="muted">まだ過去の質問はないよ</p>';
    hl.querySelectorAll('[data-hist-n]').forEach(b => b.onclick = () => openHistoryQuestion(Number(b.dataset.histN)));
  }
}
async function buyPack(pid){
  const p = findRoomPack(pid); if(!p) return;
  if((S.qPacks || {})[pid]) return;
  if(p.price > 0 && (S.coins || 0) < p.price){ showToast('コインが足りないよ'); return; }
  if(p.price > 0) addCoins(-p.price, '質問パック「' + p.name + '」', false);
  S.qPacks = Object.assign({}, S.qPacks || {});
  S.qPacks[pid] = {boughtAt: Date.now(), answers: {}};
  if(!localPreview){
    try{
      const upd = {}; upd['qPacks.' + pid] = S.qPacks[pid];
      await roomRef().update(upd);
    }catch(e){
      try{ await roomRef().set({qPacks: S.qPacks}, {merge: true}); }catch(e2){}
    }
  }
  try{ sendPushToOthers(myName(), '🃏 質問パック「' + p.name + '」を開いたよ'); }catch(e){}
  renderQuestionsPage();
  showToast('パックを開いたよ');
}
function savedAnswerText(ans, questionText){
  if(!ans) return '';
  if(ans.text) return String(ans.text);
  if(typeof ans.choice === 'number'){
    const raw = questionText || '';
    const adapted = adaptDailyQuestion(raw);
    const choices = DAILY_CHOICES[adapted] || DAILY_CHOICES[raw] || null;
    if(choices && choices[ans.choice]) return adaptDailyQuestion(choices[ans.choice]);
  }
  return '';
}
function answerRows(answers, questionText){
  const memberName = (uid) => { const m = (S.members || {})[uid]; return uid === S.uid ? myName() : ((m && m.name) || '相手'); };
  return Object.keys(answers || {}).map(uid =>
    '<div class="q-answer"><b>' + esc((answers[uid] && answers[uid].mood) || '💗') + ' ' + esc(memberName(uid)) + '</b><p>' + esc(savedAnswerText(answers[uid], questionText)) + '</p></div>').join('');
}
function openHistoryQuestion(n){
  const hist = (S.qState && S.qState.history) || [];
  const hitem = hist.find(x => x.n === n); if(!hitem) return;
  $('qText').textContent = hitem.text;
  const qt = document.querySelector('#questionModal h3'); if(qt) qt.textContent = '💌 質問#' + n;
  $('qBody').innerHTML = answerRows(hitem.answers || {}, hitem.text);
  $('questionModal').classList.remove('hidden');
}
async function openPackQuestion(pid, qi){
  const p = findRoomPack(pid); if(!p) return;
  if(S.room && db && !localPreview){
    try{
      const snap = await roomRef().get();
      const d = snap.exists ? (snap.data() || {}) : {};
      if(d.qPacks) S.qPacks = d.qPacks;
    }catch(e){}
  }
  const pack = (S.qPacks || {})[pid] || {answers: {}};
  const answers = ((pack.answers || {})[qi]) || {};
  $('qText').textContent = p.questions[qi];
  const qt = document.querySelector('#questionModal h3'); if(qt) qt.textContent = p.icon + ' ' + p.name;
  const body = $('qBody');
  if(answers[S.uid]){
    const waiting = Object.keys(S.members || {}).filter(u => !answers[u]).length;
    body.innerHTML = answerRows(answers, p.questions[qi]) + (waiting ? '<p class="muted">相手はまだ答えていないよ</p>' : '');
  }else{
    const moods = ['💗','😊','🥰','😴','🤔','😆','🥺','🔥'];
    body.innerHTML =
      '<p class="muted">まず今日の気分を選んでね</p><div class="dress-row">' +
      moods.map(m => '<button class="dress-chip q-mood' + (m === qMood ? ' sel' : '') + '" data-pqmood="' + m + '">' + m + '</button>').join('') + '</div>' +
      '<label class="fld"><span>回答</span><textarea id="pqInput" rows="3" maxlength="200" placeholder="ここに書いてね"></textarea></label>' +
      '<button id="pqSubmit" class="primary" style="width:100%">回答する（+30円）</button>' +
      '<p class="muted">みんなが答えるまで、お互いの回答は見えないよ</p>';
    body.querySelectorAll('[data-pqmood]').forEach(b => b.onclick = () => { qMood = b.dataset.pqmood; openPackQuestion(pid, qi); });
    $('pqSubmit').onclick = async () => {
      const text = ($('pqInput').value || '').trim();
      if(!text){ showToast('回答を書いてね'); return; }
      const myAnswer = {text: text, mood: qMood, ts: Date.now()};
      if(!localPreview){
        try{
          const upd = {}; upd['qPacks.' + pid + '.answers.' + qi + '.' + S.uid] = myAnswer;
          await roomRef().update(upd);
        }catch(e){}
      }
      if(!S.qPacks[pid]) S.qPacks[pid] = {answers: {}};
      if(!S.qPacks[pid].answers) S.qPacks[pid].answers = {};
      if(!S.qPacks[pid].answers[qi]) S.qPacks[pid].answers[qi] = {};
      S.qPacks[pid].answers[qi][S.uid] = myAnswer;
      addCoins(30, '質問パックに回答', false);
      try{ sendPushToOthers(myName(), '💌 質問パックに答えたよ'); }catch(e){}
      renderQuestionsPage(); openPackQuestion(pid, qi);
      showToast('回答したよ');
    };
  }
  $('questionModal').classList.remove('hidden');
}

const BONUS_REWARDS = [50, 50, 100, 100, 150, 200, 300];
function bonusWeekKey(){
  const d = new Date(); const day = (d.getDay() + 6) % 7;
  const mon = new Date(d.getFullYear(), d.getMonth(), d.getDate() - day);
  return mon.getFullYear() + '-' + String(mon.getMonth() + 1).padStart(2, '0') + '-' + String(mon.getDate()).padStart(2, '0');
}
function bonusState(){
  const week = bonusWeekKey();
  if(!S.loginBonus || S.loginBonus.week !== week) return {week: week, days: []};
  return S.loginBonus;
}
let bonusShownFor = '';
function maybeShowBonus(){
  if(!S.uid || !S.room) return;
  const st = bonusState();
  const todayIdx = (new Date().getDay() + 6) % 7;
  if(st.days.includes(todayIdx)) return;
  if(bonusShownFor === todayKey()) return;
  bonusShownFor = todayKey();
  renderBonus();
  $('bonusModal').classList.remove('hidden');
}
function renderBonus(){
  const st = bonusState();
  const todayIdx = (new Date().getDay() + 6) % 7;
  const labels = ['月','火','水','木','金','土','日'];
  $('bonusStamps').innerHTML = BONUS_REWARDS.map((r, i) => {
    const got = st.days.includes(i);
    const cls = got ? 'got' : (i === todayIdx ? 'today' : '');
    return '<div class="bonus-stamp ' + cls + '"><span class="bonus-ic">' + (got ? '✅' : '🎁') + '</span><span>' + labels[i] + '</span><b>' + r + '円</b></div>';
  }).join('');
}
function renderSettingsHead(){
  const box = $('settingsHead'); if(!box) return;
  const ms = Object.entries(S.members || {});
  const names = ms.map(([u, m]) => (m && m.name) || (u === S.uid ? myName() : fallbackOtherLabel()));
  const avas = ms.slice(0, 4).map(([u, m]) => '<span class="set-ava' + (m && m.frame ? ' ' + esc(m.frame) : '') + '">' + userAvaHtml(m && m.avatar, m && m.name) + '</span>').join('');
  const curRoom = myRooms.find(r => r.code === S.room);
  const days = curRoom && curRoom.createdAt ? Math.max(1, Math.floor((Date.now() - curRoom.createdAt) / 86400000) + 1) : 0;
  const nameJoin = (isLoverRoom() && !roomUsesGroupWording()) ? '　❤️　' : (roomUsesGroupWording() ? '、' : ' ・ ');
  const daysLabel = (isLoverRoom() && !roomUsesGroupWording()) ? '一緒になってから ' : '一緒に使い始めてから ';
  box.innerHTML = '<div class="set-head">' + (avas || '<span class="set-ava">🎞</span>') +
    '<div class="set-head-main"><div class="set-names">' + esc(names.join(nameJoin) || myName()) + '</div>' +
    (days ? '<div class="set-days">' + daysLabel + days + ' 日目</div>' : '') + '</div>' +
    '<div class="set-coin">🪙 ' + fmtYen(S.coins || 0) + '円</div></div>';
}
function noticeTotal(){ return (appConfig.announcements || []).length + (S.inquiryReplies || []).length; }
function renderNoticeBadge(){
  const b = $('noticeBadge'); if(!b) return;
  let seen = 0;
  try{ seen = Number(localStorage.getItem('film_notice_seen') || 0); }catch(e){}
  const unread = Math.max(0, noticeTotal() - seen);
  b.textContent = unread > 99 ? '99+' : String(unread);
  b.classList.toggle('hidden', unread === 0);
}
function openNotices(){
  const list = (appConfig.announcements || []).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
  const replies = (S.inquiryReplies || []).slice().sort((a, b) => (b.ts || 0) - (a.ts || 0));
  let html = '';
  if(replies.length){
    html += '<h4 class="coin-h">📩 問い合わせの返事</h4>' + replies.map(r =>
      '<div class="q-answer"><div class="muted" style="font-size:11.5px">' + esc(new Date(r.ts || 0).toLocaleString('ja-JP')) + '</div>' +
      (r.q ? '<p class="muted">あなたの問い合わせ：' + esc(r.q) + '</p>' : '') +
      '<p><b>運営からの返事：</b>' + esc(r.text || '') + '</p></div>').join('');
  }
  html += '<h4 class="coin-h">📢 管理者からのお知らせ</h4>' + (list.length
    ? list.map(n => '<div class="q-answer"><div class="muted" style="font-size:11.5px">' + esc(new Date(n.ts || 0).toLocaleString('ja-JP')) + '</div><p>' + esc(n.text || '') + '</p></div>').join('')
    : '<p class="muted">まだお知らせはないよ</p>');
  $('noticeList').innerHTML = html;
  $('noticeModal').classList.remove('hidden');
  try{ localStorage.setItem('film_notice_seen', String(noticeTotal())); }catch(e){}
  renderNoticeBadge();
}
const FONTS = [
  {id: '', label: '標準'},
  {id: 'maru', label: 'まるゴシック'},
  {id: 'mincho', label: '明朝'},
  {id: 'tegaki', label: '手書き風'},
  {id: 'pop', label: 'ポップ'},
  {id: 'kosugi', label: 'プフホリデー風'},
  {id: 'rounded', label: 'まる2'},
  {id: 'hachi', label: 'はちまる'},
  {id: 'mochi', label: 'もちポップ'},
  {id: 'yomogi', label: 'よもぎ'},
  {id: 'dot', label: 'ドット'},
  {id: 'mushin', label: '無心'}
];
const GOOGLE_FONTS = {
  maru: 'family=Zen+Maru+Gothic:wght@500;700',
  mincho: 'family=Shippori+Mincho:wght@500;700',
  tegaki: 'family=Kaisei+Decol:wght@500;700',
  pop: 'family=Yusei+Magic',
  kosugi: 'family=Kosugi+Maru',
  rounded: 'family=M+PLUS+Rounded+1c:wght@500;700;800',
  hachi: 'family=Hachi+Maru+Pop',
  mochi: 'family=Mochiy+Pop+One',
  yomogi: 'family=Yomogi',
  dot: 'family=DotGothic16'
};
function ensureGoogleFont(id){
  const spec = GOOGLE_FONTS[id];
  if(!spec) return;
  if(document.querySelector('link[data-film-font="' + id + '"]')) return;
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?' + spec + '&display=swap';
  link.dataset.filmFont = id;
  document.head.appendChild(link);
}
try{ const savedFont = localStorage.getItem('film_font'); if(savedFont){ document.body.dataset.font = savedFont; ensureGoogleFont(savedFont); } }catch(e){}
try{ const fs0 = localStorage.getItem('film_fontsize'); if(fs0){ const vm0 = document.querySelector('#view-main main'); if(vm0) vm0.style.zoom = String((Number(fs0) || 100) / 100); } }catch(e){}
function applyFontSize(pct){
  const v = Math.max(80, Math.min(130, Number(pct) || 100));
  const vm = document.querySelector('#view-main main'); if(vm) vm.style.zoom = String(v / 100); const vmain = $('view-main'); if(vmain) vmain.style.zoom = ''; document.body.style.zoom = '';
  try{ localStorage.setItem('film_fontsize', String(v)); }catch(e){}
  const r = $('fontSizeRange'); if(r) r.value = v;
  const l = $('fontSizeLabel'); if(l) l.textContent = v + '%';
}
function applyFont(id){
  if(id){ document.body.dataset.font = id; ensureGoogleFont(id); } else delete document.body.dataset.font;
  try{ localStorage.setItem('film_font', id || ''); }catch(e){}
  renderFontBtns();
}
function renderFontBtns(){
  const box = $('fontBtns'); if(!box) return;
  const head = box.previousElementSibling;
  if(!isOwner()){ box.innerHTML = ''; box.style.display = 'none'; if(head) head.style.display = 'none'; const fsb = $('fontSizeBox'); if(fsb) fsb.style.display = 'none'; return; }
  box.style.display = ''; if(head) head.style.display = '';
  const fsb = $('fontSizeBox'); if(fsb) fsb.style.display = '';
  const fsr = $('fontSizeRange');
  if(fsr && !fsr.dataset.wired){ fsr.dataset.wired = '1'; fsr.oninput = () => { applyFontSize(fsr.value); if(db && S.uid) db.collection('users').doc(S.uid).set({fontSize: Number(fsr.value)}, {merge: true}).catch(() => {}); }; }
  const cur = document.body.dataset.font || '';
  box.innerHTML = FONTS.map(f => '<button class="dress-chip' + (f.id === cur ? ' sel' : '') + '" data-font-pick="' + f.id + '">' + f.label + '</button>').join('');
  box.querySelectorAll('[data-font-pick]').forEach(b => b.onclick = () => {
    applyFont(b.dataset.fontPick);
    if(db && S.uid) db.collection('users').doc(S.uid).set({font: b.dataset.fontPick}, {merge: true}).catch(() => {});
    showToast('フォントを変えたよ');
  });
}
function renderMemberMoney(){
  const box = $('memberMoney'); if(!box) return;
  box.innerHTML = '<h4 class="coin-h">💰 あなたの残高</h4><div class="member-money-row"><span class="mm-name">自分の残高</span><b>' + fmtYen(S.coins || 0) + '円</b></div>';
}
let dressOpen = {};
function renderDressUp(){
  const box = $('dressUp'); if(!box) return;
  const types = ['frame', 'nameColor', 'bubble', 'title', 'buddy', 'bg'];
  const owned = shopCatalog().filter(it => types.indexOf(it.type) >= 0 && (S.items || []).indexOf(it.id) >= 0);
  if(!owned.length){
    box.innerHTML = '<p class="muted">まだアイテムを持ってないよ。ショップやガチャで手に入れてね。</p><button class="secondary" id="dressShopBtn">🛍 ショップを開く</button>';
    const b = $('dressShopBtn'); if(b) b.onclick = () => switchPage('shop');
    return;
  }
  box.innerHTML = types.map(type => {
    const items = owned.filter(it => it.type === type);
    if(!items.length) return '';
    const cur = S.equipped ? S.equipped[type] : '';
    const curItem = cur ? items.find(it => it.id === cur) : null;
    const open = !!dressOpen[type];
    return '<button class="dress-head" data-dress-toggle="' + type + '"><span>' + SHOP_TYPES[type] + '</span>' +
      '<span class="dress-cur">' + esc(curItem ? curItem.name : 'なし') + '</span>' +
      '<span class="dress-arrow' + (open ? ' open' : '') + '">▼</span></button>' +
      (open ? '<div class="dress-row">' +
      '<button class="dress-chip' + (!cur ? ' sel' : '') + '" data-dress-off="' + type + '">なし</button>' +
      items.map(it => '<button class="dress-chip' + (cur === it.id ? ' sel' : '') + '" data-dress-on="' + esc(it.id) + '">' + shopDemo(it) + '<span>' + esc(it.name) + '</span></button>').join('') +
      '</div>' : '');
  }).join('');
  box.querySelectorAll('[data-dress-toggle]').forEach(b => b.onclick = () => {
    dressOpen[b.dataset.dressToggle] = !dressOpen[b.dataset.dressToggle];
    renderDressUp();
  });
  box.querySelectorAll('[data-dress-on]').forEach(b => b.onclick = () => {
    const it = shopItem(b.dataset.dressOn); if(!it) return;
    if(!S.equipped) S.equipped = {frame:'',nameColor:'',bubble:'',title:'',buddy:'',bg:''};
    S.equipped[it.type] = it.id; saveCoins(); applyEquipped(); touchMember(); renderDressUp();
  });
  box.querySelectorAll('[data-dress-off]').forEach(b => b.onclick = () => {
    if(S.equipped) S.equipped[b.dataset.dressOff] = '';
    saveCoins(); applyEquipped(); touchMember(); renderDressUp();
  });
}
let shopAnimPending = false;
let shopCat = 'dress';
let shopExpanded = {};
let shopScrollBound = false;
const SHOP_DRESS_TYPES = ['frame', 'nameColor', 'bubble', 'title', 'buddy', 'bg', 'theme'];
const SHOP_TABS = [{id: 'dress', label: '着せ替え'}, {id: 'items', label: 'アイテム'}, {id: 'gacha', label: 'ガチャ'}];
function shopOwned(it){ return (S.items || []).indexOf(it.id) >= 0; }
function shopEquipped(it){ return it.type === 'theme' ? S.theme === it.value : !!(S.equipped && S.equipped[it.type] === it.id); }
function shopDisplayName(it){
  return String(it && it.name || '').replace(/^(名前カラー・|名前グラデ・|吹き出し・|称号・|テーマ・|相棒・|背景・)/, '');
}
function shopActionBtn(it){
  if(it.type === 'gift') return '<button class="shop-pill" data-gift-send="' + esc(it.id) + '">' + fmtYen(it.price) + '円</button>';
  if(shopEquipped(it)) return it.type === 'theme' ? '<button class="shop-pill on" disabled>使用中</button>' : '<button class="shop-pill on" data-item-off="' + esc(it.type) + '">外す</button>';
  if(shopOwned(it)) return '<button class="shop-pill owned" data-item-on="' + esc(it.id) + '">付ける</button>';
  return '<button class="shop-pill" data-item-buy="' + esc(it.id) + '">' + fmtYen(it.price) + '円</button>';
}
function shopCornerBadge(it){
  if(it.type === 'gift') return '';
  if(shopEquipped(it)) return '<span class="shop-corner on">装備中</span>';
  if(shopOwned(it)) return '<span class="shop-corner">持ってる</span>';
  if(it.price >= 2000) return '<span class="shop-corner rare">レア</span>';
  return '';
}
function shopDecoCard(it){
  return '<div class="shop-deco' + (shopEquipped(it) ? ' is-equipped' : shopOwned(it) ? ' is-owned' : '') + '">' + shopCornerBadge(it) + '<div class="shop-deco-art">' + shopDemo(it) + '</div><div class="shop-deco-name">' + esc(shopDisplayName(it)) + '</div>' + shopActionBtn(it) + '</div>';
}
function shopGoodsCard(it){
  return '<div class="shop-goods"><div class="shop-goods-art">' + shopDemo(it) + '</div><div class="shop-goods-name">' + esc(shopDisplayName(it)) + '</div>' + shopActionBtn(it) + '</div>';
}
function shopCategoryBlock(type, items, goods){
  const open = !!shopExpanded[type];
  const shown = open || items.length <= 6 ? items : items.slice(0, 6);
  const more = items.length > 6 ? '<button type="button" class="shop-more" data-shop-expand="' + type + '">' + (open ? 'しまう' : '全体を見る') + ' ›</button>' : '';
  const gridClass = goods ? 'shop-goods-grid' : 'shop-deco-grid';
  const cards = shown.map(it => goods ? shopGoodsCard(it) : shopDecoCard(it)).join('');
  return '<section class="shop-cat" id="shopCat-' + type + '"><div class="shop-sec-head"><h3>' + SHOP_TYPES[type] + '</h3>' + more + '</div><div class="' + gridClass + '">' + cards + '</div></section>';
}
function scrollShopSection(id){
  const main = document.querySelector('main');
  const sec = $('shopSec-' + id) || $('shopCat-' + id);
  if(!main || !sec) return;
  const top = sec.getBoundingClientRect().top - main.getBoundingClientRect().top + main.scrollTop - 54;
  main.scrollTo({top: Math.max(0, top), behavior: 'smooth'});
  shopCat = id;
  const tabs = $('shopCatTabs');
  if(tabs) tabs.querySelectorAll('[data-shop-tab]').forEach(b => b.classList.toggle('active', b.dataset.shopTab === id));
}
function updateShopTabFromScroll(){
  const page = $('page-shop');
  const tabs = $('shopCatTabs');
  const main = document.querySelector('main');
  if(!page || !page.classList.contains('active') || !tabs || !main) return;
  const marker = main.getBoundingClientRect().top + 72;
  let active = 'dress';
  ['dress', 'items', 'gacha'].forEach(id => {
    const el = $('shopSec-' + id);
    if(el && el.getBoundingClientRect().top <= marker) active = id;
  });
  shopCat = active;
  tabs.querySelectorAll('[data-shop-tab]').forEach(b => b.classList.toggle('active', b.dataset.shopTab === active));
}
function bindShopScroll(){
  const main = document.querySelector('main');
  if(!main || shopScrollBound) return;
  shopScrollBound = true;
  main.addEventListener('scroll', updateShopTabFromScroll, {passive: true});
}
function bindShopActions(root){
  const gs = $('giftTo');
  root.querySelectorAll('[data-item-buy]').forEach(b => b.onclick = () => {
    const it = shopItem(b.dataset.itemBuy); if(!it) return;
    if((S.coins || 0) < it.price){ showToast('コインが足りないよ'); return; }
    S.items = (S.items || []).concat([it.id]);
    if(it.type === 'theme'){ S.theme = it.value; S.themeChosen = true; saveLocal(); saveUserProfile(); applyTheme(); }
    else { if(!S.equipped) S.equipped = {frame:'',nameColor:'',bubble:'',title:'',buddy:'',bg:''}; S.equipped[it.type] = it.id; }
    addCoins(-it.price, it.name + 'を購入', false);
    applyEquipped(); touchMember(); renderShop(); showToast('🛍 ' + it.name + 'を買ったよ');
  });
  root.querySelectorAll('[data-item-on]').forEach(b => b.onclick = () => {
    const it = shopItem(b.dataset.itemOn); if(!it) return;
    if(it.type === 'theme'){ S.theme = it.value; S.themeChosen = true; saveLocal(); saveUserProfile(); applyTheme(); }
    else { if(!S.equipped) S.equipped = {frame:'',nameColor:'',bubble:'',title:'',buddy:'',bg:''}; S.equipped[it.type] = it.id; saveCoins(); }
    applyEquipped(); touchMember(); renderShop();
  });
  root.querySelectorAll('[data-item-off]').forEach(b => b.onclick = () => {
    if(S.equipped) S.equipped[b.dataset.itemOff] = '';
    saveCoins(); applyEquipped(); touchMember(); renderShop();
  });
  root.querySelectorAll('[data-gift-send]').forEach(b => b.onclick = async () => {
    const it = shopItem(b.dataset.giftSend); if(!it) return;
    const to = gs ? gs.value : '';
    if(!to){ showToast('送る相手がいないよ'); return; }
    if((S.coins || 0) < it.price){ showToast('コインが足りないよ'); return; }
    if(localPreview){ showToast('プレビューでは送れないよ'); return; }
    try{
      const gid = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const upd = {}; upd['gifts.' + gid] = {from: S.uid, fromName: myName(), to: to, emoji: it.value, name: it.name.replace(/を送る$/, ''), ts: Date.now(), claimed: false};
      await roomRef().update(upd);
      addCoins(-it.price, ((S.members[to] && S.members[to].name) || 'メンバー') + 'に' + it.value + 'を送った', false);
      renderShop();
      showToast(it.value + ' を送ったよ');
      try{ sendPushToUser(to, myName(), '🎁 ' + it.value + ' プレゼントが届いてるよ。設定のコインから受け取ってね'); }catch(e){}
    }catch(e){ showToast('送れなかった。もう一度試してね'); }
  });
  root.querySelectorAll('[data-shop-expand]').forEach(b => b.onclick = () => {
    const type = b.dataset.shopExpand;
    shopExpanded[type] = !shopExpanded[type];
    renderShop();
    const cat = $('shopCat-' + type); if(cat) cat.scrollIntoView({block: 'nearest'});
  });
}
function renderShop(){
  const bal = $('shopBalance'); if(!bal) return;
  bal.textContent = S.coins === null ? '—' : fmtYen(S.coins);
  const box = $('shopList'); if(!box) return;
  const main = document.querySelector('main');
  const keepScroll = main ? main.scrollTop : 0;
  const prevGift = $('giftTo') ? $('giftTo').value : '';
  box.classList.toggle('anim', shopAnimPending); shopAnimPending = false;
  const tabs = $('shopCatTabs');
  if(tabs){
    tabs.innerHTML = SHOP_TABS.map(t => '<button type="button" role="tab" data-shop-tab="' + t.id + '"' + (shopCat === t.id ? ' class="active"' : '') + '>' + t.label + '</button>').join('');
    tabs.querySelectorAll('[data-shop-tab]').forEach(b => b.onclick = () => {
      shopCat = b.dataset.shopTab;
      tabs.querySelectorAll('[data-shop-tab]').forEach(x => x.classList.toggle('active', x === b));
      scrollShopSection(shopCat);
    });
  }
  const catalog = shopCatalog();
  const dressHtml = SHOP_DRESS_TYPES.map(type => {
    const items = catalog.filter(it => it.type === type);
    return items.length ? shopCategoryBlock(type, items, false) : '';
  }).join('');
  const gifts = catalog.filter(it => it.type === 'gift');
  box.innerHTML =
    '<section class="shop-sec" id="shopSec-dress" data-shop-sec="dress"><div class="shop-sec-head shop-sec-title"><h3>着せ替え</h3></div>' + dressHtml + '</section>' +
    '<section class="shop-sec" id="shopSec-items" data-shop-sec="items"><div class="shop-sec-head shop-sec-title"><h3>アイテム</h3></div>' +
    '<label class="fld shop-gift-to"><span>送る相手</span><select id="giftTo"></select></label>' +
    (gifts.length ? shopCategoryBlock('gift', gifts, true) : '') +
    '</section>';
  const gs = $('giftTo');
  if(gs){
    const others = otherUids();
    gs.innerHTML = others.length ? others.map(u => '<option value="' + esc(u) + '">' + esc((S.members[u] && S.members[u].name) || 'メンバー') + '</option>').join('') : '<option value="">（部屋に他のメンバーがいない）</option>';
    if(prevGift && others.includes(prevGift)) gs.value = prevGift;
  }
  bindShopActions(box);
  bindShopScroll();
  if(main) main.scrollTop = keepScroll;
  updateShopTabFromScroll();
}
function runGacha(times){
  document.querySelectorAll('.gacha-btns button').forEach(b => { b.classList.remove('gacha-shake'); void b.offsetWidth; b.classList.add('gacha-shake'); });
  const cost = times === 10 ? 2700 : 300;
  if((S.coins || 0) < cost){ showToast('コインが足りないよ'); return; }
  const pool = shopCatalog().filter(it => it.type !== 'gift' && (S.items || []).indexOf(it.id) < 0);
  const results = [];
  let coinBack = 0;
  for(let i = 0; i < times; i++){
    const r = Math.random();
    if(pool.length && r < 0.55){
      const weights = pool.map(it => 1000 / Math.max(100, it.price));
      const total = weights.reduce((a, b) => a + b, 0);
      let x = Math.random() * total, pick = pool[0];
      for(let j = 0; j < pool.length; j++){ x -= weights[j]; if(x <= 0){ pick = pool[j]; break; } }
      pool.splice(pool.indexOf(pick), 1);
      S.items = (S.items || []).concat([pick.id]);
      results.push({label: pick.name, rare: pick.price >= 2000 ? '🌟スーパーレア' : pick.price >= 1000 ? '✨レア' : ''});
    }else{
      const prizes = [50, 50, 100, 100, 100, 300, 500, 1000];
      const p = prizes[Math.floor(Math.random() * prizes.length)];
      coinBack += p;
      results.push({label: '🪙 ' + fmtYen(p) + '円', rare: p >= 500 ? '✨レア' : ''});
    }
  }
  addCoins(-cost + coinBack, 'ガチャ' + (times === 10 ? '10連' : ''), false);
  saveCoins(); renderShop(); renderCoinCard();
  const box = $('gachaResult');
  if(box) box.innerHTML = '<div class="gacha-results">' + results.map((r, i) =>
    '<div class="gacha-result" style="animation-delay:' + (i * 180) + 'ms">' + (r.rare ? '<span class="gacha-rare">' + r.rare + '</span> ' : '') + esc(r.label) + '</div>').join('') + '</div>';
  showToast('🎰 ガチャ結果が出たよ');
}
async function saveUserProfile(){
  if(localPreview || !db || !S.uid) return;
  try{ await db.collection('users').doc(S.uid).set({name: S.name || '', avatar: S.avatar || '', birth: S.birth || '', theme: S.theme || 'pastel', themeChosen: !!S.themeChosen, bgImage: S.bgImage || '', email: S.email || '', friendCode: S.friendCode || '', updatedAt: Date.now()}, {merge: true});   }catch(e){ showToast('プロフィールを保存できませんでした'); }
  syncPublicProfile();
}
async function loadUserProfile(){
  if(!db || !S.uid) return;
  try{
    const snap = await db.collection('users').doc(S.uid).get();
    if(snap.exists){ const d = snap.data() || {};
    if(d.wiped){
      S.name = ''; S.avatar = ''; S.birth = ''; S.theme = 'pastel'; S.bgImage = ''; S.friendCode = ''; friendCodeEnsured = false;
      S.room = ''; S.members = {}; S.entries = []; chatMessages = [];
      saveLocal();
      try{ await db.collection('users').doc(S.uid).delete(); }catch(e){}
      try{ applyTheme(); applyBg(); }catch(e){}
      return;
    }
    if(d.name) S.name = d.name; if(d.avatar) S.avatar = d.avatar; if(d.birth) S.birth = d.birth; if(d.theme) S.theme = d.theme; if(d.themeChosen) S.themeChosen = true; if(d.bgImage) S.bgImage = d.bgImage; S.friendCode = d.friendCode || '';
    const themeBefore = S.theme;
    maybeAdoptSumoneTheme();
    if(themeBefore !== S.theme) saveUserProfile();
    S.coinLog = Array.isArray(d.coinLog) ? d.coinLog : [];
    S.items = Array.isArray(d.items) ? d.items : [];
    S.frame = d.frame || ''; S.lastBonus = d.lastBonus || '';
    S.equipped = (d.equipped && typeof d.equipped === 'object') ? Object.assign({frame:'',nameColor:'',bubble:'',title:'',buddy:'',bg:''}, d.equipped) : {frame: S.frame || '', nameColor:'', bubble:'', title:''};
    S.loginBonus = (d.loginBonus && typeof d.loginBonus === 'object') ? d.loginBonus : null;
    if(typeof d.font === 'string' && isOwner()) applyFont(d.font);
    if(typeof d.fontSize === 'number' && isOwner()) applyFontSize(d.fontSize);
    S.inquiryReplies = Array.isArray(d.inquiryReplies) ? d.inquiryReplies : [];
    try{ maybeShowBonus(); }catch(e){}
    S.walletMigrated = !!d.walletMigrated;
    if(typeof d.coins === 'number'){ S.coins = d.coins; }
    else{ S.coins = 0; addCoins(coinSettings.welcome, 'はじめましてボーナス', false); }
    const today = dateStrOf(new Date());
    if(S.lastBonus !== today){ S.lastBonus = today; addCoins(coinSettings.login, 'ログインボーナス', true); }
    saveLocal(); renderCoinCard(); }
    else{
      S.coins = 0; S.coinLog = []; S.items = [];
      addCoins(coinSettings.welcome, 'はじめましてボーナス', false);
      S.lastBonus = dateStrOf(new Date());
      addCoins(coinSettings.login, 'ログインボーナス', true);
      saveLocal(); renderCoinCard();
    }
  }catch(e){ /* 読めなくても手元の情報で続行 */ }
}
const THEME_COLORS = {pastel: '#fff4ea', dark: '#000000', light: '#f2f2f7', pink: '#fff5f8', blue: '#edf3fa', sunset: '#1d0f14', forest: '#0c1710', galaxy: '#0a0a1f', matcha: '#101a10', coffee: '#171009', neon: '#0d0221'};
function applyTheme(){
  const t = S.theme || 'pastel';
  document.documentElement.setAttribute('data-theme', t);
  const mc = document.querySelector('meta[name="theme-color"]');
  if(mc) mc.setAttribute('content', THEME_COLORS[t] || '#000000');
  document.querySelectorAll('.theme-btn').forEach(b => b.classList.toggle('sel', b.dataset.themeValue === t));
  document.querySelectorAll('.theme-btn').forEach(b => {
    const tv = b.dataset.themeValue;
    if(!b.dataset.label) b.dataset.label = b.textContent;
    const locked = ['sunset', 'forest', 'galaxy', 'matcha', 'coffee', 'neon'].indexOf(tv) >= 0 && (S.items || []).indexOf('theme-' + tv) < 0;
    b.textContent = locked ? b.dataset.label : b.dataset.label.replace('🔒', '');
  });
}
let bgCropState = null;
function openBgCrop(img, url){
  bgCropState = {img: img, url: url, zoom: 1, x: 0, y: 0, base: 1, fw: 0, fh: 0};
  $('bgCrop').classList.remove('hidden');
  $('bgCropImg').src = url;
  $('bgCropZoom').value = '1';
  requestAnimationFrame(() => {
    const frame = $('bgCropFrame'); if(!frame || !bgCropState) return;
    frame.style.width = ''; frame.style.margin = '';
    let fw = frame.clientWidth;
    let fh = Math.round(fw * window.innerHeight / Math.max(1, window.innerWidth));
    const maxH = Math.round(window.innerHeight * 0.64);
    if(fh > maxH){ fh = maxH; frame.style.width = Math.round(fh * window.innerWidth / Math.max(1, window.innerHeight)) + 'px'; frame.style.margin = '0 auto'; fw = frame.clientWidth; }
    frame.style.height = fh + 'px';
    bgCropState.fw = frame.clientWidth; bgCropState.fh = fh;
    bgCropState.base = Math.max(bgCropState.fw / img.naturalWidth, fh / img.naturalHeight);
    const sc = bgCropState.base;
    bgCropState.x = (bgCropState.fw - img.naturalWidth * sc) / 2;
    bgCropState.y = (fh - img.naturalHeight * sc) / 2;
    applyBgCropPos();
  });
}
function applyBgCropPos(){
  const st = bgCropState; if(!st) return;
  const sc = st.base * st.zoom;
  const w = st.img.naturalWidth * sc, h = st.img.naturalHeight * sc;
  st.x = Math.min(0, Math.max(st.fw - w, st.x));
  st.y = Math.min(0, Math.max(st.fh - h, st.y));
  const im = $('bgCropImg');
  im.style.width = w + 'px'; im.style.height = h + 'px';
  im.style.left = st.x + 'px'; im.style.top = st.y + 'px';
}
function closeBgCrop(){
  const ov = $('bgCrop'); if(ov) ov.classList.add('hidden');
  if(bgCropState && bgCropState.url){ try{ URL.revokeObjectURL(bgCropState.url); }catch(e){} }
  bgCropState = null;
}
function confirmBgCrop(){
  const st = bgCropState; if(!st) return;
  const sc = st.base * st.zoom;
  const sx = -st.x / sc, sy = -st.y / sc, sw = st.fw / sc, sh = st.fh / sc;
  const outW = 1080, outH = Math.round(1080 * st.fh / Math.max(1, st.fw));
  const cv = document.createElement('canvas'); cv.width = outW; cv.height = outH;
  cv.getContext('2d').drawImage(st.img, sx, sy, sw, sh, 0, 0, outW, outH);
  S.bgImage = cv.toDataURL('image/jpeg', 0.82);
  saveLocal(); saveUserProfile(); applyBg();
  closeBgCrop();
  showToast('背景を設定したよ');
}
let avaCropState = null;
function openAvaCrop(img, url, onDone){
  avaCropState = {img: img, url: url, zoom: 1, x: 0, y: 0, base: 1, fw: 0, onDone: onDone};
  $('avaCrop').classList.remove('hidden');
  $('avaCropImg').src = url;
  $('avaCropZoom').value = '1';
  requestAnimationFrame(() => {
    const frame = $('avaCropFrame'); if(!frame || !avaCropState) return;
    const fw = frame.clientWidth;
    avaCropState.fw = fw;
    avaCropState.base = Math.max(fw / img.naturalWidth, fw / img.naturalHeight);
    const sc = avaCropState.base;
    avaCropState.x = (fw - img.naturalWidth * sc) / 2;
    avaCropState.y = (fw - img.naturalHeight * sc) / 2;
    applyAvaCropPos();
  });
}
function applyAvaCropPos(){
  const st = avaCropState; if(!st) return;
  const sc = st.base * st.zoom;
  const w = st.img.naturalWidth * sc, h = st.img.naturalHeight * sc;
  st.x = Math.min(0, Math.max(st.fw - w, st.x));
  st.y = Math.min(0, Math.max(st.fw - h, st.y));
  const im = $('avaCropImg');
  im.style.width = w + 'px'; im.style.height = h + 'px';
  im.style.left = st.x + 'px'; im.style.top = st.y + 'px';
}
function closeAvaCrop(){
  const ov = $('avaCrop'); if(ov) ov.classList.add('hidden');
  if(avaCropState && avaCropState.url){ try{ URL.revokeObjectURL(avaCropState.url); }catch(e){} }
  avaCropState = null;
}
function confirmAvaCrop(){
  const st = avaCropState; if(!st) return;
  const sc = st.base * st.zoom;
  const sx = -st.x / sc, sy = -st.y / sc, sw = st.fw / sc;
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
  cv.getContext('2d').drawImage(st.img, sx, sy, sw, sw, 0, 0, 256, 256);
  const dataUrl = cv.toDataURL('image/jpeg', 0.85);
  const cb = st.onDone;
  closeAvaCrop();
  if(cb) cb(dataUrl);
}
function applyBg(){
  const layer = $('bgLayer'); if(!layer) return;
  if(S.bgImage){
    layer.style.backgroundImage = 'url(' + S.bgImage + ')';
    layer.style.display = 'block';
    document.documentElement.setAttribute('data-bgimg', '1');
  }else{
    layer.style.backgroundImage = '';
    layer.style.display = layer.dataset.pattern ? 'block' : 'none';
    document.documentElement.removeAttribute('data-bgimg');
  }
  const st = $('bgPhotoState'); if(st) st.textContent = S.bgImage ? '背景：写真を設定中' : '背景：写真なし';
}
function hasProfile(){ return !!(S.name && S.name.trim()); }
function showProfileView(){
  const pn = $('profName'); if(pn) pn.value = S.name || '';
  const pv = $('profAvatarPreview'); if(pv) pv.innerHTML = S.avatar ? '<img src="' + S.avatar + '" alt="">' : esc((S.name || '？').slice(0, 1));
  showView('profile');
}
async function deleteRoomCompletelyClient(code){
  const ref = db.collection('diaryrooms').doc(code);
  const ents = await ref.collection('entries').get();
  const photoIds = new Set();
  ents.docs.forEach(d => ((d.data().photos || [])).forEach(p => photoIds.add(p)));
  for(const d of ents.docs) await d.ref.delete();
  const msgs = await ref.collection('messages').get();
  for(const d of msgs.docs) await d.ref.delete();
  for(const pid of photoIds){
    try{ const mref = ref.collection('media').doc(pid); const ch = await mref.collection('chunks').get(); for(const c of ch.docs) await c.ref.delete(); await mref.delete(); }catch(e){ /* skip */ }
  }
  await ref.delete();
}
const ROOM_TYPES = {lover: {label: '恋人', icon: '💕'}, friend: {label: '友達', icon: '👥'}, family: {label: '家族', icon: '🏠'}, group: {label: 'グループ', icon: '🎉'}};
function roomTypeLabel(t){ const r = ROOM_TYPES[t]; return r ? r.icon + ' ' + r.label : ''; }
let roomTypePickCb = null;
function showRoomTypePick(cb){
  roomTypePickCb = cb;
  const nameInput = $('roomNameInput'); if(nameInput) nameInput.value = '';
  $('roomTypePick').classList.remove('hidden');
}
function pickedRoomName(){
  const nameInput = $('roomNameInput');
  return ((nameInput && nameInput.value) || '').trim().slice(0, 16);
}
async function setRoomType(code, type){
  try{
    await db.collection('diaryrooms').doc(code).update({roomType: type, updatedAt: Date.now()});
    await fetchMyRooms();
    renderRoomSettings(); renderHomeRooms();
    showToast('タイプを変更したよ');
  }catch(e){ showToast('変更できませんでした'); }
}
async function createRoomFromSettings(roomType){
  const roomName = pickedRoomName();
  if(localPreview){
    const code = 'p' + String(Date.now()).slice(-5);
    const now = Date.now();
    const members = {}; members[S.uid] = {name: myName(), lastSeen: now};
    myRooms.push({code: code, owner: S.uid, members: members, createdAt: now, updatedAt: now, lastMsg: null, lastRead: {}, type: '', roomType: roomType || '', roomName: roomName, dailyQ: null});
    previewRoomStore[code] = {roomType: roomType || '', roomName: roomName, members: members, entries: [], roomPlay: emptyRoomPlay()};
    activateRoom(code);
    showToast('部屋を作ったよ');
    return;
  }
  for(let tries = 0; tries < 5; tries++){
    const code = genCode();
    const ref = db.collection('diaryrooms').doc(code);
    const snap = await ref.get();
    if(snap.exists) continue;
    const payload = {createdAt: Date.now(), updatedAt: Date.now(), owner: S.uid, roomType: roomType || '', members:{}, pushSubs:{}, lastRead:{}};
    if(roomName) payload.roomName = roomName;
    await ref.set(payload);
    await fetchMyRooms();
    activateRoom(code);
    showToast('部屋を作ったよ：' + code.toUpperCase());
    return;
  }
  showToast('作れなかった。もう一度試してね');
}
function renderRoomSettings(){
  const inB = $('roomInBlock'); if(!inB) return;
  const has = !!S.room;
  inB.classList.toggle('hidden', !has);
  if(has){
    const sc = $('shareCode'); if(sc) sc.textContent = S.room.toUpperCase();
    const cn = $('curRoomName');
    if(cn){ const cur = myRooms.find(r => r.code === S.room); cn.textContent = cur ? roomDisplayName(cur) : '読み込み中…'; }
  }
  const list = $('roomList'); if(!list) return;
  const mainRooms = myRooms.filter(r => !isDmRoom(r));
  if(!mainRooms.length){ list.innerHTML = '<p class="muted">まだ部屋がありません</p>'; return; }
  list.innerHTML = mainRooms.map(r => {
    const cur = r.code === S.room;
    return '<div class="room-item' + (cur ? ' cur' : '') + '"><div class="room-item-main"><b>' + esc(roomDisplayName(r)) + '</b><br><span class="muted">' + (r.roomType ? esc(roomTypeLabel(r.roomType)) + '　' : '') + 'コード：' + esc(r.code.toUpperCase()) + (cur ? ' ・ 開いてる' : '') + '</span></div>' +
      (cur ? '' : '<button class="small secondary" data-open-room="' + esc(r.code) + '">開く</button>') +
      (r.owner === S.uid ? '<button class="small secondary" data-type-room="' + esc(r.code) + '">タイプ</button>' : '') +
      (r.owner === S.uid ? '<button class="small secondary danger-btn" data-del-room="' + esc(r.code) + '">削除</button>' : '') +
      '</div>';
  }).join('');
  list.querySelectorAll('[data-open-room]').forEach(b => b.onclick = () => switchRoom(b.dataset.openRoom));
  list.querySelectorAll('[data-del-room]').forEach(b => b.onclick = () => deleteMyRoom(b.dataset.delRoom));
  list.querySelectorAll('[data-type-room]').forEach(b => b.onclick = () => showRoomTypePick(t => setRoomType(b.dataset.typeRoom, t)));
}

function genCode(){
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'; let c = '';
  for(let i = 0; i < 6; i++) c += chars[Math.floor(Math.random() * chars.length)];
  return c;
}
async function createRoom(roomType){
  const name = $('myNameInput') ? $('myNameInput').value.trim() : ''; if(name) S.name = name;
  const roomName = pickedRoomName();
  for(let tries = 0; tries < 5; tries++){
    const code = genCode();
    const ref = db.collection('diaryrooms').doc(code);
    const snap = await ref.get();
    if(snap.exists) continue;
    const payload = {createdAt: Date.now(), updatedAt: Date.now(), owner: S.uid, roomType: roomType || '', members:{}, pushSubs:{}, lastRead:{}};
    if(roomName) payload.roomName = roomName;
    await ref.set(payload);
    S.room = code; S.roomType = roomType || ''; skipKickCheckUntil = Date.now() + 20000; saveLocal(); enterMain(); return;
  }
  $('roomMsg').textContent = 'コードを作れなかった。もう一度試してね';
}
async function joinRoom(code){
  code = String(code || '').trim().toLowerCase();
  if(code.length < 4){ $('roomMsg').textContent = '部屋コードを入れてね'; return false; }
  const name = $('myNameInput') ? $('myNameInput').value.trim() : ''; if(name) S.name = name;
  try{
    const snap = await db.collection('diaryrooms').doc(code).get();
    if(!snap.exists){ $('roomMsg').textContent = 'その部屋は見つかりませんでした'; showToast('その部屋は見つかりませんでした'); return false; }
    if((snap.data() || {}).deletedAt){ $('roomMsg').textContent = 'この部屋は削除されています（7日以内なら運営に問い合わせで復元できます）'; showToast('この部屋は削除されています'); return false; }
    activateRoom(code); return true;
  }catch(e){ $('roomMsg').textContent = '参加できませんでした（' + ((e && e.code) || 'error') + '）'; showToast('参加できませんでした'); return false; }
}
function enterMain(){
  memberSeenInRoom = false;
  startConfigWatch();
  showView('main');
  startSync();
  renderAll();
  renderRoomSettings();
  renderHomeRooms();
  fetchMyRooms().then(() => {
    try{
      const cur = myRooms.find(r => r.code === S.room);
      const main = myRooms.find(r => r.type !== 'dm');
      if(cur && cur.type === 'dm' && main && main.code !== S.room){ activateRoom(main.code); return; }
      renderRoomSettings(); renderHomeRooms(); renderHomeAnniversary(); applyRoomWording();
      try{ renderQuestionsPage(); }catch(e2){}
    }catch(e){}
  });
  ensureFriendCode();
}
async function leaveRoom(){
  // 退出したら相手側で「相方なし」判定になるよう、自分の記録を部屋から外す
  try{
    if(S.room && S.uid && roomRef()){
      const del = firebase.firestore.FieldValue.delete();
      const upd = {updatedAt: Date.now()};
      ['members', 'pushSubs', 'lastRead', 'typing', 'reminders'].forEach(k => { upd[k + '.' + S.uid] = del; });
      await roomRef().update(upd);
      const prune = obj => { const o = Object.assign({}, obj || {}); delete o[S.uid]; return o; };
      S.members = prune(S.members); S.pushSubs = prune(S.pushSubs); S.lastRead = prune(S.lastRead); S.typing = prune(S.typing); S.reminders = prune(S.reminders);
    }
  }catch(e){ /* 記録を外せなくても退出は続行する */ }
  const leftCode = S.room;
  stopSync(); S.room = ''; S.entries = []; S.members = {}; S.pushSubs = {}; saveLocal();
  await fetchMyRooms();
  const next = nextMainRoom(leftCode);
  if(next) activateRoom(next.code);
  else enterMain();
}

/* ---------- 同期 ---------- */
let unsub = null, entriesUnsub = null, syncStarted = false, lastTouchAt = 0;
let memberSeenInRoom = false;
let skipKickCheckUntil = 0;
function handleKicked(){
  memberSeenInRoom = false;
  stopSync();
  const kickedCode = S.room;
  S.room = ''; S.entries = []; S.members = {}; S.pushSubs = {}; S.lastRead = {}; S.typing = {}; S.reminders = {};
  saveLocal();
  showToast('この部屋から追放されました');
  fetchMyRooms().then(() => {
    const next = nextMainRoom(kickedCode);
    if(next) activateRoom(next.code);
    else enterMain();
  });
}
function startSync(){
  if(!firebaseReady || !auth || !auth.currentUser || !S.room || syncStarted) return;
  syncStarted = true;
  (async () => {
    let kicked = false;
    try{
      if(Date.now() > skipKickCheckUntil){
        const snap0 = await roomRef().get();
        if(snap0.exists){ const ms0 = (snap0.data() || {}).members || {}; if(Object.keys(ms0).length > 0 && !ms0[S.uid]) kicked = true; }
      }
    }catch(e){ /* ignore */ }
    if(kicked){ handleKicked(); return; }
    touchMember(true);
  })();
  ensurePushRegistration();
  unsub = roomRef().onSnapshot(snap => {
    if(!snap.exists){ roomRef().set({createdAt: Date.now(), updatedAt: Date.now()}, {merge: true}).catch(() => {}); return; }
    applyRemoteRoom(snap.data() || {});
  }, err => { console.warn('sync error', err); notifySyncProblem('部屋の同期に失敗したよ。通信を確認してね'); });
  entriesUnsub = entriesRef().orderBy('date', 'desc').onSnapshot(snap => {
    entriesLoaded = true;
    S.entries = snap.docs.map(d => Object.assign({id: d.id}, d.data())).filter(e => !e.hidden);
    S.entries.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
    renderTimeline(); renderCalendar(); renderGrid(); renderHomeAnniversary(); renderHomeAlbum();
    if($('page-album') && $('page-album').classList.contains('active')) renderAlbum();
    if(currentEntryId) renderEntryDetail();
  }, async err => {
    console.warn('entries sync error', err);
    try{
      const snap = await entriesRef().orderBy('date', 'desc').get();
      S.entries = snap.docs.map(d => Object.assign({id: d.id}, d.data())).filter(e => !e.hidden);
      renderTimeline(); renderCalendar(); renderGrid(); renderHomeAnniversary(); renderHomeAlbum();
      if($('page-album') && $('page-album').classList.contains('active')) renderAlbum();
      if(currentEntryId) renderEntryDetail();
    }catch(e2){ console.warn('entries fetch failed', e2); notifySyncProblem('日記を読み込めなかったよ。通信を確認してね'); }
  });
  chatUnsub = messagesRef().orderBy('ts', 'asc').limitToLast(300).onSnapshot(snap => {
    chatMessages = snap.docs.map(d => Object.assign({id: d.id}, d.data()));
    try{ renderTalkBadge(); }catch(e){}
    renderChat();
    if($('page-chat') && $('page-chat').classList.contains('active')){ scrollChatBottom(); markChatRead(); }
  }, err => { console.warn('chat sync error', err); notifySyncProblem('トークの同期に失敗したよ。通信を確認してね'); });
}
function stopSync(){
  if(unsub){ try{ unsub(); }catch(e){} unsub = null; }
  if(entriesUnsub){ try{ entriesUnsub(); }catch(e){} entriesUnsub = null; }
  if(chatUnsub){ try{ chatUnsub(); }catch(e){} chatUnsub = null; }
  syncStarted = false;
}
function syncMapAuthoritative(local, remote){
  // リモートに無いキーは「消えた」ものとして扱う（退出した相手を残さない）。ただし自分の分だけは手元を保持する
  const next = Object.assign({}, remote);
  if(S.uid && local && local[S.uid] !== undefined && next[S.uid] === undefined) next[S.uid] = local[S.uid];
  return next;
}
function handleRoomDeleted(){
  memberSeenInRoom = false;
  stopSync();
  const deletedCode = S.room;
  S.room = ''; S.entries = []; S.members = {}; S.pushSubs = {}; S.lastRead = {}; S.typing = {}; S.reminders = {};
  saveLocal();
  showToast('この部屋は削除されました');
  fetchMyRooms().then(() => {
    const next = nextMainRoom(deletedCode);
    if(next) activateRoom(next.code);
    else enterMain();
  });
}
function applyRemoteRoom(d){
  if(d.deletedAt && S.room){ handleRoomDeleted(); return; }
  if(d.members && typeof d.members === 'object'){
    if(d.members[S.uid]) memberSeenInRoom = true;
    else if(memberSeenInRoom && Object.keys(d.members).length > 0 && S.room){ handleKicked(); return; }
  }
  if(d.members && typeof d.members === 'object'){
    const next = {};
    Object.keys(d.members).forEach(k => { const r = d.members[k] || {}; const l = (S.members || {})[k] || {}; next[k] = (l.lastSeen && (r.lastSeen || 0) < (l.lastSeen || 0)) ? l : r; });
    if(S.uid && !next[S.uid] && (S.members || {})[S.uid]) next[S.uid] = S.members[S.uid];
    S.members = next;
  }
  if(d.pushSubs && typeof d.pushSubs === 'object'){ S.pushSubs = syncMapAuthoritative(S.pushSubs, d.pushSubs); }
  if(d.reminders && typeof d.reminders === 'object'){ S.reminders = syncMapAuthoritative(S.reminders, d.reminders); }
  if(d.lastRead && typeof d.lastRead === 'object'){ S.lastRead = syncMapAuthoritative(S.lastRead, d.lastRead); }
  if(d.typing && typeof d.typing === 'object'){ S.typing = syncMapAuthoritative(S.typing, d.typing); renderTyping(); }
  if(d.coinGifts && typeof d.coinGifts === 'object'){ S.coinGifts = d.coinGifts; renderCoinCard(); }
  if(d.gifts && typeof d.gifts === 'object'){ S.gifts = d.gifts; renderCoinCard(); }
  if('dailyQ' in d){ S.dailyQ = (d.dailyQ && typeof d.dailyQ === 'object') ? d.dailyQ : null; }
  if('qState' in d){ S.qState = (d.qState && typeof d.qState === 'object') ? d.qState : null; }
  if('qPacks' in d){ S.qPacks = (d.qPacks && typeof d.qPacks === 'object') ? d.qPacks : {}; try{ renderQuestionsPage(); }catch(e){} }
  if('anniversary' in d){ S.anniversary = (typeof d.anniversary === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.anniversary)) ? d.anniversary : ''; }
  if('roomType' in d){ S.roomType = d.roomType || ''; }
  if('roomName' in d){ S.roomName = d.roomName || ''; }
  if('roomPlay' in d){ S.roomPlay = (d.roomPlay && typeof d.roomPlay === 'object') ? d.roomPlay : emptyRoomPlay(); }
  if('homeNotes' in d){ S.homeNotes = (d.homeNotes && typeof d.homeNotes === 'object') ? d.homeNotes : {}; }
  if('memos' in d){ S.memos = (d.memos && typeof d.memos === 'object' && !Array.isArray(d.memos)) ? d.memos : {}; try{ renderCalendar(); renderHomeNextMemo(); }catch(e){} }
  if('qNudge' in d){ S.qNudge = (d.qNudge && typeof d.qNudge === 'object') ? d.qNudge : null; }
  try{ ensureQuestion(); renderHomeDaily(); renderHomeNotes(); renderHomeAnniversary(); applyRoomWording(); renderQuestionsPage(); }catch(e){}
  const anniInput = $('anniversaryInput'); if(anniInput && document.activeElement !== anniInput) anniInput.value = S.anniversary || '';
  if(!S.walletMigrated && d.wallet && typeof d.wallet.coins === 'number'){
    S.coins = Math.max((typeof S.coins === 'number' ? S.coins : 0), d.wallet.coins);
    S.walletMigrated = true;
    saveCoins(); renderCoinCard();
  }
  saveLocal();
  renderHeader();
  refreshAvatars();
}
async function pushFields(obj){
  if(!firebaseReady || !S.room) return;
  const upd = {updatedAt: Date.now()};
  Object.keys(obj).forEach(k => {
    const v = obj[k];
    if(v && typeof v === 'object' && !Array.isArray(v) && ['members', 'pushSubs', 'lastRead', 'typing', 'reminders'].indexOf(k) >= 0){
      Object.keys(v).forEach(sub => { upd[k + '.' + sub] = v[sub]; });
    }else upd[k] = v;
  });
  try{ await roomRef().update(upd); }
  catch(e){
    try{ await roomRef().set(Object.assign({}, obj, {updatedAt: Date.now()}), {merge: true}); }
    catch(e2){ console.warn('push failed', e2); showToast('部屋への保存に失敗したよ'); }
  }
}
function touchMember(force){
  if(!S.uid || !S.room) return;
  const now = Date.now();
  const cur = (S.members || {})[S.uid] || {};
  if(!force && cur.name === myName() && now - (cur.lastSeen || 0) < 60000 && now - lastTouchAt < 60000) return;
  lastTouchAt = now;
  S.members[S.uid] = Object.assign({}, cur, {email: S.email, name: myName(), avatar: S.avatar || (cur && cur.avatar) || '', birth: S.birth || (cur && cur.birth) || '', frame: equippedValue('frame'), nameColor: equippedValue('nameColor'), title: equippedValue('title'), buddy: equippedValue('buddy'), coins: (typeof S.coins === 'number' ? S.coins : (cur.coins || 0)), lastSeen: now});
  saveLocal();
  pushFields({members: {[S.uid]: S.members[S.uid]}});
}
function avatarOf(uid){ if(uid && uid === S.uid && S.avatar) return S.avatar; const m = uid && S.members ? S.members[uid] : null; return (m && m.avatar) || ''; }
function avaInner(uid, name){
  const a = avatarOf(uid);
  if(a) return '<img src="' + a + '" alt="">';
  return esc(uid ? (name || '？').slice(0, 1) : '🎞');
}
function refreshAvatars(){
  const el = $('partnerInitial'); if(el) el.innerHTML = othersAvatarHtml();
  const mp = $('myAvatarPreview'); if(mp) mp.innerHTML = avaInner(S.uid, myName());
  const ca = $('chatPartnerAva'); if(ca) ca.innerHTML = othersAvatarHtml();
}
function renderHeader(){
  refreshAvatars();
  const pn = $('partnerNameText'); if(pn) pn.textContent = othersLabel();
}

/* ---------- プッシュ通知 ---------- */
let swRegPromise = null, pushSubSaved = false, myPushState = '';
function pushSupported(){ return ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window); }
function registerSW(){
  if(!('serviceWorker' in navigator)) return Promise.resolve(null);
  if(!swRegPromise) swRegPromise = navigator.serviceWorker.register('./sw.js', {scope: './', updateViaCache: 'none'}).catch(e => { console.warn('sw failed', e); showToast('オフライン用の準備ができなかったよ'); return null; });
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
    pushFields({pushSubs: {[S.uid]: S.pushSubs[S.uid]}});
    syncPublicProfile();
  }catch(e){ console.warn('push register failed', e); myPushState = '未設定'; renderPushState(); showToast('通知の登録に失敗したよ'); }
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
  const on = pushActive();
  el.textContent = on ? 'プッシュ通知：有効化済み ✓' : 'プッシュ通知：未設定（iPhoneはホーム画面に追加したアイコンから開いたときだけ届きます）';
  const btn = $('pushEnable'); if(btn) btn.style.display = on ? 'none' : '';
  renderReminder();
}
function myReminder(){ return (S.reminders && S.reminders[S.uid]) || {enabled:false, time:'21:00', lastSent:''}; }
function renderReminder(){
  const st = $('reminderState'); if(!st) return;
  const r = myReminder();
  st.textContent = r.enabled ? ('オン（毎日 ' + (r.time || '21:00') + '）') : 'オフ';
  const t = $('reminderTime'); if(t && document.activeElement !== t) t.value = r.time || '21:00';
  const b = $('reminderToggle'); if(b) b.textContent = r.enabled ? 'リマインダーをオフにする' : 'リマインダーをオンにする';
}
async function saveReminder(patch){
  if(!S.uid) return;
  const r = Object.assign({}, myReminder(), patch);
  S.reminders = Object.assign({}, S.reminders, {[S.uid]: r});
  saveLocal();
  await pushFields({reminders: {[S.uid]: S.reminders[S.uid]}});
  renderReminder();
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
function sendPushToOthers(title, body){
  otherUids().forEach(uid => {
    const sub = (S.pushSubs || {})[uid];
    if(sub){ postPush(sub, title, body).catch(() => {}); return; }
    const f = friendsList.find(x => x.uid === uid);
    if(f && f.friendCode && db){
      db.collection('publicProfiles').doc(f.friendCode).get().then(snap => {
        const d = snap.exists ? (snap.data() || {}) : {};
        if(d.pushSub) postPush(d.pushSub, title, body).catch(() => {});
      }).catch(() => {});
    }
  });
}
function sendPushToUser(uid, title, body){
  if(!uid || uid === S.uid) return;
  const sub = (S.pushSubs || {})[uid]; if(sub) postPush(sub, title, body).catch(() => {});
}

function isGoogleUser(){
  const u = auth && auth.currentUser;
  return !!u && (u.providerData || []).some(p => p.providerId === 'google.com');
}
async function reauthWithPassword(pass){
  const u = auth.currentUser;
  const cred = firebase.auth.EmailAuthProvider.credential(u.email, pass);
  await u.reauthenticateWithCredential(cred);
}
function authErrText(err){
  const c = err && err.code ? err.code : '';
  if(c === 'auth/wrong-password' || c === 'auth/invalid-credential') return '今のパスワードが違うみたい';
  if(c === 'auth/invalid-email') return 'メールアドレスの形式が違うみたい';
  if(c === 'auth/email-already-in-use') return 'そのメールアドレスは既に使われています';
  if(c === 'auth/weak-password') return 'パスワードが弱いみたい。もっと長くしてね';
  if(c === 'auth/requires-recent-login') return '「今のパスワード」を入れてから、もう一度押してね';
  if(c === 'auth/user-token-expired') return 'ログインの有効期限が切れています。一度ログアウトして、ログインし直してから試してね';
  if(c === 'auth/user-disabled') return 'このアカウントは停止されています';
  return 'できませんでした（' + (c || 'エラー') + '）';
}

/* ---------- 管理設定（メンテナンス・BAN） ---------- */
const OWNER_EMAIL = 'r3815027@gmail.com';
let appConfig = {maintenance: false, message: ''};
let banConfig = {uids: [], rooms: [], uidUntil: {}};
let configLoaded = false, bansLoaded = false;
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
  if(!configLoaded || !bansLoaded){ el.classList.add('hidden'); return; }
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
  db.collection('config').doc('diary').onSnapshot(snap => {
    const d = snap.exists ? (snap.data() || {}) : {};
    appConfig = {maintenance: !!d.maintenance, message: d.message || '', announcements: Array.isArray(d.announcements) ? d.announcements : []}; try{ renderNoticeBadge(); }catch(e){}
    eventConfig = {events: Array.isArray(d.events) ? d.events : [], hidden: Array.isArray(d.hiddenEvents) ? d.hiddenEvents : []};
    if(d.coinSettings && typeof d.coinSettings === 'object') coinSettings = Object.assign({}, coinSettings, d.coinSettings);
    if(Array.isArray(d.shopItems) && d.shopItems.length) shopItemsRemote = d.shopItems;
    try{ renderCoinCard(); }catch(e){}
    calEventsCache = {year: 0, map: null};
    try{ renderCalendar(); }catch(e){}
    configLoaded = true;
    applyAccessState();
  }, () => {});
  db.collection('config').doc('diaryBans').onSnapshot(snap => {
    const d = snap.exists ? (snap.data() || {}) : {};
    banConfig = {uids: Array.isArray(d.uids) ? d.uids : [], rooms: Array.isArray(d.rooms) ? d.rooms : [], uidUntil: (d.uidUntil && typeof d.uidUntil === 'object' && !Array.isArray(d.uidUntil)) ? d.uidUntil : {}};
    bansLoaded = true;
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
function drawScaledCanvas(img, maxDim){
  const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * scale)), h = Math.max(1, Math.round(img.naturalHeight * scale));
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  cv.getContext('2d').drawImage(img, 0, 0, w, h);
  return cv;
}
function canvasThumb(cv, maxDim, q){
  const scale = Math.min(1, maxDim / Math.max(cv.width, cv.height));
  const w = Math.max(1, Math.round(cv.width * scale)), h = Math.max(1, Math.round(cv.height * scale));
  const t = document.createElement('canvas'); t.width = w; t.height = h;
  t.getContext('2d').drawImage(cv, 0, 0, w, h);
  return t.toDataURL('image/jpeg', q);
}
function applyFilmStamp(cv, dateStr){
  const w = cv.width, h = cv.height;
  const bar = Math.max(16, Math.round(h * 0.075));
  const out = document.createElement('canvas');
  out.width = w; out.height = h + bar * 2;
  const ctx = out.getContext('2d');
  ctx.fillStyle = '#101010'; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(cv, 0, bar);
  const holeW = Math.round(w * 0.042), holeH = Math.round(bar * 0.5), gap = Math.round(w * 0.03);
  const hy = Math.round((bar - holeH) / 2);
  ctx.fillStyle = '#dcdcdc';
  for(let x = gap; x + holeW <= w - gap; x += holeW + gap){
    ctx.beginPath(); ctx.roundRect(x, hy, holeW, holeH, Math.round(holeH * 0.3)); ctx.fill();
    ctx.beginPath(); ctx.roundRect(x, bar + h + hy, holeW, holeH, Math.round(holeH * 0.3)); ctx.fill();
  }
  const d = new Date(dateStr + 'T00:00:00');
  if(!isNaN(d)){
    const label = "'" + String(d.getFullYear()).slice(2) + ' ' + (d.getMonth() + 1) + ' ' + d.getDate();
    ctx.font = 'bold ' + Math.round(bar * 0.66) + 'px "Courier New", monospace';
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    ctx.shadowColor = '#ff7b00'; ctx.shadowBlur = Math.round(bar * 0.22);
    ctx.fillStyle = '#ffa53c';
    const tx = w - Math.round(w * 0.035), ty = bar + h - Math.round(bar * 0.62);
    ctx.fillText(label, tx, ty); ctx.fillText(label, tx, ty);
  }
  return out;
}
const MAX_PHOTO_FILE_BYTES = 20 * 1024 * 1024;
const MAX_PHOTO_B64 = 900000;
function compressPhotoData(img, stampDate){
  let maxDim = 1080, quality = 0.74;
  let full, thumb;
  const render = () => {
    if(stampDate){
      try{
        const stamped = applyFilmStamp(drawScaledCanvas(img, maxDim), stampDate);
        full = stamped.toDataURL('image/jpeg', quality);
        thumb = canvasThumb(stamped, 320, 0.68);
        return;
      }catch(e){ console.warn('stamp failed, fallback', e); }
    }
    full = drawScaled(img, maxDim, quality);
    thumb = drawScaled(img, 320, 0.68);
  };
  render();
  let guard = 0;
  while(full && full.split(',')[1] && full.split(',')[1].length > MAX_PHOTO_B64 && guard < 5){
    guard++;
    if(quality > 0.52) quality -= 0.08;
    else maxDim = Math.max(720, Math.round(maxDim * 0.82));
    render();
  }
  return {full, thumb};
}
async function uploadPhoto(file, stampDate){
  if(localPreview){
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('photo-read'));
      reader.readAsDataURL(file);
    });
    const mediaId = 'preview-' + uid2();
    mediaMetaCache[mediaId] = {thumb: dataUrl};
    mediaFullCache[mediaId] = dataUrl;
    return mediaId;
  }
  if(file && file.size > MAX_PHOTO_FILE_BYTES) throw new Error('photo-too-large');
  const {img, url} = await loadImageFromFile(file);
  const packed = compressPhotoData(img, stampDate);
  const full = packed.full, thumb = packed.thumb;
  URL.revokeObjectURL(url);
  const b64 = (full || '').split(',')[1] || '';
  if(!b64) throw new Error('photo-empty');
  if(b64.length > MAX_PHOTO_B64) throw new Error('photo-too-large');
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

async function deleteMediaCompletely(mediaId){
  try{
    const ref = roomRef().collection('media').doc(mediaId);
    const chunks = await ref.collection('chunks').get();
    for(const ch of chunks.docs) await ch.ref.delete();
    await ref.delete();
  }catch(e){ console.warn('media delete failed', e); showToast('写真の削除に失敗したよ'); }
}

/* ---------- 日記 ---------- */
let currentEntryId = null;
let editorState = {id: null, photos: []};
let viewerList = [], viewerIdx = 0;
const entryById = id => S.entries.find(e => e.id === id);

function renderMemory(){
  const box = $('memoryBox'); if(!box) return;
  if(!S.room || tlQuery || tlTag || tlFavOnly){ box.innerHTML = ''; return; }
  const t = todayStr(); const md = t.slice(5);
  const mems = S.entries.filter(e => e.date && e.date.slice(5) === md && e.date < t);
  if(!mems.length){ box.innerHTML = ''; return; }
  box.innerHTML = '<div class="memory-head">🎞 思い出</div>' + mems.slice(0, 3).map(e => {
    const years = parseInt(t.slice(0, 4), 10) - parseInt(e.date.slice(0, 4), 10);
    const excerpt = (e.body || '').length > 60 ? (e.body.slice(0, 60) + '…') : (e.body || '');
    return '<article class="entry-card memory-card" data-mem="' + esc(e.id) + '">' +
      '<div class="entry-date">' + years + '年前の今日 ・ ' + esc(dateLabel(e.date)) + '</div>' +
      (e.title ? '<h3 class="entry-title">' + esc(e.title) + '</h3>' : '') +
      (excerpt ? '<p class="entry-body">' + esc(excerpt) + '</p>' : '') +
      ((e.photos && e.photos.length) ? '<div class="tl-photos"><img class="tl-thumb" data-mthumb="' + esc(e.photos[0]) + '" alt=""></div>' : '') +
      '</article>';
  }).join('');
  box.querySelectorAll('[data-mem]').forEach(cd => cd.onclick = () => openEntry(cd.dataset.mem));
  box.querySelectorAll('[data-mthumb]').forEach(img => { getMediaMeta(img.dataset.mthumb).then(m => { if(m && m.thumb) img.src = m.thumb; }).catch(() => {}); });
}
function pinLegacyHash(pin){ let hh = 0; for(let i = 0; i < pin.length; i++){ hh = (hh * 31 + pin.charCodeAt(i)) | 0; } return 'h' + hh; }
function pinHash(pin){ return pinLegacyHash(pin); }
function getPinHash(){ try{ return localStorage.getItem('film_pin_hash') || ''; }catch(e){ return ''; } }
function bytesToB64(bytes){ let s = ''; bytes.forEach(b => { s += String.fromCharCode(b); }); return btoa(s); }
function b64ToBytes(b64){ const raw = atob(b64); const out = new Uint8Array(raw.length); for(let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i); return out; }
async function pinHashStrong(pin, saltB64){
  if(!window.crypto || !crypto.subtle) return pinLegacyHash(pin);
  const salt = saltB64 ? b64ToBytes(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({name: 'PBKDF2', salt: salt, iterations: 120000, hash: 'SHA-256'}, key, 256);
  return 'pbkdf2$120000$' + bytesToB64(salt) + '$' + bytesToB64(new Uint8Array(bits));
}
async function pinMatches(pin, stored){
  if(!stored) return false;
  if(String(stored).indexOf('pbkdf2$') === 0){
    const parts = String(stored).split('$');
    if(parts.length !== 4) return false;
    const next = await pinHashStrong(pin, parts[2]);
    return next === stored;
  }
  return pinLegacyHash(pin) === stored;
}
async function savePinHash(pin){
  const hashed = await pinHashStrong(pin);
  try{ localStorage.setItem('film_pin_hash', hashed); sessionStorage.setItem('film_unlocked', '1'); }catch(e){}
}
let lockInput = '';
function renderLockDots(){
  const d = $('lockDots'); if(!d) return;
  d.innerHTML = [0, 1, 2, 3].map(i => '<span class="' + (i < lockInput.length ? 'on' : '') + '"></span>').join('');
}
function showLockIfNeeded(){
  if(!getPinHash()) return;
  let un = ''; try{ un = sessionStorage.getItem('film_unlocked') || ''; }catch(e){}
  if(un === '1') return;
  const ls = $('lockScreen'); if(ls) ls.classList.remove('hidden');
  lockInput = ''; renderLockDots();
  const lm = $('lockMsg'); if(lm) lm.textContent = '';
}
async function lockKey(k){
  if(k === 'del') lockInput = lockInput.slice(0, -1);
  else if(lockInput.length < 4) lockInput += k;
  renderLockDots();
  if(lockInput.length === 4){
    const entered = lockInput;
    const stored = getPinHash();
    const ok = await pinMatches(entered, stored);
    if(ok){
      try{ sessionStorage.setItem('film_unlocked', '1'); }catch(e){}
      if(stored && stored.indexOf('pbkdf2$') !== 0){ try{ await savePinHash(entered); }catch(e){} }
      const ls = $('lockScreen'); if(ls) ls.classList.add('hidden');
      lockInput = '';
    }else{
      const lm = $('lockMsg'); if(lm) lm.textContent = 'PINが違います';
      lockInput = ''; renderLockDots();
    }
  }
}
function renderPinSettings(){
  const on = !!getPinHash();
  const st = $('pinState'); if(st) st.textContent = on ? 'オン（起動時にPINが必要）' : 'オフ';
  const sb = $('pinSetBtn'); if(sb) sb.textContent = on ? 'PINを変更する' : 'PINを設定する';
  const ob = $('pinOffBtn'); if(ob) ob.classList.toggle('hidden', !on);
}
async function exportMonthPdf(){
  if(!lastSummary) return;
  const y = lastSummary.y, mo = lastSummary.mo;
  showToast('PDF用に準備中…');
  const prefix = y + '-' + pad2(mo + 1);
  const list = S.entries.filter(e => (e.date || '').startsWith(prefix)).slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  let html = '<h1>film ' + y + '年' + (mo + 1) + '月の日記</h1>';
  for(const e of list){
    html += '<div class="pr-entry"><h2>' + esc(dateLabel(e.date)) + (e.mood ? ' ' + esc(e.mood) : '') + '</h2>';
    if(e.title) html += '<h3>' + esc(e.title) + '</h3>';
    html += '<p class="pr-author">' + esc(e.authorName || '') + '</p>';
    if(e.body) html += '<p>' + esc(e.body).replace(/\n/g, '<br>') + '</p>';
    for(const pid of (e.photos || [])){
      const full = await getMediaFull(pid);
      if(full) html += '<img class="pr-photo" src="' + full + '">';
    }
    html += '</div>';
  }
  const pa = $('printArea'); if(!pa) return;
  pa.innerHTML = html;
  setTimeout(() => { try{ window.print(); }catch(e){} }, 400);
}

function openSummary(){
  if(!calCursor) calCursor = new Date();
  renderSummary(calCursor.getFullYear(), calCursor.getMonth());
  switchPage('summary');
}
let lastSummary = null;
function renderSummary(y, mo){
  lastSummary = {y, mo};
  const box = $('summaryBox'); if(!box) return;
  const prefix = y + '-' + pad2(mo + 1);
  const list = S.entries.filter(e => (e.date || '').startsWith(prefix));
  let photoCount = 0; list.forEach(e => { photoCount += (e.photos || []).length; });
  const days = new Set(list.map(e => e.date)).size;
  const moodCount = {}; list.forEach(e => { if(e.mood) moodCount[e.mood] = (moodCount[e.mood] || 0) + 1; });
  const moodHtml = Object.keys(moodCount).map(k => '<span class="sum-chip">' + esc(k) + ' × ' + moodCount[k] + '</span>').join(' ') || '<span class="muted">なし</span>';
  const authorCount = {}; list.forEach(e => { const nm = e.authorName || '不明'; authorCount[nm] = (authorCount[nm] || 0) + 1; });
  const authorHtml = Object.keys(authorCount).map(k => '<span class="sum-chip">' + esc(k) + '：' + authorCount[k] + '件</span>').join(' ') || '<span class="muted">なし</span>';
  const tagCount = {}; list.forEach(e => (e.tags || []).forEach(t => { tagCount[t] = (tagCount[t] || 0) + 1; }));
  const topTags = Object.keys(tagCount).sort((a, b) => tagCount[b] - tagCount[a]).slice(0, 5);
  const tagHtml = topTags.map(t => '<span class="sum-chip">#' + esc(t) + ' × ' + tagCount[t] + '</span>').join(' ') || '<span class="muted">なし</span>';
  let photosHtml = '';
  list.forEach(e => (e.photos || []).forEach(pid => { photosHtml += '<img class="sum-photo" data-sum-photo="' + esc(pid) + '" data-sum-entry="' + esc(e.id) + '" alt="">'; }));
  const entriesHtml = list.map(e => '<div class="sum-entry" data-sum-open="' + esc(e.id) + '"><span>' + esc(dateLabel(e.date)) + '</span>　' + esc(e.title || (e.body || '').slice(0, 30) || '（写真のみ）') + '</div>').join('');
  box.innerHTML = '<h2 class="sum-title">' + y + '年' + (mo + 1) + '月の' + weWord() + '</h2>' +
    '<div class="card"><p>📖 日記 <b>' + list.length + '</b> 件 ・ 📷 写真 <b>' + photoCount + '</b> 枚 ・ 🗓 書いた日 <b>' + days + '</b> 日</p>' +
    '<p class="sum-label">気分</p><p>' + moodHtml + '</p>' +
    '<p class="sum-label">書いた人</p><p>' + authorHtml + '</p>' +
    '<p class="sum-label">よく使ったタグ</p><p>' + tagHtml + '</p></div>' +
    (photosHtml ? '<div class="sum-photos">' + photosHtml + '</div>' : '') +
    (entriesHtml ? '<div class="card">' + entriesHtml + '</div>' : '<div class="card"><p class="muted">この月の日記はまだないよ</p></div>');
  box.querySelectorAll('[data-sum-photo]').forEach(img => { getMediaMeta(img.dataset.sumPhoto).then(m => { if(m && m.thumb) img.src = m.thumb; }).catch(() => {}); img.onclick = () => openEntry(img.dataset.sumEntry); });
  box.querySelectorAll('[data-sum-open]').forEach(d => d.onclick = () => openEntry(d.dataset.sumOpen));
  const pb = document.createElement('button');
  pb.className = 'secondary'; pb.style.cssText = 'width:100%;margin-top:12px';
  pb.textContent = '📄 この月をPDFで保存（印刷）';
  pb.onclick = exportMonthPdf;
  box.appendChild(pb);
}

let tlQuery = '', tlTag = '', tlFavOnly = false;
function renderTimeline(){
  renderMemory();
  try{ renderCalTimeline(); }catch(e){}
  const el = $('timeline'); if(!el) return;
  const sb = $('searchBar');
  if(sb) sb.classList.toggle('hidden', !(S.room && S.entries.length));
  const fT = $('filterTag'), fC = $('filterClear'), fF = $('filterFav'), fA = $('filterAll');
  if(fT){ fT.textContent = '#' + tlTag; fT.classList.toggle('hidden', !tlTag); fT.classList.toggle('sel', !!tlTag); }
  if(fC) fC.classList.toggle('hidden', !(tlQuery || tlTag || tlFavOnly));
  if(fF) fF.classList.toggle('sel', tlFavOnly);
  if(fA) fA.classList.toggle('sel', !(tlQuery || tlTag || tlFavOnly));
  if(!S.room){
    el.innerHTML = '<div class="card"><p class="muted">まだ部屋がありません。<br>設定の「🏠 部屋」から部屋を作るか、部屋コードで参加してね。</p></div>';
    return;
  }
  if(!S.entries.length){
    el.innerHTML = entriesLoaded
      ? '<div class="card"><p class="muted">まだ日記がないよ。<br>下の＋ボタンから、最初の日記を書いてね。</p></div>'
      : '<div class="card"><p class="muted">読み込み中…</p></div>';
    return;
  }
  let list = S.entries;
  if(tlFavOnly) list = list.filter(e => e.favBy && e.favBy[S.uid]);
  if(tlTag) list = list.filter(e => (e.tags || []).includes(tlTag));
  if(tlQuery){ const q = tlQuery.toLowerCase(); list = list.filter(e => (((e.title || '') + ' ' + (e.body || '') + ' ' + (e.authorName || '') + ' ' + (e.tags || []).join(' ')).toLowerCase().includes(q))); }
  if(!list.length){ el.innerHTML = '<div class="card"><p class="muted">条件に合う日記がなかったよ</p></div>'; return; }
  el.innerHTML = list.map(e => {
    const thumbs = (e.photos || []).slice(0, 4).map(pid => '<img class="tl-thumb" data-thumb="' + esc(pid) + '" alt="">').join('');
    const more = (e.photos || []).length > 4 ? '<span class="tl-more">+' + (e.photos.length - 4) + '</span>' : '';
    const excerpt = (e.body || '').length > 120 ? (e.body.slice(0, 120) + '…') : (e.body || '');
    return '<article class="entry-card" data-entry="' + esc(e.id) + '">' +
      '<div class="entry-date">' + esc(dateLabel(e.date)) + moodHtmlOf(e) + ((e.favBy && e.favBy[S.uid]) ? ' <span>⭐</span>' : '') + '<span class="entry-author">' + esc(e.authorName || '') + '</span></div>' +
      (e.title ? '<h3 class="entry-title">' + esc(e.title) + '</h3>' : '') +
      (excerpt ? '<p class="entry-body">' + esc(excerpt) + '</p>' : '') +
      (thumbs ? '<div class="tl-photos">' + thumbs + more + '</div>' : '') +
      '</article>';
  }).join('');
  el.querySelectorAll('[data-entry]').forEach(c => c.onclick = () => openEntry(c.dataset.entry));
  el.querySelectorAll('[data-thumb]').forEach(img => {
    getMediaMeta(img.dataset.thumb).then(m => { if(m && m.thumb) img.src = m.thumb; }).catch(() => {});
  });
}

function openEntry(id){
  currentEntryId = id;
  renderEntryDetail();
  switchPage('entry');
}
function renderEntryDetail(){
  const e = entryById(currentEntryId);
  const box = $('entryDetail'); if(!box) return;
  const prevCmt = $('cmtInput');
  const prevCmtVal = prevCmt ? prevCmt.value : '';
  const prevCmtFocus = !!prevCmt && document.activeElement === prevCmt;
  const mineEntry = !!e && e.by === S.uid;
  const mb = $('entryMenuBtn'); if(mb) mb.classList.toggle('hidden', !mineEntry);
  if(!e){ box.innerHTML = '<p class="muted">この日記は見つかりませんでした</p>'; return; }
  const photos = (e.photos || []).map((pid, i) => '<img class="dt-photo" data-photo="' + i + '" data-thumb="' + esc(pid) + '" alt="">').join('');
  box.innerHTML =
    '<div class="entry-date big">' + esc(dateLabel(e.date)) + moodHtmlOf(e) + '</div>' +
    (e.title ? '<h2 class="dt-title">' + esc(e.title) + '</h2>' : '') +
    '<p class="muted">' + esc(e.authorName || '') + ' ・ ' + esc(fmtTime(e.updatedAt || e.createdAt)) + ' 更新</p>' +
    (e.body ? '<p class="dt-body">' + esc(e.body).replace(/\n/g, '<br>') + '</p>' : '') +
    (photos ? '<div class="dt-photos">' + photos + '</div>' : '') +
    ((e.tags && e.tags.length) ? '<p class="dt-tags">' + e.tags.map(t => '<span class="tag-chip">#' + esc(t) + '</span>').join(' ') + '</p>' : '') +
    '<div class="dt-actions"><button id="favBtn" class="secondary small">' + ((e.favBy && e.favBy[S.uid]) ? '⭐ お気に入り済み' : '☆ お気に入りにする') + '</button></div>' + reactCommentHtml(e);
  box.querySelectorAll('[data-thumb]').forEach(img => {
    getMediaMeta(img.dataset.thumb).then(m => { if(m && m.thumb) img.src = m.thumb; }).catch(() => {});
  });
  box.querySelectorAll('[data-photo]').forEach(img => {
    img.onclick = () => openViewer(e.photos || [], +img.dataset.photo);
  });
  const fb = box.querySelector('#favBtn'); if(fb) fb.onclick = toggleFav;
  box.querySelectorAll('.tag-chip').forEach((ch, i) => ch.onclick = () => { tlTag = (e.tags || [])[i]; tlFavOnly = false; switchPage('home'); renderTimeline(); window.scrollTo(0, 0); });
  box.querySelectorAll('[data-react]').forEach(b => b.onclick = () => toggleEntryReaction(b.dataset.react));
  const csb = box.querySelector('#cmtSend'); if(csb) csb.onclick = postComment;
  const cin = box.querySelector('#cmtInput'); if(cin) cin.addEventListener('keydown', ev => { if(ev.key === 'Enter'){ ev.preventDefault(); postComment(); } });
  box.querySelectorAll('[data-cmt-del]').forEach(b => b.onclick = () => deleteComment(+b.dataset.cmtDel));
  if(prevCmtVal){ const nci = $('cmtInput'); if(nci){ nci.value = prevCmtVal; if(prevCmtFocus) nci.focus(); } }
}

const REACT_EMOJIS = ['❤️', '😂', '😮', '😢', '😡', '👍'];
function reactCommentHtml(e){
  const reacts = e.reactions || {};
  const mine = reacts[S.uid] || '';
  const counts = {};
  Object.values(reacts).forEach(em => { counts[em] = (counts[em] || 0) + 1; });
  const btns = REACT_EMOJIS.map(em => '<button class="react-btn' + (mine === em ? ' sel' : '') + '" data-react="' + em + '">' + em + (counts[em] ? ' <span>' + counts[em] + '</span>' : '') + '</button>').join('');
  const who = Object.keys(reacts).map(uid => { const nm = uid === S.uid ? myName() : ((S.members[uid] || {}).name || '相手'); return '<span>' + esc(reacts[uid]) + ' ' + esc(nm) + '</span>'; }).join('　');
  const cmts = (e.comments || []).map((cm, i) => '<div class="cmt-item"><span class="cmt-name">' + esc(cm.name || '') + '</span> <span class="cmt-time">' + esc(fmtTime(cm.ts)) + '</span>' + (cm.by === S.uid ? '<button class="cmt-del" data-cmt-del="' + i + '">✕</button>' : '') + '<p class="cmt-text">' + esc(cm.text || '').replace(/\n/g, '<br>') + '</p></div>').join('');
  return '<div class="dt-react-row">' + btns + '</div>' +
    (who ? '<p class="react-whos">' + who + '</p>' : '') +
    '<div class="dt-comments"><h4 class="cmt-head">コメント</h4>' + (cmts || '<p class="muted">まだコメントはないよ</p>') +
    '<div class="cmt-form"><input id="cmtInput" type="text" placeholder="コメントを書く" maxlength="300"><button id="cmtSend" class="primary small">送る</button></div></div>';
}
async function toggleEntryReaction(em){
  const e = entryById(currentEntryId); if(!e) return;
  const cur = e.reactions && e.reactions[S.uid];
  try{
    const upd = {};
    if(cur === em) upd['reactions.' + S.uid] = firebase.firestore.FieldValue.delete();
    else upd['reactions.' + S.uid] = em;
    await entriesRef().doc(e.id).update(upd);
    if(!e.reactions) e.reactions = {};
    if(cur === em) delete e.reactions[S.uid]; else e.reactions[S.uid] = em;
    renderEntryDetail();
  }catch(err){ showToast('できませんでした'); }
}
async function postComment(){
  const inp = $('cmtInput'); const text = inp ? (inp.value || '').trim() : '';
  if(!text) return;
  const e = entryById(currentEntryId); if(!e) return;
  const cm = {by: S.uid, name: myName(), text, ts: Date.now()};
  try{
    await entriesRef().doc(e.id).update({comments: firebase.firestore.FieldValue.arrayUnion(cm)});
    if(!e.comments) e.comments = [];
    e.comments.push(cm);
    if(inp) inp.value = '';
    renderEntryDetail();
    const ni = $('cmtInput'); if(ni) ni.value = '';
    if(e.by !== S.uid){ try{ sendPushToUser(e.by, myName(), '💬 日記にコメント：' + text); }catch(err){} }
    try{ addCoins(coinSettings.comment, 'コメントした', false); }catch(err){}
  }catch(err){ showToast('送れませんでした'); }
}
async function deleteComment(idx){
  const e = entryById(currentEntryId); if(!e || !e.comments) return;
  const cm = e.comments[idx]; if(!cm || cm.by !== S.uid) return;
  if(!confirm('このコメントを削除する？')) return;
  try{
    await entriesRef().doc(e.id).update({comments: firebase.firestore.FieldValue.arrayRemove(cm)});
    e.comments.splice(idx, 1);
    renderEntryDetail();
  }catch(err){ showToast('削除できませんでした'); }
}

async function toggleFav(){
  const e = entryById(currentEntryId); if(!e) return;
  const on = !(e.favBy && e.favBy[S.uid]);
  try{
    const upd = {};
    upd['favBy.' + S.uid] = on ? true : firebase.firestore.FieldValue.delete();
    await entriesRef().doc(e.id).update(upd);
    if(!e.favBy) e.favBy = {};
    if(on) e.favBy[S.uid] = true; else delete e.favBy[S.uid];
    renderEntryDetail(); renderTimeline();
  }catch(err){ showToast('できませんでした'); }
}

async function deleteCurrentEntry(){
  const e = entryById(currentEntryId); if(!e) return;
  if(e.by !== S.uid){ showToast('相手の日記は消せないよ'); return; }
  if(!confirm('この日記を削除しますか？\n写真も一緒に消えます。元に戻せません。')) return;
  const photoIds = (e.photos || []).slice();
  try{ await entriesRef().doc(e.id).delete(); }catch(err){ showToast('削除できませんでした'); return; }
  currentEntryId = null;
  switchPage('home');
  const usedElsewhere = new Set();
  S.entries.forEach(x => { if(x.id !== e.id) (x.photos || []).forEach(p => usedElsewhere.add(p)); });
  for(const pid of photoIds){ if(!usedElsewhere.has(pid)) deleteMediaCompletely(pid); }
  showToast('削除したよ');
}

/* ---------- 投稿・編集 ---------- */
const DRAFT_KEY = 'film_draft_v1';
function saveDraft(){
  if(editorState.id) return;
  try{
    const d = {date: $('edDate').value, title: $('edTitle').value, body: $('edBody').value, tags: $('edTags').value, mood: getMood(), photos: editorState.photos.slice(), stamp: !!($('edStamp') && $('edStamp').checked), ts: Date.now()};
    if(!d.title && !d.body && !d.photos.length){ localStorage.removeItem(DRAFT_KEY); return; }
    localStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  }catch(e){}
}
function loadDraft(){
  try{ const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null'); return (d && (d.title || d.body || (d.photos || []).length)) ? d : null; }catch(e){ return null; }
}
function clearDraft(){ try{ localStorage.removeItem(DRAFT_KEY); }catch(e){} }
function setMood(m){
  document.querySelectorAll('#moodRow .mood').forEach(b => b.classList.toggle('sel', (b.dataset.mood || '') === (m || '')));
}
function getMood(){
  const sel = document.querySelector('#moodRow .mood.sel');
  return sel ? (sel.dataset.mood || '') : '';
}
function openEditor(entry){
  if(!S.room){ showToast('まず設定から部屋を作ってね'); return; }
  editorState = entry ? {id: entry.id, photos: (entry.photos || []).slice()} : {id: null, photos: []};
  $('editorTitle').textContent = entry ? '日記を編集' : '日記を書く';
  const erl = $('edRoomLabel');
  if(erl){ const cr = myRooms.find(r => r.code === S.room); erl.textContent = '投稿先：' + (cr ? talkRoomTitle(cr) : othersLabel()); }
  $('edDate').value = entry ? entry.date : todayStr();
  $('edTitle').value = entry ? (entry.title || '') : '';
  $('edBody').value = entry ? (entry.body || '') : '';
  $('edTags').value = entry ? (entry.tags || []).join(',') : '';
  setMood(entry ? (entry.mood || '') : '');
  editorState.moodFace = entry ? (entry.moodFace || '') : '';
  renderMoodFaceBtn();
  $('edMsg').textContent = '';
  const dc0 = $('edDraftClear'); if(dc0) dc0.classList.add('hidden');
  if(!entry){
    const d = loadDraft();
    if(d){
      editorState.photos = (d.photos || []).slice();
      if(d.date) $('edDate').value = d.date;
      $('edTitle').value = d.title || '';
      $('edBody').value = d.body || '';
      $('edTags').value = d.tags || '';
      setMood(d.mood || '');
      const stc = $('edStamp'); if(stc) stc.checked = !!d.stamp;
      $('edMsg').textContent = '下書きを復元したよ';
      if(dc0) dc0.classList.remove('hidden');
    }
  }
  renderEdPhotos();
  switchPage('editor');
}
function renderEdPhotos(){
  const box = $('edPhotos');
  box.innerHTML = editorState.photos.map((pid, i) => '<span class="ed-photo"><img data-thumb="' + esc(pid) + '" alt=""><button type="button" class="ed-photo-del" data-del-photo="' + i + '" aria-label="写真を外す">×</button></span>').join('');
  box.querySelectorAll('[data-thumb]').forEach(img => {
    getMediaMeta(img.dataset.thumb).then(m => { if(m && m.thumb) img.src = m.thumb; }).catch(() => {});
  });
  box.querySelectorAll('[data-del-photo]').forEach(b => b.onclick = () => { editorState.photos.splice(+b.dataset.delPhoto, 1); renderEdPhotos(); saveDraft(); });
}
async function onEdPhotoFiles(files){
  const list = [...(files || [])];
  for(const f of list){
    if(editorState.photos.length >= CONFIG.maxPhotos){ $('edMsg').textContent = '写真は1つの日記に' + CONFIG.maxPhotos + '枚までだよ'; break; }
    $('edMsg').textContent = '写真を入れている…';
    try{
      const stampOn = $('edStamp') && $('edStamp').checked;
      const mediaId = await uploadPhoto(f, stampOn ? ($('edDate').value || todayStr()) : null);
      editorState.photos.push(mediaId);
      renderEdPhotos();
      saveDraft();
      $('edMsg').textContent = '';
    }catch(e){ console.warn('photo add failed', e); $('edMsg').textContent = (e && e.message === 'photo-too-large') ? '写真が大きすぎるよ。別の写真を選んでね' : '写真を入れられなかった。もう一度試してね'; }
  }
  $('edPhotoInput').value = '';
}
async function saveEntry(){
  const date = $('edDate').value || todayStr();
  const title = $('edTitle').value.trim();
  const body = $('edBody').value.trim();
  const tags = [...new Set($('edTags').value.split(/[,、]/).map(t => t.trim()).filter(Boolean))];
  if(!body && !title && !editorState.photos.length){ $('edMsg').textContent = '本文か写真を入れてね'; return; }
  const data = {date, title, body, mood: getMood(), moodFace: editorState.moodFace || '', tags, photos: editorState.photos.slice(), updatedAt: Date.now(), hidden: false};
  const saveBtn = $('edSave');
  saveBtn.disabled = true;
  const saveBtnLabel = saveBtn.textContent;
  saveBtn.textContent = '保存中…';
  let savedId = null;
  try{
    // 部屋ドキュメントが無い状態だと保存に失敗することがあるので、先に確保する
    await roomRef().set({updatedAt: Date.now()}, {merge: true});
    if(editorState.id){
      await entriesRef().doc(editorState.id).set(data, {merge: true});
      savedId = editorState.id;
    }else{
      data.by = S.uid; data.authorName = myName(); data.createdAt = Date.now();
      const ref = await entriesRef().add(data);
      savedId = ref.id;
    }
  }catch(e){ console.warn('save failed', e); $('edMsg').textContent = '保存できませんでした（' + ((e && e.code) || 'error') + '）'; $('edSave').disabled = false; return; }
  // 同期が届く前に詳細を開いても表示できるよう、先に手元のリストへ反映する
  const localEntry = Object.assign({}, data, {id: savedId});
  const li = S.entries.findIndex(x => x.id === savedId);
  if(li >= 0) S.entries[li] = Object.assign({}, S.entries[li], localEntry);
  else S.entries.unshift(localEntry);
  S.entries.sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.createdAt || 0) - (a.createdAt || 0));
  currentEntryId = savedId;
  if(!editorState.id) clearDraft();
  showToast('保存したよ');
  if(!editorState.id){ try{ sendPushToOthers(myName(), '📖 日記を書いたよ（' + dateLabel(date) + '）'); }catch(e){} }
  if(!editorState.id){ try{ addCoins(coinSettings.diary, '日記を書いた', true); }catch(e){} }
  try{ renderEntryDetail(); }catch(e){}
  switchPage('entry');
  $('edSave').disabled = false;  saveBtn.textContent = saveBtnLabel;
  saveBtn.disabled = false;
}

let eventConfig = {events: [], hidden: []};
let calEventsCache = {year: 0, map: null};
function calendarEvents(y){
  if(calEventsCache.year === y && calEventsCache.map) return calEventsCache.map;
  const map = new Map();
  const add = (md, icon, label) => { const ds = y + '-' + md; if(!map.has(ds)) map.set(ds, []); map.get(ds).push({icon: icon, label: label}); };
  add('01-01', '🎍', '元旦');
  add('02-03', '👹', '節分');
  add('02-11', '🇯🇵', '建国記念の日');
  add('02-14', '🍫', 'バレンタインデー');
  add('02-23', '🇯🇵', '天皇誕生日');
  add('03-03', '🎎', 'ひなまつり');
  add('03-14', '🤍', 'ホワイトデー');
  add('04-29', '🇯🇵', '昭和の日');
  add('05-03', '🇯🇵', '憲法記念日');
  add('05-04', '🌿', 'みどりの日');
  add('05-05', '🎏', 'こどもの日');
  add('07-07', '🎋', '七夕');
  add('08-11', '⛰', '山の日');
  add('10-31', '🎃', 'ハロウィン');
  add('11-03', '🇯🇵', '文化の日');
  add('11-15', '👘', '七五三');
  add('11-23', '🇯🇵', '勤労感謝の日');
  add('12-24', '🎄', 'クリスマスイブ');
  add('12-25', '🎅', 'クリスマス');
  add('12-31', '🔔', '大晦日');
  const nthMon = (mo, n) => { const d = new Date(y, mo, 1); const off = (8 - d.getDay()) % 7; return 1 + off + (n - 1) * 7; };
  add('01-' + pad2(nthMon(0, 2)), '🇯🇵', '成人の日');
  add('07-' + pad2(nthMon(6, 3)), '🇯🇵', '海の日');
  add('09-' + pad2(nthMon(8, 3)), '🇯🇵', '敬老の日');
  add('10-' + pad2(nthMon(9, 2)), '🇯🇵', 'スポーツの日');
  const sf = Math.floor(20.8431 + 0.242194 * (y - 1980)) - Math.floor((y - 1980) / 4);
  add('03-' + pad2(sf), '🌸', '春分の日');
  const af = Math.floor(23.2488 + 0.242194 * (y - 1980)) - Math.floor((y - 1980) / 4);
  add('09-' + pad2(af), '🍂', '秋分の日');
  if(eventConfig.hidden && eventConfig.hidden.length){
    map.forEach((arr, ds) => {
      const f = arr.filter(ev => eventConfig.hidden.indexOf(ev.label) < 0);
      if(f.length) map.set(ds, f); else map.delete(ds);
    });
  }
  (eventConfig.events || []).forEach(ev => {
    if(ev && /^\d{2}-\d{2}$/.test(ev.date || '') && ev.label){
      const ds = y + '-' + ev.date;
      if(!map.has(ds)) map.set(ds, []);
      map.get(ds).push({icon: ev.icon || '📌', label: ev.label});
    }
  });
  calEventsCache = {year: y, map: map};
  return map;
}
function eventsOn(ds){
  const y = parseInt((ds || '').slice(0, 4), 10);
  if(!y) return [];
  return calendarEvents(y).get(ds) || [];
}
function birthdaysOn(ds){
  const md = (ds || '').slice(5);
  if(!md) return [];
  const out = [];
  if(S.birth && S.birth.slice(5) === md) out.push({name: myName()});
  otherUids().forEach(uid => { const m = S.members[uid]; if(m && m.birth && m.birth.slice(5) === md) out.push({name: m.name || 'メンバー'}); });
  return out;
}

/* ---------- カレンダー ---------- */
let calCursor = null, calSelected = '';
function renderCalendar(){
  const grid = $('calGrid'); if(!grid) return;
  const anim = calAnimPending; calAnimPending = false;
  if(!calCursor) calCursor = new Date(); calCursor.setDate(1);
  const y = calCursor.getFullYear(), mo = calCursor.getMonth();
  const calYear = $('calYear'); if(calYear) calYear.textContent = String(y);
  $('calTitle').textContent = (mo + 1) + '月';
  const byDate = new Map();
  S.entries.forEach(e => { if(!byDate.has(e.date)) byDate.set(e.date, []); byDate.get(e.date).push(e); });
  const firstDow = new Date(y, mo, 1).getDay();
  const lastDay = new Date(y, mo + 1, 0).getDate();
  let html = '';
  for(let i = 0; i < firstDow; i++) html += '<span class="cal-cell empty"></span>';
  for(let d = 1; d <= lastDay; d++){
    const ds = y + '-' + pad2(mo + 1) + '-' + pad2(d);
    const has = byDate.has(ds);
    const bd = birthdaysOn(ds);
    const evs = eventsOn(ds);
    const anni = !!(roomHasAnniversary() && S.anniversary && S.anniversary.slice(5) === ds.slice(5));
    const hasMemo = memosOn(ds).length > 0;
    const dayEntries = byDate.get(ds) || [];
    const photoEntry = dayEntries.find(e => (e.photos || []).length || e.previewThumb);
    const moodEntry = dayEntries.find(e => e.mood);
    const sticker = moodEntry ? moodEntry.mood : (has ? '📝' : '');
    const marks = (has || bd.length || evs.length || anni || hasMemo) ? '<span class="cal-marks">' + (hasMemo ? '<span class="cal-bday">📌</span>' : '') + (has && !photoEntry ? '<span class="cal-dot"></span>' : '') + (bd.length ? '<span class="cal-bday">🎂</span>' : '') + (anni ? '<span class="cal-bday">' + (isLoverRoom() && !roomUsesGroupWording() ? '💞' : '📅') + '</span>' : '') + (evs.length ? '<span class="cal-bday">' + evs[0].icon + '</span>' : '') + '</span>' : '';
    const thumb = photoEntry ? '<img class="cal-thumb" alt=""' + (photoEntry.previewThumb ? ' src="' + esc(photoEntry.previewThumb) + '"' : ' data-cal-thumb="' + esc((photoEntry.photos || [])[0] || '') + '"') + '>' : '';
    html += '<button class="cal-cell' + (anim ? ' card-in' : '') + (has ? ' has' : '') + (photoEntry ? ' has-thumb' : '') + (bd.length ? ' bday' : '') + (ds === todayStr() ? ' today' : '') + (ds === calSelected ? ' sel' : '') + '" data-cal-day="' + ds + '">' + thumb + '<span class="cal-num">' + d + '</span>' + (sticker ? '<span class="cal-sticker">' + esc(sticker) + '</span>' : '') + marks + '</button>';
  }
  grid.innerHTML = html;
  grid.querySelectorAll('[data-cal-day]').forEach(b => b.onclick = () => { calSelected = b.dataset.calDay; renderCalendar(); renderCalDayList(); });
  grid.querySelectorAll('[data-cal-thumb]').forEach(img => {
    const pid = img.dataset.calThumb; if(!pid) return;
    getMediaMeta(pid).then(m => { if(m && m.thumb) img.src = m.thumb; }).catch(() => {});
  });
  renderCalDayList();
}
function memosOn(ds){
  const list = (S.memos && Array.isArray(S.memos[ds])) ? S.memos[ds] : [];
  return list.filter(m => m && typeof m === 'object').slice().sort((a, b) => (a.ts || 0) - (b.ts || 0));
}
let memoEditing = null; // {date, id} id='' は新規
function memoSectionHtml(ds){
  const list = memosOn(ds);
  let html = '<div class="memo-sec"><div class="memo-head"><h3>📝 ' + esc(dateLabel(ds)) + ' のメモ</h3>' +
    (memoEditing && memoEditing.date === ds ? '' : '<button type="button" class="secondary small memo-add" id="memoAddBtn">＋ メモを追加</button>') + '</div>';
  if(memoEditing && memoEditing.date === ds){
    const cur = memoEditing.id ? (list.find(m => m.id === memoEditing.id) || {}) : {};
    html += '<div class="memo-form">' +
      '<input id="memoTitle" maxlength="60" placeholder="タイトル（例：イルミネーション）" value="' + esc(cur.title || '') + '">' +
      '<textarea id="memoBody" rows="5" maxlength="2000" placeholder="予定のメモを書いてね（時刻・持ち物など）">' + esc(cur.body || '') + '</textarea>' +
      '<div class="memo-form-btns"><button type="button" class="primary small" id="memoSaveBtn">保存する</button>' +
      '<button type="button" class="secondary small" id="memoCancelBtn">やめる</button></div></div>';
  }
  if(!list.length && !(memoEditing && memoEditing.date === ds)){
    html += '<p class="muted">この日のメモはまだないよ</p>';
  }
  html += list.map(m =>
    '<article class="memo-card">' +
    (m.title ? '<h4 class="memo-title">📌 ' + esc(m.title) + '</h4>' : '') +
    (m.body ? '<p class="memo-body">' + esc(m.body) + '</p>' : '') +
    '<div class="memo-meta"><span class="muted">' + esc(m.authorName || '') + '</span>' +
    '<span class="memo-actions"><button type="button" class="memo-act" data-memo-edit="' + esc(m.id) + '">編集</button>' +
    '<button type="button" class="memo-act memo-del" data-memo-del="' + esc(m.id) + '">削除</button></span></div></article>'
  ).join('');
  return html + '</div>';
}
function bindMemoSection(ds){
  const add = $('memoAddBtn');
  if(add) add.onclick = () => { memoEditing = {date: ds, id: ''}; renderCalDayList(); const t = $('memoTitle'); if(t) t.focus(); };
  const cancel = $('memoCancelBtn');
  if(cancel) cancel.onclick = () => { memoEditing = null; renderCalDayList(); };
  const save = $('memoSaveBtn');
  if(save) save.onclick = () => saveMemo(ds);
  document.querySelectorAll('[data-memo-edit]').forEach(b => b.onclick = () => { memoEditing = {date: ds, id: b.dataset.memoEdit}; renderCalDayList(); const t = $('memoTitle'); if(t) t.focus(); });
  document.querySelectorAll('[data-memo-del]').forEach(b => b.onclick = () => deleteMemo(ds, b.dataset.memoDel));
}
async function writeMemos(ds, mutate){
  if(!firebaseReady || !S.room){ showToast('部屋に入ってから書いてね'); return false; }
  try{
    await db.runTransaction(async tx => {
      const snap = await tx.get(roomRef());
      const d = snap.exists ? (snap.data() || {}) : {};
      const memos = (d.memos && typeof d.memos === 'object' && !Array.isArray(d.memos)) ? Object.assign({}, d.memos) : {};
      const list = Array.isArray(memos[ds]) ? memos[ds].slice() : [];
      const next = mutate(list);
      if(next && next.length) memos[ds] = next; else delete memos[ds];
      tx.set(roomRef(), {memos: memos, updatedAt: Date.now()}, {merge: true});
      S.memos = memos;
    });
    return true;
  }catch(e){
    console.warn('memo save failed', e);
    showToast('メモを保存できなかったよ。通信を確認してね');
    return false;
  }
}
async function saveMemo(ds){
  const titleEl = $('memoTitle'), bodyEl = $('memoBody');
  const title = titleEl ? titleEl.value.trim() : '';
  const body = bodyEl ? bodyEl.value.trim() : '';
  if(!title && !body){ showToast('タイトルか本文を書いてね'); return; }
  const id = (memoEditing && memoEditing.id) || uid2();
  const now = Date.now();
  const ok = await writeMemos(ds, list => {
    const i = list.findIndex(m => m && m.id === id);
    const rec = {id: id, title: title, body: body, author: S.uid, authorName: myName(), ts: i >= 0 ? (list[i].ts || now) : now, updatedAt: now};
    if(i >= 0) list[i] = rec; else list.push(rec);
    return list;
  });
  if(ok){ memoEditing = null; showToast('メモを保存したよ'); renderCalendar(); renderHomeNextMemo(); }
}
async function deleteMemo(ds, id){
  if(!confirm('このメモを削除する？')) return;
  const ok = await writeMemos(ds, list => list.filter(m => m && m.id !== id));
  if(ok){ if(memoEditing && memoEditing.id === id) memoEditing = null; showToast('メモを削除したよ'); renderCalendar(); renderHomeNextMemo(); }
}
function renderHomeNextMemo(){
  const box = $('homeNextMemo'); if(!box) return;
  if(!S.room){ box.innerHTML = ''; return; }
  const today = todayStr();
  const dates = Object.keys(S.memos || {}).filter(ds => ds >= today && memosOn(ds).length).sort();
  if(!dates.length){ box.innerHTML = ''; return; }
  const ds = dates[0];
  const m = memosOn(ds)[0];
  const label = m.title || (m.body || '').split('\n')[0] || 'メモ';
  box.innerHTML = '<button type="button" class="next-memo-card" id="homeNextMemoBtn"><span class="next-memo-kicker">📌 次の予定メモ</span>' +
    '<span class="next-memo-main">' + esc(dateLabel(ds)) + '　' + esc(label) + '</span></button>';
  const b = $('homeNextMemoBtn');
  if(b) b.onclick = () => {
    const p = ds.split('-');
    calCursor = new Date(+p[0], +p[1] - 1, 1);
    calSelected = ds;
    switchPage('cal');
  };
}
function renderCalDayList(){
  const box = $('calDayList'); if(!box) return;
  if(memoEditing && $('memoTitle')) return; // 入力中は同期で描き直さない
  if(!calSelected){ box.innerHTML = '<p class="muted center">日付をタップすると、その日の日記とメモが出るよ</p>'; return; }
  const list = S.entries.filter(e => e.date === calSelected);
  const bdHtml = birthdaysOn(calSelected).map(b => '<div class="card bday-card">🎂 ' + esc(b.name) + ' の誕生日</div>').join('') +
    ((roomHasAnniversary() && S.anniversary && calSelected && S.anniversary.slice(5) === calSelected.slice(5)) ? '<div class="card bday-card">' + anniversaryCopy().calLabel + '</div>' : '') +
    eventsOn(calSelected).map(ev => '<div class="card bday-card">' + ev.icon + ' ' + esc(ev.label) + '</div>').join('');
  const memoHtml = memoSectionHtml(calSelected);
  if(!list.length){
    box.innerHTML = bdHtml + memoHtml + '<p class="muted center">' + esc(dateLabel(calSelected)) + ' の日記はないよ</p>';
    bindMemoSection(calSelected);
    return;
  }
  box.innerHTML = bdHtml + memoHtml + '<h3 class="cal-day-title">' + esc(dateLabel(calSelected)) + ' の日記</h3>' + list.map(e =>
    '<article class="entry-card" data-entry="' + esc(e.id) + '">' +
    (e.title ? '<h3 class="entry-title">' + esc(e.title) + '</h3>' : '') +
    (e.body ? '<p class="entry-body">' + esc(e.body.length > 80 ? e.body.slice(0, 80) + '…' : e.body) + '</p>' : '') +
    '<p class="muted">' + esc(e.authorName || '') + ((e.photos || []).length ? ' ・ 📷 ' + e.photos.length + '枚' : '') + '</p></article>'
  ).join('');
  bindMemoSection(calSelected);
  box.querySelectorAll('[data-entry]').forEach(c => c.onclick = () => openEntry(c.dataset.entry));
}
/* ---------- 記念日 ---------- */
function parseDateOnly(ds){
  const p = String(ds || '').split('-');
  if(p.length !== 3) return null;
  const y = +p[0], m = +p[1], d = +p[2];
  if(!y || !m || !d) return null;
  const dt = new Date(y, m - 1, d);
  if(dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return null;
  return dt;
}
function dayDiff(from, to){
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate()).getTime();
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate()).getTime();
  return Math.round((b - a) / 86400000);
}
function anniversaryOnYear(anniv, year){
  const src = parseDateOnly(anniv); if(!src) return null;
  const m = src.getMonth(), d = src.getDate();
  const dt = new Date(year, m, d);
  if(dt.getMonth() !== m) return new Date(year, m + 1, 0);
  return dt;
}
function anniversarySummary(anniv, today){
  const start = parseDateOnly(anniv); if(!start) return null;
  const now = today || new Date();
  const today0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if(start > today0){
    return {future: true, daysUntilStart: dayDiff(today0, start), daysTogether: 0, daysUntilNext: dayDiff(today0, start), nextLabel: dateLabel(anniv)};
  }
  const daysTogether = dayDiff(start, today0) + 1;
  let next = anniversaryOnYear(anniv, today0.getFullYear());
  if(next < today0) next = anniversaryOnYear(anniv, today0.getFullYear() + 1);
  const daysUntilNext = dayDiff(today0, next);
  return {future: false, daysTogether: daysTogether, daysUntilNext: daysUntilNext, nextLabel: dateLabel(dateStrOf(next)), isToday: daysUntilNext === 0};
}
function renderHomeAnniversary(){
  const box = $('homeAnniversary'); if(!box) return;
  if(!S.room || !roomHasAnniversary()){ box.innerHTML = ''; return; }
  const info = anniversarySummary(S.anniversary);
  const copy = anniversaryCopy();
  const daysText = copy.daysPrefix + (info && info.daysTogether) + ' 日目';
  if(!info){
    box.innerHTML = '<button type="button" class="anni-card" id="homeAnniBtn"><div class="anni-kicker">記念日</div><div class="anni-days">記念日を決めよう</div><div class="anni-sub">' + copy.emptySub + '</div></button>';
  }else if(info.future){
    box.innerHTML = '<button type="button" class="anni-card" id="homeAnniBtn"><div class="anni-kicker">記念日</div><div class="anni-days">あと ' + info.daysUntilStart + ' 日</div><div class="anni-sub">' + esc(dateLabel(S.anniversary)) + ' から数え始めるよ</div></button>';
  }else if(info.isToday){
    box.innerHTML = '<button type="button" class="anni-card" id="homeAnniBtn"><div class="anni-kicker">記念日</div><div class="anni-days">今日は記念日</div><div class="anni-sub">' + daysText + '</div></button>';
  }else{
    box.innerHTML = '<button type="button" class="anni-card" id="homeAnniBtn"><div class="anni-kicker">記念日</div><div class="anni-days">' + daysText + '</div><div class="anni-sub">次の記念日（' + esc(info.nextLabel) + '）まであと ' + info.daysUntilNext + ' 日</div></button>';
  }
  const b = $('homeAnniBtn'); if(b) b.onclick = () => switchPage('more');
}
async function saveAnniversary(){
  const input = $('anniversaryInput');
  const msg = $('anniversaryMsg');
  if(!input || !S.room){ if(msg) msg.textContent = '部屋に入ってから保存してね'; return; }
  const value = (input.value || '').trim();
  if(value && !parseDateOnly(value)){ if(msg) msg.textContent = '日付を正しく入れてね'; return; }
  S.anniversary = value;
  saveLocal();
  renderHomeAnniversary();
  if(localPreview){
    if(msg) msg.textContent = value ? '記念日を保存したよ' : '記念日を消したよ';
    showToast(value ? '記念日を保存したよ' : '記念日を消したよ');
    return;
  }
  try{
    await roomRef().set({anniversary: value, updatedAt: Date.now()}, {merge: true});
    if(msg) msg.textContent = value ? '記念日を保存したよ' : '記念日を消したよ';
    showToast(value ? '記念日を保存したよ' : '記念日を消したよ');
  }catch(e){
    if(msg) msg.textContent = '保存できませんでした（' + ((e && e.code) || 'error') + '）';
  }
}

/* ---------- アルバム ---------- */
function albumPhotoItems(){
  const items = [];
  S.entries.forEach(e => {
    (e.photos || []).forEach((pid, idx) => items.push({pid: pid, entryId: e.id, date: e.date || '', idx: idx}));
  });
  items.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return items;
}
function monthLabel(ym){
  const p = String(ym || '').split('-');
  if(p.length < 2) return ym || '';
  return (+p[0]) + '年' + (+p[1]) + '月';
}
function renderHomeAlbum(){
  const box = $('homeAlbum'); if(!box) return;
  if(!S.room){ box.innerHTML = ''; return; }
  const n = albumPhotoItems().length;
  box.innerHTML = '<button type="button" class="home-pet-card" id="homeAlbumBtn"><span class="home-daily-ic">🖼</span><span class="home-pet-main"><b>アルバム</b><br><span class="muted">' + (n ? ('写真 ' + n + '枚') : 'まだ写真はないよ') + '</span></span><span class="muted">›</span></button>';
  const b = $('homeAlbumBtn'); if(b) b.onclick = () => switchPage('album');
}
function renderAlbum(){
  const box = $('albumBody'); if(!box) return;
  if(!S.room){ box.innerHTML = '<p class="muted">部屋に入るとアルバムが見られるよ</p>'; return; }
  const items = albumPhotoItems();
  if(!items.length){ box.innerHTML = '<div class="card"><p class="muted">まだ写真がないよ。日記に写真を付けると、ここに並ぶよ。</p></div>'; return; }
  const groups = [];
  const byMonth = new Map();
  items.forEach(it => {
    const ym = (it.date || '').slice(0, 7) || '日付なし';
    if(!byMonth.has(ym)){ byMonth.set(ym, []); groups.push(ym); }
    byMonth.get(ym).push(it);
  });
  box.innerHTML = groups.map(ym => {
    const list = byMonth.get(ym);
    return '<h3 class="album-month">' + esc(monthLabel(ym)) + '（' + list.length + '枚）</h3><div class="album-grid">' +
      list.map((it, i) => '<img data-album-month="' + esc(ym) + '" data-album-idx="' + i + '" data-thumb="' + esc(it.pid) + '" alt="写真">').join('') +
      '</div>';
  }).join('');
  box.querySelectorAll('[data-thumb]').forEach(img => {
    getMediaMeta(img.dataset.thumb).then(m => { if(m && m.thumb) img.src = m.thumb; }).catch(() => {});
  });
  box.querySelectorAll('[data-album-month]').forEach(img => {
    img.onclick = () => {
      const list = byMonth.get(img.dataset.albumMonth) || [];
      openViewer(list.map(it => it.pid), +img.dataset.albumIdx);
    };
  });
}

/* ---------- 写真グリッド ---------- */
function renderGrid(){
  renderAlbum();
  renderHomeAlbum();
}

/* ---------- 写真ビューア ---------- */
function openViewer(photoIds, idx){
  viewerList = photoIds || []; viewerIdx = Math.max(0, Math.min(idx || 0, viewerList.length - 1));
  if(!viewerList.length) return;
  $('viewer').classList.remove('hidden');
  showViewerPhoto();
}
async function showViewerPhoto(){
  const pid = viewerList[viewerIdx];
  $('viewerImg').src = '';
  $('viewerInfo').textContent = (viewerIdx + 1) + ' / ' + viewerList.length;
  const url = await getMediaFull(pid);
  if(url && viewerList[viewerIdx] === pid) $('viewerImg').src = url;
}

/* ---------- filmからの取り込み ---------- */
async function importFilm(){
  const msg = $('importMsg');
  msg.textContent = '読み込み中…';
  try{
    const snap = await db.collection('filmrooms').doc(S.room).get();
    if(!snap.exists){ msg.textContent = '前の film の部屋が見つかりませんでした（同じコードの部屋がないよ）'; return; }
    const films = (snap.data() || {}).films || [];
    if(!films.length){ msg.textContent = '現像済みのフィルムがなかったよ'; return; }
    const existing = new Set(S.entries.map(e => e.importKey).filter(Boolean));
    let added = 0;
    for(const f of films){
      const key = 'film-' + f.no;
      if(existing.has(key)) continue;
      const frames = f.frames || []; if(!frames.length) continue;
      const d = new Date(f.developedAt || Date.now());
      await entriesRef().add({
        date: dateStrOf(d), title: 'フィルム No.' + f.no, body: '', mood: '', tags: ['film'],
        photos: frames.map(fr => fr.id), by: frames[0].by || S.uid, authorName: frames[0].name || '',
        createdAt: f.developedAt || Date.now(), updatedAt: Date.now(), importKey: key, hidden: false
      });
      added++;
    }
    msg.textContent = added ? (added + '本のフィルムを日記に取り込んだよ') : '新しいフィルムはなかったよ（取り込み済み）';
  }catch(e){ console.warn('import failed', e); msg.textContent = '取り込めませんでした（' + ((e && e.code) || 'error') + '）'; }
}

/* ---------- 描画まとめ ---------- */
function renderAll(){
  if(!S.room) return;
  renderHeader();
  $('partnerNameText').textContent = othersLabel();
  $('myEmailText').textContent = S.email || '—';
  $('shareCode').textContent = S.room.toUpperCase();
  if(document.activeElement !== $('moreName')) $('moreName').value = myName();
  const mb2 = $('moreBirth'); if(mb2 && document.activeElement !== mb2) mb2.value = S.birth || '';
  renderPushState();
  renderTimeline(); renderCalendar(); renderGrid();
  renderHomeAnniversary(); renderHomeDaily(); renderHomeNotes(); renderHomeAlbum();
  applyRoomWording();
  const anniInput = $('anniversaryInput'); if(anniInput && document.activeElement !== anniInput) anniInput.value = S.anniversary || '';
}


/* ---------- チャット ---------- */
let entriesLoaded = false;
let chatMessages = [];
let chatUnsub = null;
function fmtChatTime(ts){
  const d = new Date(ts || 0); const p = n => String(n).padStart(2, '0');
  return p(d.getHours()) + ':' + p(d.getMinutes());
}
function fmtTalkTime(ts){
  if(!ts) return '';
  const d = new Date(ts), now = new Date();
  const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if(diff <= 0) return fmtChatTime(ts);
  if(diff === 1) return '昨日';
  if(diff < 7) return '日月火水木金土'[d.getDay()] + '曜日';
  return (d.getMonth() + 1) + '/' + d.getDate();
}
function talkNameStyle(r){
  const others = Object.keys(r.members || {}).filter(u => u !== S.uid);
  if(others.length === 1){ const m = r.members[others[0]] || {};
    if(m.nameColor && m.nameColor.indexOf('grad-') === 0) return ' class="talk-name nc-' + esc(m.nameColor) + '" data-grad="1"';
    if(m.nameColor) return ' style="color:' + esc(m.nameColor) + '"'; }
  return '';
}
function talkRoomTitle(r){
  const others = Object.keys(r.members || {}).filter(k => k !== S.uid);
  if(!others.length) return '（自分だけの部屋）';
  const names = others.map(k => (r.members[k] && r.members[k].name) || 'メンバー').join('、');
  const total = Object.keys(r.members || {}).length;
  return others.length >= 2 ? names + '（' + total + '）' : names;
}
function talkRoomAvatarHtml(r){
  const others = Object.keys(r.members || {}).filter(k => k !== S.uid);
  if(others.length === 1){ const m = r.members[others[0]] || {}; return userAvaHtml(m.avatar, m.name); }
  if(others.length >= 2) return '👥';
  return '🎞';
}
function isDmRoom(r){ return !!r && (r.type === 'dm' || /^dm[a-z0-9]{8}$/.test(r.code || '')); }
function diaryRooms(){ return myRooms.filter(r => !isDmRoom(r)); }
function roomAvasHtml(r){
  const ms = Object.values(r.members || {});
  const shown = ms.slice(0, 6).map(m => '<span class="home-room-ava' + (m && m.frame ? ' ' + esc(m.frame) : '') + '">' + userAvaHtml(m && m.avatar, m && m.name) + '</span>').join('');
  return '<span class="home-room-avas">' + (shown || '<span class="home-room-ava">🎞</span>') + '</span>';
}
function renderHomeRooms(){
  ['homeRooms', 'calRooms'].forEach(id => { const box = $(id); if(box) box.innerHTML = ''; });
}
function renderCalTimeline(){
  const el = $('calTimeline'); if(!el) return;
  if(!S.room || !S.entries.length){ el.innerHTML = '<p class="muted">まだ日記がないよ</p>'; return; }
  el.innerHTML = S.entries.map(e => {
    const thumbs = (e.photos || []).slice(0, 4).map(pid => '<img class="tl-thumb" data-thumb="' + esc(pid) + '" alt="">').join('');
    const more = (e.photos || []).length > 4 ? '<span class="tl-more">+' + (e.photos.length - 4) + '</span>' : '';
    const excerpt = (e.body || '').length > 120 ? (e.body.slice(0, 120) + '…') : (e.body || '');
    return '<article class="entry-card" data-entry="' + esc(e.id) + '">' +
      '<div class="entry-date">' + esc(dateLabel(e.date)) + moodHtmlOf(e) + '<span class="entry-author">' + esc(e.authorName || '') + '</span></div>' +
      (e.title ? '<h3 class="entry-title">' + esc(e.title) + '</h3>' : '') +
      (excerpt ? '<p class="entry-body">' + esc(excerpt) + '</p>' : '') +
      (thumbs ? '<div class="tl-photos">' + thumbs + more + '</div>' : '') +
      '</article>';
  }).join('');
  el.querySelectorAll('[data-entry]').forEach(c => c.onclick = () => openEntry(c.dataset.entry));
  el.querySelectorAll('[data-thumb]').forEach(img => {
    getMediaMeta(img.dataset.thumb).then(m => { if(m && m.thumb) img.src = m.thumb; }).catch(() => {});
  });
}
function onNewEntry(){ openEditor(null); }
function dmCodeFor(a, b){
  const key = [a, b].sort().join('|');
  let h1 = 5381, h2 = 52711;
  for(let i = 0; i < key.length; i++){ const ch = key.charCodeAt(i); h1 = ((h1 << 5) + h1 + ch) >>> 0; h2 = ((h2 << 5) + h2 + ch * 7) >>> 0; }
  const str = (h1.toString(36) + h2.toString(36)).replace(/[^a-z0-9]/g, '');
  return ('dm' + str + 'xxxxxxxx').slice(0, 10);
}
async function openFriendTalk(friend){
  const code = dmCodeFor(S.uid, friend.uid);
  try{
    const ref = db.collection('diaryrooms').doc(code);
    const snap = await ref.get();
    if(!snap.exists){
      const members = {};
      members[S.uid] = {email: S.email || '', name: myName(), avatar: S.avatar || '', birth: S.birth || '', lastSeen: Date.now()};
      members[friend.uid] = {name: friend.name || 'メンバー', avatar: friend.avatar || '', lastSeen: 1};
      await ref.set({createdAt: Date.now(), updatedAt: Date.now(), owner: S.uid, type: 'dm', members: members, pushSubs: {}, lastRead: {}});
    }else{
      const data = snap.data() || {};
      const ms = data.members || {};
      const upd = {updatedAt: Date.now()};
      if(!ms[friend.uid]) upd['members.' + friend.uid] = {name: friend.name || 'メンバー', avatar: friend.avatar || '', lastSeen: 1};
      if(data.type !== 'dm') upd.type = 'dm';
      if(Object.keys(upd).length > 1) await ref.update(upd).catch(() => {});
    }
  }catch(e){ showToast('トークを開けませんでした'); return; }
  if(code !== S.room) activateRoom(code);
  switchPage('chat');
}
function renderTalkList(){
  const box = $('talkList'); if(!box) return;
  const anim = talkAnimPending; talkAnimPending = false;
  const rows = [];
  myRooms.forEach(r => {
    const others = Object.keys(r.members || {}).filter(k => k !== S.uid);
    if(!isDmRoom(r) && !others.length && !r.lastMsg) return;
    rows.push({room: r, friend: null, ts: (r.lastMsg || {}).ts || 0, upd: r.updatedAt || 0});
  });
  friendsList.forEach(f => {
    const code = dmCodeFor(S.uid, f.uid);
    if(!myRooms.some(r => r.code === code)) rows.push({room: null, friend: f, ts: 0, upd: 0});
  });
  if(!rows.length){ box.innerHTML = '<p class="muted" style="padding:16px">まだトークがないよ。設定で友達を追加するか、部屋を作ってね</p>'; return; }
  rows.sort((a, b) => (b.ts - a.ts) || (b.upd - a.upd));
  box.innerHTML = rows.map(row => {
    if(!row.room){
      const f = row.friend;
      return '<div class="talk-row' + (anim ? ' card-in' : '') + '" data-talk-friend="' + esc(f.uid) + '">' +
        '<div class="talk-ava">' + userAvaHtml(f.avatar, f.name) + '</div>' +
        '<div class="talk-main"><div class="talk-name">' + esc(f.name || 'メンバー') + '</div>' +
        '<div class="talk-preview">タップしてトークを始める</div></div>' +
        '<div class="talk-side"></div></div>';
    }
    const r = row.room;
    const lm = r.lastMsg || null;
    const others = Object.keys(r.members || {}).filter(k => k !== S.uid);
    let preview = 'まだメッセージがないよ';
    if(lm && lm.text) preview = (others.length >= 2 && lm.by !== S.uid ? (lm.name || 'メンバー') + '：' : '') + lm.text;
    const unread = !!(lm && lm.by !== S.uid && (lm.ts || 0) > ((r.lastRead || {})[S.uid] || 0));
    return '<div class="talk-row' + (anim ? ' card-in' : '') + '" data-talk-room="' + esc(r.code) + '">' +
      '<div class="talk-ava">' + talkRoomAvatarHtml(r) + '</div>' +
      '<div class="talk-main"><div' + (talkNameStyle(r).indexOf('data-grad') >= 0 ? talkNameStyle(r) : ' class="talk-name"' + talkNameStyle(r)) + '>' + esc(talkRoomTitle(r)) + '</div>' +
      '<div class="talk-preview' + (unread ? ' unread' : '') + '">' + esc(preview) + '</div></div>' +
      '<div class="talk-side"><div class="talk-time">' + esc(fmtTalkTime(lm ? lm.ts : 0)) + '</div>' +
      (unread ? '<span class="talk-unread-dot"></span>' : '') + '</div></div>';
  }).join('');
  box.querySelectorAll('[data-talk-room]').forEach(el => {
    let timer = null, longPressed = false;
    el.addEventListener('pointerdown', () => { longPressed = false; timer = setTimeout(() => { longPressed = true; const r = myRooms.find(x => x.code === el.dataset.talkRoom); if(r) deleteTalkRoom(r); }, 550); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => el.addEventListener(ev, () => { if(timer) clearTimeout(timer); }));
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.onclick = () => { if(longPressed){ longPressed = false; return; } openTalkRoom(el.dataset.talkRoom); };
  });
  box.querySelectorAll('[data-talk-friend]').forEach(el => el.onclick = () => { const f = friendsList.find(x => x.uid === el.dataset.talkFriend); if(f) openFriendTalk(f); });
}
async function deleteTalkRoom(r){
  const isDm = isDmRoom(r);
  const others = Object.keys(r.members || {}).filter(k => k !== S.uid);
  if(isDm){
    if(!confirm('このトークを削除しますか？\n相手の履歴も全部消えます。')) return;
    try{ await deleteRoomCompletelyClient(r.code); }catch(e){ showToast('削除できませんでした'); return; }
    myRooms = myRooms.filter(x => x.code !== r.code);
    showToast('削除したよ');
  }else if(!others.length){
    showToast('自分だけの部屋はここでは消せないよ。削除は設定の部屋一覧から（日記も全部消えるため）');
    return;
  }else{
    if(!confirm('この部屋から退出しますか？\nこの部屋の日記も見られなくなります（部屋コードで再参加すれば戻れます）。')) return;
    try{
      const del = firebase.firestore.FieldValue.delete();
      const upd = {updatedAt: Date.now()};
      ['members', 'pushSubs', 'lastRead', 'typing', 'reminders'].forEach(k => { upd[k + '.' + S.uid] = del; });
      await db.collection('diaryrooms').doc(r.code).update(upd);
    }catch(e){ showToast('退出できませんでした'); return; }
    myRooms = myRooms.filter(x => x.code !== r.code);
    showToast('退出したよ');
  }
  if(S.room === r.code){
    const next = nextMainRoom(r.code);
    if(next) activateRoom(next.code);
    else { stopSync(); S.room = ''; S.entries = []; S.members = {}; saveLocal(); enterMain(); }
  }
  renderTalkList(); renderRoomSettings();
}
function openTalkRoom(code){
  if(code && code !== S.room) activateRoom(code);
  switchPage('chat');
}
function renderChat(){
  if(!S.room){ const b0 = $('chatMsgs'); if(b0) b0.innerHTML = '<p class="muted" style="padding:16px">部屋に入るとチャットが使えるよ</p>'; return; }
  const box = $('chatMsgs'); if(!box) return;
  const ava = $('chatPartnerAva'); if(ava) ava.innerHTML = othersAvatarHtml();
  const nm = $('chatPartnerName'); if(nm) nm.textContent = othersLabel();
  if(!chatMessages.length){
    box.innerHTML = '<p class="muted center" style="margin-top:24px">まだメッセージがないよ。最初のメッセージを送ってみてね。</p>';
    return;
  }
  const oUids = otherUids();
  box.innerHTML = chatMessages.map(m => {
    const mine = m.by === S.uid;
    const quote = m.replyTo ? '<div class="bubble-quote">' + esc(m.replyTo.name || '') + '：' + esc((m.replyTo.text || '').slice(0, 60)) + '</div>' : '';
    const reacts = m.reactions ? Object.values(m.reactions).filter(Boolean) : [];
    const rHtml = reacts.length ? '<div class="bubble-reactions">' + esc(reacts.join('')) + '</div>' : '';
    const bub = '<div class="bubble-wrap"><div class="bubble" data-mid="' + esc(m.id) + '" data-mine="' + (mine ? '1' : '0') + '">' + quote + esc(m.text || '') + '</div>' + rHtml + '</div>';
    if(mine){
      const readers = oUids.filter(u => ((S.lastRead || {})[u] || 0) >= (m.ts || 0));
      let readHtml = '';
      if(readers.length && readers.length >= oUids.length) readHtml = '<span>既読</span>';
      else if(readers.length) readHtml = '<span>既読 ' + esc(readers.map(u => memberLabel(u)).join('、')) + '</span>';
      return '<div class="chat-row me"><div class="chat-meta">' + readHtml + '<span>' + fmtChatTime(m.ts) + '</span></div>' + bub + '</div>';
    }
    const sName = m.name || memberLabel(m.by);
    const sm = (S.members || {})[m.by] || {};
    const ncAttr = sm.nameColor ? (sm.nameColor.indexOf('grad-') === 0 ? ' class="chat-sname nc-' + esc(sm.nameColor) + '"' : ' class="chat-sname" style="color:' + esc(sm.nameColor) + '"') : ' class="chat-sname"';
    const nameHtml = isGroup() ? '<div' + ncAttr + '>' + esc(sName) + (sm.buddy ? ' ' + esc(sm.buddy) : '') + (sm.title ? ' <span class="chat-title">' + esc(sm.title) + '</span>' : '') + '</div>' : '';
    return '<div class="chat-row partner"><div class="chat-ava sm">' + avaInner(m.by, sName) + '</div><div class="chat-col">' + nameHtml + bub + '</div>' +
      '<div class="chat-meta"><span>' + fmtChatTime(m.ts) + '</span></div></div>';
  }).join('');
}
function setOtherInputsDisabled(dis){
  document.querySelectorAll('input, textarea, select').forEach(el => {
    if(!$('page-chat') || !$('page-chat').contains(el)) el.disabled = dis;
  });
}
let lastTypingPush = 0;
let typingTimer = null;
function pushTypingState(ts){
  if(!S.uid || !S.room) return;
  S.typing = Object.assign({}, S.typing, {[S.uid]: ts});
  saveLocal();
  pushFields({typing: {[S.uid]: ts}});
}
function renderTyping(){
  const el = $('chatTyping'); if(!el) return;
  const typingUid = otherUids().find(u => { const t = (S.typing || {})[u] || 0; return !!t && (Date.now() - t < 4500); });
  const fresh = !!typingUid;
  el.classList.toggle('hidden', !fresh);
  if(fresh){
    const ava = $('chatTypingAva'); if(ava) ava.innerHTML = avaInner(typingUid, memberLabel(typingUid));
    if($('page-chat') && $('page-chat').classList.contains('active')) scrollChatBottom();
  }
}
let lastReadPushed = 0;
function renderTalkBadge(){
  const b = $('talkBadge'); if(!b) return;
  const myRead = (S.lastRead && S.lastRead[S.uid]) || 0;
  const unread = (chatMessages || []).filter(m => m.by !== S.uid && (m.ts || 0) > myRead).length;
  b.textContent = unread > 99 ? '99+' : String(unread);
  b.classList.toggle('hidden', unread === 0);
}
function markChatRead(){
  if(!S.uid || !S.room) return;
  const now = Date.now();
  if(now - lastReadPushed < 4000) return;
  lastReadPushed = now;
  S.lastRead = S.lastRead || {};
  S.lastRead[S.uid] = now;
  saveLocal();
  pushFields({lastRead: {[S.uid]: now}});
  setTimeout(() => { try{ renderTalkBadge(); }catch(e){} }, 300);
}
function scrollChatBottom(){
  const box = $('chatMsgs'); if(!box) return;
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}
async function sendChat(){
  const inp = $('chatInput'); if(!inp) return;
  const text = (inp.innerText || '').replace(/\u00a0/g, ' ').trim(); if(!text || !S.room) return;
  inp.innerHTML = '';
  inp.focus();
  try{
    const payload = {text: text, by: S.uid, name: myName(), ts: Date.now()};
    if(replyTarget) payload.replyTo = replyTarget;
    await messagesRef().add(payload);
    try{ roomRef().update({lastMsg: {text: text.slice(0, 60), name: myName(), by: S.uid, ts: payload.ts}, updatedAt: Date.now()}).catch(() => {}); }catch(e){}
    setReplyTarget(null);
    lastTypingPush = 0; pushTypingState(0);
    sendPushToOthers(myName(), text.slice(0, 100));
  }catch(e){ showToast('送れませんでした'); inp.innerText = text; }
}
async function deleteChatMessage(id){
  try{ await messagesRef().doc(id).delete(); }catch(e){ showToast('削除できませんでした'); }
}
let menuMsgId = null;
let replyTarget = null;
const REACTION_EMOJIS = ['❤️', '😂', '😮', '😢', '😡', '👍'];
function setReplyTarget(t){
  replyTarget = t;
  const bar = $('replyBar'); if(!bar) return;
  bar.classList.toggle('hidden', !t);
  if(t) $('replyText').textContent = (t.name || '') + '：' + (t.text || '');
}
function openChatMenu(id){
  menuMsgId = id;
  const m = chatMessages.find(x => x.id === id); if(!m) return;
  const del = $('cmDelete'); if(del) del.classList.toggle('hidden', m.by !== S.uid);
  const rw = $('cmReactions');
  if(rw) rw.innerHTML = REACTION_EMOJIS.map(e => '<button class="cm-emoji" data-emoji="' + e + '">' + e + '</button>').join('');
  $('chatMenu').classList.remove('hidden');
}
function closeChatMenu(){ const el = $('chatMenu'); if(el) el.classList.add('hidden'); menuMsgId = null; }
async function toggleReaction(emoji){
  const m = chatMessages.find(x => x.id === menuMsgId); if(!m) return;
  const reactions = Object.assign({}, m.reactions || {});
  if(reactions[S.uid] === emoji) delete reactions[S.uid]; else reactions[S.uid] = emoji;
  closeChatMenu();
  try{ await messagesRef().doc(m.id).set({reactions: reactions}, {merge: true}); }catch(e){ showToast('リアクションできませんでした'); }
}
async function copyChatMessage(){
  const m = chatMessages.find(x => x.id === menuMsgId);
  closeChatMenu();
  if(!m) return;
  try{ await navigator.clipboard.writeText(m.text || ''); showToast('コピーしたよ'); }
  catch(e){
    const ta = document.createElement('textarea');
    ta.value = m.text || ''; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select();
    try{ document.execCommand('copy'); showToast('コピーしたよ'); }catch(e2){ showToast('コピーできませんでした'); }
    ta.remove();
  }
}


/* ---------- 自動更新 ---------- */
let updateNoticeShown = false;
async function checkAppUpdate(){
  try{
    try{
      if(navigator.serviceWorker){
        const reg = await navigator.serviceWorker.getRegistration();
        if(reg) reg.update().catch(() => {});
      }
    }catch(e){}
    const res = await fetch('version.json?ts=' + Date.now(), {cache: 'no-store'});
    if(!res.ok) return;
    const j = await res.json();
    if(!j || !j.version || j.version === APP_VERSION){
      try{ localStorage.removeItem('genzo_update_attempts'); }catch(e){}
      return;
    }
    const editorActive = $('page-editor') && $('page-editor').classList.contains('active');
    const ae = document.activeElement;
    if(editorActive || (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA' || ae.isContentEditable))) return; // 書いている途中は邪魔しない
    let attempts = {};
    try{ attempts = JSON.parse(localStorage.getItem('genzo_update_attempts') || '{}'); }catch(e){}
    const att = attempts[j.version] || {n: 0, t: 0};
    if(Date.now() - att.t < 20000) return;
    if(att.n >= 3){
      if(!updateNoticeShown){ updateNoticeShown = true; showToast('新しい版（' + j.version + '）があるよ。設定の「アプリを更新する」を押してね'); }
      return;
    }
    attempts[j.version] = {n: att.n + 1, t: Date.now()};
    try{ localStorage.setItem('genzo_update_attempts', JSON.stringify(attempts)); }catch(e){}
    showToast('新しい版（' + j.version + '）に更新するよ');
    const url = new URL(location.href); url.searchParams.set('u', String(Date.now()));
    location.replace(url.toString());
  }catch(e){ /* 圏外などのときは次の確認まで待つ */ }
}
setInterval(checkAppUpdate, 30000);
document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible'){ checkAppUpdate(); touchMember(false); } });
setTimeout(checkAppUpdate, 4000);

async function manualUpdate(){
  try{ localStorage.removeItem('genzo_update_attempts'); }catch(e){}
  updateNoticeShown = false;
  try{
    try{
      if(navigator.serviceWorker){
        const reg = await navigator.serviceWorker.getRegistration();
        if(reg) await reg.update();
      }
    }catch(e){}
    const res = await fetch('version.json?ts=' + Date.now(), {cache: 'no-store'});
    if(!res.ok) throw new Error('version-http');
    const j = await res.json();
    if(j && j.version && j.version !== APP_VERSION){ showToast('新しい版（' + j.version + '）に更新するよ'); }
    else showToast('最新版を確認するよ');
  }catch(e){ showToast('更新を確認できなかったよ。通信を確認してね'); }
  setTimeout(() => {
    const url = new URL(location.href); url.searchParams.set('u', String(Date.now()));
    location.replace(url.toString());
  }, 600);
}


/* ---------- お絵描き ---------- */
let drawCtx = null, drawColor = '#222222', drawSize = 6, drawEraser = false, drawing = false, drawLast = null;
function openDraw(){
  const ov = $('drawOverlay'); if(!ov) return;
  ov.classList.remove('hidden');
  const cv = $('drawCanvas');
  const w = Math.min(window.innerWidth - 32, 520);
  if(cv.width !== 720){ cv.width = 720; cv.height = 720; }
  cv.style.width = w + 'px'; cv.style.height = w + 'px';
  drawCtx = cv.getContext('2d');
  if(!cv.dataset.init){
    cv.dataset.init = '1';
    drawCtx.fillStyle = '#ffffff'; drawCtx.fillRect(0, 0, 720, 720);
    const pos = ev => {
      const r = cv.getBoundingClientRect();
      const t = (ev.touches && ev.touches[0]) || ev;
      return {x: (t.clientX - r.left) * 720 / r.width, y: (t.clientY - r.top) * 720 / r.height};
    };
    const start = ev => { ev.preventDefault(); drawing = true; drawLast = pos(ev); dot(drawLast); };
    const move = ev => { if(!drawing) return; ev.preventDefault(); const p = pos(ev); line(drawLast, p); drawLast = p; };
    const end = () => { drawing = false; };
    cv.addEventListener('touchstart', start, {passive: false});
    cv.addEventListener('touchmove', move, {passive: false});
    cv.addEventListener('touchend', end);
    cv.addEventListener('mousedown', start);
    cv.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
  }
}
function dot(p){
  drawCtx.fillStyle = drawEraser ? '#ffffff' : drawColor;
  drawCtx.beginPath(); drawCtx.arc(p.x, p.y, drawSize / 2, 0, Math.PI * 2); drawCtx.fill();
}
function line(a, b){
  drawCtx.strokeStyle = drawEraser ? '#ffffff' : drawColor;
  drawCtx.lineWidth = drawSize; drawCtx.lineCap = 'round'; drawCtx.lineJoin = 'round';
  drawCtx.beginPath(); drawCtx.moveTo(a.x, a.y); drawCtx.lineTo(b.x, b.y); drawCtx.stroke();
}
function closeDraw(){ const ov = $('drawOverlay'); if(ov) ov.classList.add('hidden'); }
function renderMoodFaceBtn(){
  const b = $('moodFaceBtn'); if(!b) return;
  b.innerHTML = editorState.moodFace ? '<img class="mood-face" src="' + editorState.moodFace + '" alt=""> 顔絵' : '🎨 顔絵';
  b.classList.toggle('sel', !!editorState.moodFace);
}
async function drawToDiary(){
  const cv = $('drawCanvas'); if(!cv) return;
  if(editorState.photos.length >= CONFIG.maxPhotos){ showToast('写真は' + CONFIG.maxPhotos + '枚までだよ'); return; }
  closeDraw();
  $('edMsg').textContent = '絵を入れている…';
  try{
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.9));
    const file = new File([blob], 'drawing.jpg', {type: 'image/jpeg'});
    const mediaId = await uploadPhoto(file, null);
    editorState.photos.push(mediaId);
    renderEdPhotos(); saveDraft();
    $('edMsg').textContent = '';
    showToast('🎨 絵を日記に追加したよ');
  }catch(e){ $('edMsg').textContent = '絵を入れられなかった。もう一度試してね'; }
}
function drawToMoodFace(){
  const cv = $('drawCanvas'); if(!cv) return;
  const small = document.createElement('canvas'); small.width = 160; small.height = 160;
  small.getContext('2d').drawImage(cv, 0, 0, 160, 160);
  editorState.moodFace = small.toDataURL('image/png');
  renderMoodFaceBtn();
  closeDraw();
  showToast('🎨 気分の顔絵にしたよ');
}

/* ---------- 初期化・イベント ---------- */
let pendingInvite = '';
try{ pendingInvite = (new URLSearchParams(location.search).get('invite') || '').toLowerCase(); }catch(e){}
function clearInviteQuery(){
  try{
    const url = new URL(location.href);
    if(!url.searchParams.has('invite')) return;
    url.searchParams.delete('invite');
    history.replaceState({}, '', url.pathname + url.search + url.hash);
  }catch(e){}
}
async function handlePendingInvite(){
  const code = pendingInvite;
  if(!code) return false;
  pendingInvite = '';
  clearInviteQuery();
  if(S.room && S.room === code){ showToast('すでにこの部屋にいるよ'); enterMain(); return true; }
  if(S.room){
    const ok = confirm('招待リンクの部屋（' + code.toUpperCase() + '）に参加しますか？\n今の部屋はそのまま残るよ。');
    if(!ok){ enterMain(); return false; }
  }
  const joined = await joinRoom(code);
  if(!joined) enterMain();
  return joined;
}
function daysInMonth(y, m){ return new Date(y, m, 0).getDate(); }
function fillJaDateSelects(wrap, value, kind){
  const ySel = wrap.querySelector('[data-ja-y]');
  const mSel = wrap.querySelector('[data-ja-m]');
  const dSel = wrap.querySelector('[data-ja-d]');
  const nowY = new Date().getFullYear();
  const minY = kind === 'birth' ? 1920 : nowY - 30;
  const maxY = kind === 'birth' ? nowY : nowY + 1;
  const parts = String(value || '').split('-');
  const y = parts[0] || '';
  const m = parts[1] ? String(+parts[1]) : '';
  const d = parts[2] ? String(+parts[2]) : '';
  ySel.innerHTML = '<option value="">----</option>' + Array.from({length: maxY - minY + 1}, (_, i) => {
    const yy = String(maxY - i); return '<option value="' + yy + '"' + (yy === y ? ' selected' : '') + '>' + yy + '</option>';
  }).join('');
  mSel.innerHTML = '<option value="">--</option>' + Array.from({length: 12}, (_, i) => {
    const mm = String(i + 1); return '<option value="' + mm + '"' + (mm === m ? ' selected' : '') + '>' + mm + '</option>';
  }).join('');
  const dim = (y && m) ? daysInMonth(+y, +m) : 31;
  dSel.innerHTML = '<option value="">--</option>' + Array.from({length: dim}, (_, i) => {
    const dd = String(i + 1); return '<option value="' + dd + '"' + ((d && +d <= dim && dd === d) ? ' selected' : '') + '>' + dd + '</option>';
  }).join('');
}
function syncJaDateInput(input, wrap){
  const y = wrap.querySelector('[data-ja-y]').value;
  const m = wrap.querySelector('[data-ja-m]').value;
  const d = wrap.querySelector('[data-ja-d]').value;
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  if(y && m && d) desc.set.call(input, y + '-' + pad2(m) + '-' + pad2(d));
  else desc.set.call(input, '');
  input.dispatchEvent(new Event('input', {bubbles: true}));
}
function enhanceJaDateInput(id, kind){
  const input = $(id); if(!input || input.dataset.jaDate === '1') return;
  input.dataset.jaDate = '1';
  input.classList.add('ja-date-src');
  input.tabIndex = -1;
  const wrap = document.createElement('div');
  wrap.className = 'ja-date';
  wrap.innerHTML = '<select data-ja-y aria-label="年"></select><span>年</span><select data-ja-m aria-label="月"></select><span>月</span><select data-ja-d aria-label="日"></select><span>日</span>';
  input.parentNode.insertBefore(wrap, input.nextSibling);
  fillJaDateSelects(wrap, input.value, kind);
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(input, 'value', {
    configurable: true,
    get(){ return desc.get.call(this); },
    set(v){ desc.set.call(this, v); fillJaDateSelects(wrap, v, kind); }
  });
  wrap.querySelectorAll('select').forEach(sel => sel.addEventListener('change', () => {
    const y = wrap.querySelector('[data-ja-y]').value;
    const m = wrap.querySelector('[data-ja-m]').value;
    const dSel = wrap.querySelector('[data-ja-d]');
    const curD = dSel.value;
    const dim = (y && m) ? daysInMonth(+y, +m) : 31;
    dSel.innerHTML = '<option value="">--</option>' + Array.from({length: dim}, (_, i) => {
      const dd = String(i + 1); return '<option value="' + dd + '"' + ((curD && +curD <= dim && dd === curD) ? ' selected' : '') + '>' + dd + '</option>';
    }).join('');
    syncJaDateInput(input, wrap);
  }));
}
function enhanceJaDateInputs(){
  enhanceJaDateInput('suBirth', 'birth');
  enhanceJaDateInput('profBirth', 'birth');
  enhanceJaDateInput('moreBirth', 'birth');
  enhanceJaDateInput('edDate', 'entry');
}
function init(){
  try{ loadLocal(); }catch(e){}
  try{ $('versionText').textContent = APP_VERSION; }catch(e){}
  try{ if(!localPreviewType()) registerSW(); }catch(e){}
  $('authLogin').onclick = doLogin;
  const forgot = $('authForgot'); if(forgot) forgot.onclick = doForgotPassword;
  try{ enhanceJaDateInputs(); }catch(e){}
  const _tl = $('tabLogin'), _ts = $('tabSignup');
  if(_tl && _ts){
    const showLogin = () => { $('cardLogin').classList.remove('hidden'); $('cardSignup').classList.add('hidden'); _tl.className = 'primary'; _ts.className = 'secondary'; };
    const showSignup = () => { $('cardSignup').classList.remove('hidden'); $('cardLogin').classList.add('hidden'); _ts.className = 'primary'; _tl.className = 'secondary'; };
    _tl.onclick = showLogin; _ts.onclick = showSignup;
  }
  const _ss = $('suSubmit'); if(_ss) _ss.onclick = doSignup;
  const _db = $('edDrawBtn'); if(_db) _db.onclick = openDraw;
  const _mf = $('moodFaceBtn'); if(_mf) _mf.onclick = openDraw;
  const _dc = $('drawClose'); if(_dc) _dc.onclick = closeDraw;
  const _dd = $('drawToDiary'); if(_dd) _dd.onclick = drawToDiary;
  const _dm = $('drawToMood'); if(_dm) _dm.onclick = drawToMoodFace;
  const _dcl = $('drawClear'); if(_dcl) _dcl.onclick = () => { if(drawCtx){ drawCtx.fillStyle = '#ffffff'; drawCtx.fillRect(0, 0, 720, 720); } };
  const _de = $('drawEraser'); if(_de) _de.onclick = () => { drawEraser = !drawEraser; _de.classList.toggle('sel', drawEraser); };
  document.querySelectorAll('[data-draw-color]').forEach(b => b.onclick = () => { drawColor = b.dataset.drawColor; drawEraser = false; const e2 = $('drawEraser'); if(e2) e2.classList.remove('sel'); document.querySelectorAll('[data-draw-color]').forEach(x => x.classList.toggle('sel', x === b)); });
  document.querySelectorAll('[data-draw-size]').forEach(b => b.onclick = () => { drawSize = Number(b.dataset.drawSize); document.querySelectorAll('[data-draw-size]').forEach(x => x.classList.toggle('sel', x === b)); });
  $('authGoogle').onclick = doGoogle;
  $('roomCreate').onclick = () => showRoomTypePick(t => createRoom(t).catch(e => { $('roomMsg').textContent = '作れませんでした（' + ((e && e.code) || 'error') + '）'; }));
  $('roomJoin').onclick = () => joinRoom($('roomCodeInput').value);
  $('logoutBtn1').onclick = doLogout;
  $('logoutBtn2').onclick = doLogout;
  $('leaveRoom').onclick = () => { if(confirm('今開いている部屋を出ますか？\n部屋のデータは消えませんが、あなたはメンバーから外れます。')) leaveRoom(); };
  const mu = $('manualUpdate'); if(mu) mu.onclick = manualUpdate;
  const si = $('searchInput'); if(si) si.addEventListener('input', () => { tlQuery = si.value.trim(); renderTimeline(); });
  const fAw = $('filterAll'); if(fAw) fAw.onclick = () => { tlQuery = ''; tlTag = ''; tlFavOnly = false; if(si) si.value = ''; renderTimeline(); };
  const fFw = $('filterFav'); if(fFw) fFw.onclick = () => { tlFavOnly = !tlFavOnly; renderTimeline(); };
  const fTw = $('filterTag'); if(fTw) fTw.onclick = () => { tlTag = ''; renderTimeline(); };
  const fCw = $('filterClear'); if(fCw) fCw.onclick = () => { tlQuery = ''; tlTag = ''; tlFavOnly = false; if(si) si.value = ''; renderTimeline(); };
  document.querySelectorAll('.bottomnav button[data-page]').forEach(b => b.onclick = () => switchPage(b.dataset.page));
  $('addTalkBtn').onclick = () => openRoomSheet();
  const roomSwitchBtn = $('roomSwitchBtn'); if(roomSwitchBtn) roomSwitchBtn.onclick = () => openRoomSheet();
  const closeRoomTypePick = () => { $('roomTypePick').classList.add('hidden'); roomTypePickCb = null; };
  $('rtCancel').onclick = closeRoomTypePick;
  $('rtBackdrop').onclick = closeRoomTypePick;
  document.querySelectorAll('[data-room-type]').forEach(b => b.onclick = () => {
    const cb = roomTypePickCb;
    closeRoomTypePick();
    if(cb) cb(b.dataset.roomType);
  });
  try{ wireRoomPlayUi(); }catch(e){}
  const closeRoomAdd = () => $('roomAdd').classList.add('hidden');
  $('raCancel').onclick = closeRoomAdd;
  $('raBackdrop').onclick = closeRoomAdd;
  $('raCreate').onclick = () => {
    closeRoomAdd();
    showRoomTypePick(async t => {
    try{
      await createRoomFromSettings(t);
      switchPage('home');
      setTimeout(() => fetchMyRooms().then(() => { try{ renderHomeRooms(); }catch(e){} }), 1200);
    }catch(e){ showToast('作れませんでした'); }
    });
  };
  $('raJoin').onclick = async () => {
    closeRoomAdd();
    const code = prompt('部屋コードを入れてね');
    if(!code) return;
    const ok = await joinRoom(code);
    if(ok){ switchPage('home'); setTimeout(() => fetchMyRooms().then(() => { try{ renderHomeRooms(); }catch(e){} }), 1200); }
  };
  $('newEntryBtn').onclick = () => onNewEntry();
  const rpC = $('rpCancel'); if(rpC) rpC.onclick = () => $('roomPick').classList.add('hidden');
  const rpB = $('rpBackdrop'); if(rpB) rpB.onclick = () => $('roomPick').classList.add('hidden');
  $('calPrev').onclick = () => { if(calCursor){ calCursor.setMonth(calCursor.getMonth() - 1); calAnimPending = true; renderCalendar(); } };
  $('calNext').onclick = () => { if(calCursor){ calCursor.setMonth(calCursor.getMonth() + 1); calAnimPending = true; renderCalendar(); } };
  $('bonusClose').onclick = () => $('bonusModal').classList.add('hidden');
  $('qClose').onclick = () => $('questionModal').classList.add('hidden');
  $('bonusClaim').onclick = async () => {
    const st = bonusState();
    const todayIdx = (new Date().getDay() + 6) % 7;
    if(st.days.includes(todayIdx)){ $('bonusModal').classList.add('hidden'); return; }
    st.days = st.days.concat([todayIdx]);
    S.loginBonus = st;
    try{ await db.collection('users').doc(S.uid).set({loginBonus: st}, {merge: true}); }catch(e){}
    addCoins(BONUS_REWARDS[todayIdx], 'ログインボーナス', false);
    renderBonus();
    showToast('🎁 ' + BONUS_REWARDS[todayIdx] + '円もらったよ');
    setTimeout(() => $('bonusModal').classList.add('hidden'), 700);
  };
  $('scShop').onclick = () => switchPage('shop');
  $('scQuestion').onclick = () => openQuestion();
  const scAlbum = $('scAlbum'); if(scAlbum) scAlbum.onclick = () => switchPage('album');
  const albumBack = $('albumBack'); if(albumBack) albumBack.onclick = () => switchPage('home');
  const saveAnni = $('saveAnniversary'); if(saveAnni) saveAnni.onclick = () => saveAnniversary();
  $('scNotice').onclick = () => openNotices();
  $('noticeClose').onclick = () => $('noticeModal').classList.add('hidden');
  const smb = $('summaryBtn'); if(smb) smb.onclick = openSummary;
  document.querySelectorAll('[data-pin]').forEach(b => b.onclick = () => lockKey(b.dataset.pin));
  const psb = $('pinSetBtn'); if(psb) psb.onclick = async () => {
    const cur = getPinHash();
    if(cur){ const oldPin = prompt('今のPINを入れてね'); if(oldPin === null) return; if(!(await pinMatches(oldPin, cur))){ showToast('今のPINが違うみたい'); return; } }
    const p1 = prompt('新しい4桁のPINを入れてね'); if(p1 === null) return;
    if(!/^\d{4}$/.test(p1)){ showToast('4桁の数字で入れてね'); return; }
    const p2 = prompt('もう一度入れてね'); if(p2 === null) return;
    if(p2 !== p1){ showToast('PINが一致しません'); return; }
    try{ await savePinHash(p1); }catch(e){ showToast('PINを保存できませんでした'); return; }
    renderPinSettings(); showToast('アプリロックを設定したよ');
  };
  const pob = $('pinOffBtn'); if(pob) pob.onclick = async () => {
    const oldPin = prompt('今のPINを入れてね'); if(oldPin === null) return;
    if(!(await pinMatches(oldPin, getPinHash()))){ showToast('PINが違うみたい'); return; }
    try{ localStorage.removeItem('film_pin_hash'); }catch(e){}
    renderPinSettings(); showToast('アプリロックをオフにしたよ');
  };
  showLockIfNeeded();
  const sbb = $('summaryBack'); if(sbb) sbb.onclick = () => switchPage('cal');
  $('entryBack').onclick = () => switchPage('home');
  const closeEntryMenu = () => { const m = $('entryMenu'); if(m) m.classList.add('hidden'); };
  const emb = $('entryMenuBtn'); if(emb) emb.onclick = () => { const e = entryById(currentEntryId); if(e && e.by === S.uid){ const m = $('entryMenu'); if(m) m.classList.remove('hidden'); } };
  const embo = $('emBackdrop'); if(embo) embo.onclick = closeEntryMenu;
  const emcc = $('emCancel'); if(emcc) emcc.onclick = closeEntryMenu;
  const emed = $('emEdit'); if(emed) emed.onclick = () => { closeEntryMenu(); const e = entryById(currentEntryId); if(e && e.by === S.uid) openEditor(e); };
  const emdl = $('emDelete'); if(emdl) emdl.onclick = () => { closeEntryMenu(); deleteCurrentEntry(); };
  document.querySelectorAll('#moodRow .mood').forEach(b => b.onclick = () => { setMood(b.dataset.mood || ''); saveDraft(); });
  $('edAddPhoto').onclick = () => $('edPhotoInput').click();
  $('edPhotoInput').addEventListener('change', e => onEdPhotoFiles(e.target.files));
  $('edSave').onclick = saveEntry;
  $('edCancel').onclick = () => { if(editorState.id){ currentEntryId = editorState.id; renderEntryDetail(); switchPage('entry'); } else switchPage('home'); };
  ['edDate', 'edTitle', 'edBody', 'edTags'].forEach(id => { const el = $(id); if(el) el.addEventListener('input', saveDraft); });
  const stw = $('edStamp'); if(stw) stw.addEventListener('change', saveDraft);
  const dcw = $('edDraftClear'); if(dcw) dcw.onclick = () => { clearDraft(); openEditor(null); showToast('下書きを消したよ'); };
  $('viewerClose').onclick = () => $('viewer').classList.add('hidden');
  $('viewerPrev').onclick = () => { if(viewerList.length){ viewerIdx = (viewerIdx - 1 + viewerList.length) % viewerList.length; showViewerPhoto(); } };
  $('viewerNext').onclick = () => { if(viewerList.length){ viewerIdx = (viewerIdx + 1) % viewerList.length; showViewerPhoto(); } };
  $('saveName').onclick = () => { S.name = $('moreName').value.trim(); const mb = $('moreBirth'); if(mb) S.birth = mb.value || ''; saveLocal(); saveUserProfile(); touchMember(true); renderAll(); showToast('保存したよ'); };
  $('copyInvite').onclick = async () => {
    const link = APP_URL + '?invite=' + S.room;
    try{ await navigator.clipboard.writeText(link); $('shareMsg').textContent = '招待リンクをコピーしたよ'; }
    catch(e){ $('shareMsg').textContent = link; }
  };
  wireCopyFriendCode('copyFriendCode');
  wireFriendSearch('friendCodeInput', 'friendSearchBtn', 'friendSearchResult');
  wireCopyFriendCode('talkCopyFriendCode');
  wireFriendSearch('talkFriendCodeInput', 'talkFriendSearchBtn', 'talkFriendSearchResult');
  const taf = $('talkAddFriend'); if(taf) taf.onclick = () => { const p = $('talkAddFriendPanel'); if(!p) return; p.classList.toggle('hidden'); if(!p.classList.contains('hidden')){ ensureFriendCode(); loadFriendsData(); } };
  $('pushEnable').onclick = enablePush;
  document.querySelectorAll('#page-more .card').forEach(card => {
    const h = card.querySelector('h3'); if(!h) return;
    const body = document.createElement('div'); body.className = 'acc-body';
    [...card.childNodes].forEach(n => { if(n !== h) body.appendChild(n); });
    card.appendChild(body);
    card.classList.add('acc');
    h.setAttribute('role', 'button');
    h.tabIndex = 0;
    h.setAttribute('aria-expanded', card.classList.contains('open') ? 'true' : 'false');
    const toggleAcc = () => {
      const open = card.classList.toggle('open');
      h.setAttribute('aria-expanded', open ? 'true' : 'false');
    };
    h.addEventListener('click', toggleAcc);
    h.addEventListener('keydown', ev => {
      if(ev.key === 'Enter' || ev.key === ' '){ ev.preventDefault(); toggleAcc(); }
    });
  });
  let pendingProfAvatar = '';
  const pab = $('profAvatarBtn'); if(pab) pab.onclick = () => { const f = $('profAvatarFile'); if(f) f.click(); };
  const paf = $('profAvatarFile');
  if(paf) paf.onchange = async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if(!f) return;
    try{
      const {img, url} = await loadImageFromFile(f);
      openAvaCrop(img, url, dataUrl => {
        pendingProfAvatar = dataUrl;
        const pv = $('profAvatarPreview'); if(pv) pv.innerHTML = '<img src="' + pendingProfAvatar + '" alt="">';
      });
    }catch(err){ $('profMsg').textContent = '画像を選べませんでした'; }
  };
  const sab = $('suAvatarBtn'); if(sab) sab.onclick = () => { const f = $('suAvatarFile'); if(f) f.click(); };
  const saf = $('suAvatarFile');
  if(saf) saf.onchange = async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if(!f) return;
    try{
      const {img, url} = await loadImageFromFile(f);
      openAvaCrop(img, url, dataUrl => {
        pendingSuAvatar = dataUrl;
        const pv = $('suAvatarPreview'); if(pv) pv.innerHTML = '<img src="' + pendingSuAvatar + '" alt="">';
      });
    }catch(err){ $('suMsg').textContent = '画像を選べませんでした'; }
  };
  const psv = $('profSave');
  if(psv) psv.onclick = async () => {
    const nm = ($('profName').value || '').trim();
    if(!nm){ $('profMsg').textContent = '名前を入れてね'; return; }
    S.name = nm;
    if(pendingProfAvatar) S.avatar = pendingProfAvatar;
    const pb = $('profBirth'); if(pb && pb.value) S.birth = pb.value;
    saveLocal();
    await saveUserProfile();
    if(pendingInvite){ await handlePendingInvite(); return; }
    if(S.room) touchMember(true);
    enterMain();
  };
  const crb = $('createRoomBtn'); if(crb) crb.onclick = () => showRoomTypePick(t => createRoomFromSettings(t).catch(() => showToast('作れませんでした')));
  const rrb = $('recreateRoomBtn'); if(rrb) rrb.onclick = () => { if(confirm('新しい部屋を作り直しますか？\n今の部屋の日記・写真・チャットは全部消えます。')) showRoomTypePick(t => createRoomFromSettings(t).catch(() => showToast('作れませんでした'))); };
  const jrb = $('joinRoomBtn'); if(jrb) jrb.onclick = async () => { const ok = await joinRoom(($('joinCodeInput').value || '')); if(ok) renderRoomSettings(); else { const m = $('roomSettingsMsg'); if(m) m.textContent = '参加できませんでした。コードを確認してね'; } };
  applyTheme(); applyBg();
  const bpb = $('bgPhotoBtn'); if(bpb) bpb.onclick = () => { const f = $('bgPhotoFile'); if(f) f.click(); };
  const bpf = $('bgPhotoFile');
  if(bpf) bpf.onchange = async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if(!f) return;
    try{
      const {img, url} = await loadImageFromFile(f);
      openBgCrop(img, url);
    }catch(err){ showToast('画像を選べませんでした'); }
  };
  const bco = $('bgCropOk'); if(bco) bco.onclick = confirmBgCrop;
  const bcc = $('bgCropCancel'); if(bcc) bcc.onclick = closeBgCrop;
  const bcz = $('bgCropZoom');
  if(bcz) bcz.addEventListener('input', () => {
    const st = bgCropState; if(!st) return;
    const old = st.base * st.zoom;
    const cx = (st.fw / 2 - st.x) / old, cy = (st.fh / 2 - st.y) / old;
    st.zoom = parseFloat(bcz.value) || 1;
    const sc = st.base * st.zoom;
    st.x = st.fw / 2 - cx * sc; st.y = st.fh / 2 - cy * sc;
    applyBgCropPos();
  });
  const bfr = $('bgCropFrame');
  if(bfr){
    let drag = null;
    bfr.addEventListener('pointerdown', e => { if(!bgCropState) return; drag = {x: e.clientX, y: e.clientY, ox: bgCropState.x, oy: bgCropState.y}; try{ bfr.setPointerCapture(e.pointerId); }catch(err){} });
    bfr.addEventListener('pointermove', e => { if(!drag || !bgCropState) return; bgCropState.x = drag.ox + (e.clientX - drag.x); bgCropState.y = drag.oy + (e.clientY - drag.y); applyBgCropPos(); });
    bfr.addEventListener('pointerup', () => { drag = null; });
    bfr.addEventListener('pointercancel', () => { drag = null; });
  }
  const aco = $('avaCropOk'); if(aco) aco.onclick = confirmAvaCrop;
  const acc = $('avaCropCancel'); if(acc) acc.onclick = closeAvaCrop;
  const acz = $('avaCropZoom');
  if(acz) acz.addEventListener('input', () => {
    const st = avaCropState; if(!st) return;
    const oldSc = st.base * st.zoom;
    const cx = (st.fw / 2 - st.x) / oldSc, cy = (st.fw / 2 - st.y) / oldSc;
    st.zoom = parseFloat(acz.value) || 1;
    const sc = st.base * st.zoom;
    st.x = st.fw / 2 - cx * sc; st.y = st.fw / 2 - cy * sc;
    applyAvaCropPos();
  });
  const afr = $('avaCropFrame');
  if(afr){
    let drag = null;
    afr.addEventListener('pointerdown', e => { if(!avaCropState) return; drag = {x: e.clientX, y: e.clientY, ox: avaCropState.x, oy: avaCropState.y}; try{ afr.setPointerCapture(e.pointerId); }catch(err){} });
    afr.addEventListener('pointermove', e => { if(!drag || !avaCropState) return; avaCropState.x = drag.ox + (e.clientX - drag.x); avaCropState.y = drag.oy + (e.clientY - drag.y); applyAvaCropPos(); });
    afr.addEventListener('pointerup', () => { drag = null; });
    afr.addEventListener('pointercancel', () => { drag = null; });
  }
  const bpc = $('bgPhotoClear'); if(bpc) bpc.onclick = () => { S.bgImage = ''; saveLocal(); saveUserProfile(); applyBg(); showToast('背景をやめたよ'); };
  document.querySelectorAll('.theme-btn').forEach(b => b.addEventListener('click', () => {
    const tv = b.dataset.themeValue || 'pastel';
    if(['sunset', 'forest', 'galaxy', 'matcha', 'coffee', 'neon'].indexOf(tv) >= 0 && (S.items || []).indexOf('theme-' + tv) < 0){
      showToast('🔒 ショップで解放してね'); switchPage('shop'); return;
    }
    S.theme = tv;
    S.themeChosen = true;
    saveLocal(); saveUserProfile(); applyTheme();
    showToast('テーマを変更したよ');
  }));
  const g1 = $('gacha1'); if(g1) g1.onclick = () => runGacha(1);
  const g10 = $('gacha10'); if(g10) g10.onclick = () => runGacha(10);
  const qb = $('questionsBack'); if(qb) qb.onclick = () => switchPage('home');
  const osb = $('openShopBtn'); if(osb) osb.onclick = () => switchPage('shop');
  const tcb = $('topCoinBtn'); if(tcb) tcb.onclick = () => switchPage('shop');
  const sbk = $('shopBack'); if(sbk) sbk.onclick = () => switchPage('more');
  const csb = $('coinSendBtn');
  if(csb) csb.onclick = async () => {
    const msg = $('coinMsg');
    const to = $('coinSendTo').value;
    const amt = Math.floor(Number($('coinSendAmt').value));
    if(!to){ msg.textContent = '送る相手がいないよ'; return; }
    if(!amt || amt <= 0){ msg.textContent = '金額を入れてね'; return; }
    if(amt > (S.coins || 0)){ msg.textContent = '残高が足りないよ'; return; }
    try{
      const gid = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
      const upd = {}; upd['coinGifts.' + gid] = {from: S.uid, fromName: myName(), to: to, amount: amt, ts: Date.now(), claimed: false};
      await roomRef().update(upd);
      addCoins(-amt, ((S.members[to] && S.members[to].name) || 'メンバー') + 'に送金', false);
      $('coinSendAmt').value = '';
      msg.textContent = fmtYen(amt) + '円を送ったよ';
      try{ sendPushToUser(to, myName(), '💰 ' + fmtYen(amt) + '円もらったよ。設定のコインから受け取ってね'); }catch(e){}
    }catch(e){ msg.textContent = '送れなかった。もう一度試してね'; }
  };
  const iqs = $('inquirySend');
  if(iqs) iqs.onclick = async () => {
    const text = ($('inquiryText').value || '').trim();
    const msg = $('inquiryMsg');
    if(!text){ msg.textContent = '内容を入れてね'; return; }
    if(!S.uid){ msg.textContent = 'ログインしてから送ってね'; return; }
    try{
      await db.collection('inquiries').add({uid: S.uid, email: S.email || '', name: myName(), text: text, ts: Date.now(), status: 'open'});
      $('inquiryText').value = '';
      msg.textContent = '送信したよ。運営が確認します';
      showToast('問い合わせを送信したよ');
    }catch(e){ msg.textContent = '送信できませんでした。もう一度試してね'; }
  };
  const cav = $('changeAvatar'); if(cav) cav.onclick = () => { const f = $('avatarFile'); if(f) f.click(); };
  const avf = $('avatarFile');
  if(avf) avf.onchange = async e => {
    const f = e.target.files && e.target.files[0]; e.target.value = '';
    if(!f) return;
    try{
      const {img, url} = await loadImageFromFile(f);
      openAvaCrop(img, url, async dataUrl => {
      S.avatar = dataUrl;
      S.members[S.uid] = Object.assign({}, (S.members || {})[S.uid] || {}, {avatar: dataUrl});
      saveLocal();
      saveUserProfile();
      if(S.room) await pushFields({members: {[S.uid]: S.members[S.uid]}});
      refreshAvatars(); renderChat();
      showToast('アイコンを変更したよ');
      });
    }catch(err){ showToast('変更できませんでした'); }
  };
  const gNote = $('googleAccountNote'), aForms = $('accountForms');
  if(gNote && aForms && isGoogleUser()){ aForms.classList.add('hidden'); gNote.classList.remove('hidden'); }
  const cem = $('changeEmail');
  if(cem) cem.onclick = async () => {
    const ne = ($('newEmail').value || '').trim();
    const msg = $('accountMsg');
    if(!ne){ msg.textContent = '新しいメールアドレスを入れてね'; return; }
    try{
      await auth.currentUser.verifyBeforeUpdateEmail(ne);
      msg.textContent = '確認メールを送ったよ。メール内のリンクを開くと変更が完了します。';
    }catch(err){
      if(err && err.code === 'auth/requires-recent-login'){
        const cp = ($('curPass').value || '');
        if(!cp){ msg.textContent = '「今のパスワード」を入れてから、もう一度押してね'; return; }
        try{
          await reauthWithPassword(cp);
          await auth.currentUser.verifyBeforeUpdateEmail(ne);
          msg.textContent = '確認メールを送ったよ。メール内のリンクを開くと変更が完了します。';
        }catch(e2){ msg.textContent = authErrText(e2); }
      } else msg.textContent = authErrText(err);
    }
  };
  const cps = $('changePass');
  if(cps) cps.onclick = async () => {
    const cp = ($('curPass').value || ''), np = ($('newPass').value || '');
    const msg = $('accountMsg');
    if(!cp){ msg.textContent = '今のパスワードを入れてね'; return; }
    if(np.length < 6){ msg.textContent = '新しいパスワードは6文字以上にしてね'; return; }
    try{
      await reauthWithPassword(cp);
      await auth.currentUser.updatePassword(np);
      $('curPass').value = ''; $('newPass').value = '';
      msg.textContent = 'パスワードを変更したよ';
    }catch(err){ msg.textContent = authErrText(err); }
  };
  const cbk = $('chatBack'); if(cbk) cbk.onclick = () => switchPage('talks');
  const tnr = $('talkNewRoom'); if(tnr) tnr.onclick = () => switchPage('more');
  const cmb = $('cmBackdrop'); if(cmb) cmb.onclick = closeChatMenu;
  const cmc = $('cmCancel'); if(cmc) cmc.onclick = closeChatMenu;
  const cmcp = $('cmCopy'); if(cmcp) cmcp.onclick = copyChatMessage;
  const cmrp = $('cmReply'); if(cmrp) cmrp.onclick = () => {
    const m = chatMessages.find(x => x.id === menuMsgId);
    closeChatMenu();
    if(m){ setReplyTarget({id: m.id, text: m.text || '', name: m.name || ''}); const ci2 = $('chatInput'); if(ci2) ci2.focus(); }
  };
  const cmdl = $('cmDelete'); if(cmdl) cmdl.onclick = () => { const id = menuMsgId; closeChatMenu(); if(id && confirm('このメッセージを削除する？')) deleteChatMessage(id); };
  const cmrw = $('cmReactions'); if(cmrw) cmrw.addEventListener('click', e => { const b = e.target.closest('.cm-emoji'); if(b) toggleReaction(b.dataset.emoji); });
  const rcx = $('replyCancel'); if(rcx) rcx.onclick = () => setReplyTarget(null);
  const cs = $('chatSend');
  if(cs){ cs.addEventListener('pointerdown', e => { e.preventDefault(); }); cs.onclick = sendChat; }
  document.addEventListener('focusin', e => {
    if(e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)){
      document.body.classList.add('kb-open');
    }
  });
  document.addEventListener('focusout', () => { setTimeout(() => {
    const ae = document.activeElement;
    if(!ae || (ae.tagName !== 'INPUT' && ae.tagName !== 'TEXTAREA' && !ae.isContentEditable)) document.body.classList.remove('kb-open');
  }, 50); });
  const ci = $('chatInput');
  if(ci) ci.addEventListener('keydown', e => { if(e.key === 'Enter' && !e.shiftKey && !e.isComposing){ e.preventDefault(); sendChat(); } });
  if(ci) ci.addEventListener('input', () => {
    const now = Date.now();
    if(now - lastTypingPush > 2500){ lastTypingPush = now; pushTypingState(now); }
  });
  if(ci) ci.addEventListener('paste', e => { e.preventDefault(); const t = (e.clipboardData || window.clipboardData).getData('text'); document.execCommand('insertText', false, t); });
  const cm = $('chatMsgs');
  if(cm){
    cm.addEventListener('contextmenu', e => { e.preventDefault(); });
    let pressTimer = null;
    cm.addEventListener('pointerdown', e => {
      const b = e.target.closest('.bubble'); if(!b) return;
      pressTimer = setTimeout(() => openChatMenu(b.dataset.mid), 550);
    });
    ['pointerup','pointerleave','pointercancel'].forEach(ev => cm.addEventListener(ev, () => { if(pressTimer){ clearTimeout(pressTimer); pressTimer = null; } }));
  }
  const rt = $('reminderToggle');
  if(rt) rt.onclick = () => {
    const r = myReminder();
    if(!r.enabled && !pushActive()){ showToast('先に「通知を有効化」を押してね'); return; }
    saveReminder({enabled: !r.enabled, time: ($('reminderTime') && $('reminderTime').value) || r.time || '21:00'});
    showToast(!r.enabled ? 'リマインダーをオンにしたよ' : 'リマインダーをオフにしたよ');
  };
  const rtm = $('reminderTime');
  if(rtm) rtm.onchange = () => { if(myReminder().enabled) saveReminder({time: rtm.value || '21:00'}); };
  const previewType = localPreviewType();
  if(previewType){ startLocalPreview(previewType); return; }
  if(!firebaseReady || !auth){ $('authMsg').textContent = 'Firebaseに接続できませんでした'; return; }
  auth.onAuthStateChanged(async user => {
    if(!authReady){
      authReady = true;
      const wait = Math.max(0, 900 - (Date.now() - bootAt));
      await new Promise(r => setTimeout(r, wait));
      if(user){
        S.uid = user.uid; S.email = user.email || ''; saveLocal();
        await loadUserProfile(); applyPendingSignup(); applyTheme(); applyBg(); applyBg();
        if(!hasProfile()){ showProfileView(); }
        else if(pendingInvite){ await handlePendingInvite(); }
        else if(S.room){ enterMain(); }
        else if(await restoreRoomByUid()){ enterMain(); }
        else enterMain();
      }else{ showView('auth'); }
      return;
    }
    if(user){
      S.uid = user.uid; S.email = user.email || ''; saveLocal();
      await loadUserProfile(); applyPendingSignup(); applyTheme();
      if(!hasProfile()){ showProfileView(); }
      else if(pendingInvite){ await handlePendingInvite(); }
      else if(S.room){ if(!syncStarted) enterMain(); }
      else { const ok = await restoreRoomByUid(); if(ok){ enterMain(); } else enterMain(); }
    }
  });
}
const PHOTO_PROMPTS = ['今日の空', '好きな食べ物', 'いま見えているもの', '今日のくつ', '机の上', '好きな色のもの', '今日飲んだもの', '窓の外'];
let previewRoomStore = {};
let playPhotoTarget = null;
function emptyRoomPlay(){
  return {relay: {pages: []}, capsules: {}, wishes: {}, prompts: {}};
}
function roomPlayState(){
  if(!S.roomPlay || typeof S.roomPlay !== 'object') S.roomPlay = emptyRoomPlay();
  if(!S.roomPlay.relay) S.roomPlay.relay = {pages: []};
  if(!Array.isArray(S.roomPlay.relay.pages)) S.roomPlay.relay.pages = [];
  if(!S.roomPlay.capsules) S.roomPlay.capsules = {};
  if(!S.roomPlay.wishes) S.roomPlay.wishes = {};
  if(!S.roomPlay.prompts) S.roomPlay.prompts = {};
  return S.roomPlay;
}
function memberOrder(){
  return Object.keys(S.members || {}).sort();
}
function relayTurnUid(){
  const ids = memberOrder();
  if(!ids.length) return S.uid;
  const pages = roomPlayState().relay.pages;
  return ids[pages.length % ids.length];
}
function todayPrompt(){
  const key = todayKey();
  let n = 0;
  for(let i = 0; i < key.length; i++) n += key.charCodeAt(i);
  return PHOTO_PROMPTS[n % PHOTO_PROMPTS.length];
}
async function saveRoomPlay(){
  const play = roomPlayState();
  if(localPreview){
    if(previewRoomStore[S.room]) previewRoomStore[S.room].roomPlay = play;
    return;
  }
  if(!db || !S.room) return;
  try{ await roomRef().set({roomPlay: play, updatedAt: Date.now()}, {merge: true}); }
  catch(e){ showToast('保存できなかったよ'); }
}
function applyPreviewRoom(code){
  const pack = previewRoomStore[code];
  if(!pack) return;
  S.roomType = pack.roomType || '';
  S.roomName = pack.roomName || '';
  S.members = pack.members || {};
  S.entries = (pack.entries || []).slice();
  S.roomPlay = pack.roomPlay || emptyRoomPlay();
  S.qState = pack.qState || null;
}
function openRoomSheet(){
  renderRoomSheet();
  $('roomSheet').classList.remove('hidden');
}
function closeRoomSheet(){ $('roomSheet').classList.add('hidden'); }
function renderRoomSheet(){
  const list = $('roomSheetList'); if(!list) return;
  const rooms = diaryRooms();
  list.innerHTML = rooms.length ? rooms.map(r => {
    const cur = r.code === S.room;
    return '<button class="cm-item room-sheet-item' + (cur ? ' cur' : '') + '" data-switch-room="' + esc(r.code) + '"><b>' + esc(roomDisplayName(r)) + '</b><span>' + esc(r.roomType ? roomTypeLabel(r.roomType) : '部屋') + (cur ? ' ・ いまここ' : '') + '</span></button>';
  }).join('') : '<p class="muted center">まだ部屋がないよ</p>';
  list.querySelectorAll('[data-switch-room]').forEach(b => b.onclick = () => {
    closeRoomSheet();
    if(b.dataset.switchRoom !== S.room) switchRoom(b.dataset.switchRoom);
  });
}
function openPlay(kind){
  closeRoomSheet();
  const titles = {relay: '交換日記', capsule: 'タイムカプセル', wish: 'やりたいこと', prompt: 'お題写真', book: '思い出フォトブック'};
  $('playTitle').textContent = titles[kind] || 'この部屋';
  $('playOverlay').dataset.kind = kind;
  $('playOverlay').classList.remove('hidden');
  renderPlay();
}
function closePlay(){ $('playOverlay').classList.add('hidden'); }
function renderPlay(){
  const kind = $('playOverlay').dataset.kind;
  const body = $('playBody'); if(!body) return;
  if(kind === 'relay') renderRelay(body);
  else if(kind === 'capsule') renderCapsules(body);
  else if(kind === 'wish') renderWishes(body);
  else if(kind === 'prompt') renderPrompt(body);
  else if(kind === 'book') renderBook(body);
}
function renderRelay(body){
  const pages = roomPlayState().relay.pages;
  const turn = relayTurnUid();
  const mine = turn === S.uid;
  body.innerHTML = '<p class="play-lead">つぎは ' + esc(memberLabel(turn)) + '</p>' +
    (pages.length ? pages.map(p => '<article class="play-card"><b>' + esc(p.name || 'メンバー') + '</b><p>' + esc(p.text || '') + '</p></article>').join('') : '<p class="muted">まだページがないよ</p>') +
    (mine ? '<textarea id="relayInput" rows="3" maxlength="200" placeholder="つぎのページ"></textarea><button class="primary" id="relaySave">書く</button>' : '<p class="muted">順番がくるまで待ってね</p>');
  const save = $('relaySave');
  if(save) save.onclick = async () => {
    const text = (($('relayInput') && $('relayInput').value) || '').trim();
    if(!text){ showToast('書いてね'); return; }
    if(relayTurnUid() !== S.uid){ showToast('まだ順番じゃないよ'); return; }
    roomPlayState().relay.pages.push({uid: S.uid, name: myName(), text: text, ts: Date.now()});
    await saveRoomPlay();
    renderRelay(body);
  };
}
function renderCapsules(body){
  const items = Object.keys(roomPlayState().capsules).map(id => Object.assign({id: id}, roomPlayState().capsules[id])).sort((a, b) => String(a.openOn || '').localeCompare(String(b.openOn || '')));
  const today = todayKey();
  body.innerHTML = '<label class="fld"><span>開ける日</span><input id="capDate" type="date"></label>' +
    '<textarea id="capText" rows="3" maxlength="200" placeholder="手紙"></textarea>' +
    '<button class="secondary" id="capPhoto">写真を入れる</button>' +
    '<button class="primary" id="capSave">しまう</button>' +
    '<div id="capList">' + (items.length ? items.map(c => {
      const ready = (c.openOn || '') <= today;
      return '<button class="play-card play-row" data-cap="' + esc(c.id) + '"><b>' + esc(c.openOn || '') + '</b><span>' + (ready ? 'ひらく' : 'まだ') + '</span></button>';
    }).join('') : '<p class="muted">まだないよ</p>') + '</div>';
  let pendingPhoto = '';
  $('capPhoto').onclick = () => { playPhotoTarget = pid => { pendingPhoto = pid; showToast('写真を入れたよ'); }; $('playPhotoFile').click(); };
  $('capSave').onclick = async () => {
    const openOn = ($('capDate').value || '').trim();
    const text = ($('capText').value || '').trim();
    if(!openOn){ showToast('開ける日を選んでね'); return; }
    if(!text && !pendingPhoto){ showToast('手紙か写真を入れてね'); return; }
    const id = uid2();
    roomPlayState().capsules[id] = {from: S.uid, name: myName(), text: text, photo: pendingPhoto, openOn: openOn, createdAt: Date.now()};
    await saveRoomPlay();
    renderCapsules(body);
  };
  body.querySelectorAll('[data-cap]').forEach(b => b.onclick = () => openCapsule(b.dataset.cap, body));
}
async function openCapsule(id, body){
  const c = roomPlayState().capsules[id]; if(!c) return;
  if((c.openOn || '') > todayKey()){ showToast('まだ開けないよ'); return; }
  let photo = '';
  if(c.photo){
    const meta = await getMediaMeta(c.photo);
    if(meta && meta.thumb) photo = '<img class="play-photo" src="' + meta.thumb + '" alt="">';
  }
  body.innerHTML = '<button class="secondary" id="capBack">もどる</button><article class="play-card"><b>' + esc(c.name || '') + '</b><p>' + esc(c.text || '') + '</p>' + photo + '</article>';
  $('capBack').onclick = () => renderCapsules(body);
}
function renderWishes(body){
  const items = Object.keys(roomPlayState().wishes).map(id => Object.assign({id: id}, roomPlayState().wishes[id]));
  body.innerHTML = '<div class="play-add"><input id="wishInput" maxlength="40" placeholder="いきたい場所、したいこと"><button class="secondary" id="wishAdd">追加</button></div>' +
    (items.length ? items.map(w => '<div class="play-card"><b>' + esc(w.text || '') + '</b><p class="muted">' + esc(w.done ? 'できた' : (w.name || '')) + '</p>' +
      (w.done ? '' : '<button class="secondary" data-wish-done="' + esc(w.id) + '">写真でできた</button>') + '</div>').join('') : '<p class="muted">まだないよ</p>');
  $('wishAdd').onclick = async () => {
    const text = ($('wishInput').value || '').trim();
    if(!text){ showToast('書いてね'); return; }
    roomPlayState().wishes[uid2()] = {text: text, by: S.uid, name: myName(), done: false, ts: Date.now()};
    await saveRoomPlay();
    renderWishes(body);
  };
  body.querySelectorAll('[data-wish-done]').forEach(b => b.onclick = () => {
    playPhotoTarget = async pid => {
      const w = roomPlayState().wishes[b.dataset.wishDone];
      if(!w || w.done) return;
      w.done = true; w.photo = pid; w.doneBy = S.uid; w.doneAt = Date.now();
      if(!w.rewarded){ w.rewarded = true; addCoins(20, 'やりたいことを達成', true); }
      await saveRoomPlay();
      renderWishes(body);
    };
    $('playPhotoFile').click();
  });
}
async function renderPrompt(body){
  const day = todayKey();
  const slot = roomPlayState().prompts[day] || {prompt: todayPrompt(), photos: {}};
  const photos = slot.photos || {};
  const ids = memberOrder();
  const cells = [];
  for(const uid of ids){
    const p = photos[uid];
    let img = '<i>まだ</i>';
    if(p && p.pid){
      const meta = await getMediaMeta(p.pid);
      if(meta && meta.thumb) img = '<img src="' + esc(meta.thumb) + '" alt="">';
    }
    cells.push('<div class="prompt-cell"><span>' + esc(memberLabel(uid)) + '</span>' + img + '</div>');
  }
  body.innerHTML = '<p class="play-lead">' + esc(slot.prompt || todayPrompt()) + '</p>' +
    '<div class="prompt-grid">' + cells.join('') + '</div>' +
    '<button class="primary" id="promptAdd">' + (photos[S.uid] ? '写真をかえる' : '写真を出す') + '</button>';
  $('promptAdd').onclick = () => {
    playPhotoTarget = async pid => {
      const play = roomPlayState();
      if(!play.prompts[day]) play.prompts[day] = {prompt: todayPrompt(), photos: {}};
      play.prompts[day].photos[S.uid] = {pid: pid, name: myName()};
      await saveRoomPlay();
      renderPrompt(body);
    };
    $('playPhotoFile').click();
  };
}
function renderBook(body){
  const dates = S.entries.map(e => e.date).filter(Boolean).sort();
  const from = dates[0] || todayKey();
  const to = dates[dates.length - 1] || todayKey();
  body.innerHTML = '<label class="fld"><span>はじめ</span><input id="bookFrom" type="date" value="' + esc(from) + '"></label>' +
    '<label class="fld"><span>おわり</span><input id="bookTo" type="date" value="' + esc(to) + '"></label>' +
    '<button class="primary" id="bookMake">画像にする</button>' +
    '<div id="bookOut"></div>';
  $('bookMake').onclick = () => makePhotoBook();
}
async function makePhotoBook(){
  const from = $('bookFrom').value || '';
  const to = $('bookTo').value || '';
  const list = S.entries.filter(e => (!from || (e.date || '') >= from) && (!to || (e.date || '') <= to)).slice().reverse();
  if(!list.length){ showToast('この期間の日記がないよ'); return; }
  const canvas = document.createElement('canvas');
  canvas.width = 1080; canvas.height = 1600;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f4efe6'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#3b2a24'; ctx.font = '700 48px sans-serif';
  ctx.fillText('film', 64, 90);
  ctx.font = '28px sans-serif';
  ctx.fillText((from || '') + ' 〜 ' + (to || ''), 64, 140);
  let y = 180;
  for(const e of list.slice(0, 8)){
    if(y > 1480) break;
    ctx.font = '700 30px sans-serif';
    ctx.fillText(((e.date || '') + '  ' + (e.title || '')).slice(0, 28), 64, y);
    y += 40;
    ctx.font = '26px sans-serif';
    const line = String(e.body || '').replace(/\s+/g, ' ').slice(0, 36);
    if(line){ ctx.fillText(line, 64, y); y += 36; }
    const pid = (e.photos || [])[0];
    if(pid){
      const meta = await getMediaMeta(pid);
      if(meta && meta.thumb){
        const img = await loadBookImage(meta.thumb);
        if(img){ ctx.drawImage(img, 64, y, 220, 220); y += 236; }
      }
    }
    y += 16;
  }
  const url = canvas.toDataURL('image/png');
  const out = $('bookOut');
  if(out) out.innerHTML = '<img class="play-photo" src="' + url + '" alt="フォトブック"><a class="primary play-download" download="film-photobook.png" href="' + url + '">保存する</a>';
}
function loadBookImage(src){
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}
function wireRoomPlayUi(){
  const sheetClose = () => closeRoomSheet();
  const backdrop = $('roomSheetBackdrop'); if(backdrop) backdrop.onclick = sheetClose;
  const closeBtn = $('roomSheetClose'); if(closeBtn) closeBtn.onclick = sheetClose;
  const createBtn = $('roomSheetCreate'); if(createBtn) createBtn.onclick = () => { closeRoomSheet(); showRoomTypePick(t => createRoomFromSettings(t).catch(() => showToast('作れませんでした'))); };
  const joinBtn = $('roomSheetJoin'); if(joinBtn) joinBtn.onclick = async () => {
    closeRoomSheet();
    const code = prompt('部屋コードを入れてね');
    if(!code) return;
    if(localPreview){ showToast('プレビューでは参加できないよ'); return; }
    const ok = await joinRoom(code);
    if(ok) switchPage('home');
  };
  document.querySelectorAll('[data-play]').forEach(b => b.onclick = () => openPlay(b.dataset.play));
  const back = $('playBack'); if(back) back.onclick = closePlay;
  const file = $('playPhotoFile');
  if(file) file.onchange = async () => {
    const f = file.files && file.files[0];
    file.value = '';
    if(!f || !playPhotoTarget) return;
    try{
      const pid = await uploadPhoto(f);
      const cb = playPhotoTarget; playPhotoTarget = null;
      await cb(pid);
    }catch(e){ showToast('写真を入れられなかったよ'); }
  };
}

function localPreviewType(){
  try{
    const h = location.hostname;
    if(h !== 'localhost' && h !== '127.0.0.1') return '';
    const t = new URLSearchParams(location.search).get('preview') || '';
    return ROOM_TYPES[t] ? t : '';
  }catch(e){ return ''; }
}
function startLocalPreview(type){
  localPreview = true;
  const now = Date.now();
  S.uid = 'preview-me';
  S.email = 'preview@local';
  S.name = 'みお';
  S.theme = 'pastel';
  S.room = 'preview';
  S.roomType = type;
  S.anniversary = '2024-12-15';
  S.coins = 1200;
  const previewThumb = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#f7c6d4"/><circle cx="40" cy="34" r="14" fill="#fff4d8"/><rect x="18" y="52" width="44" height="16" rx="8" fill="#8dcc6a"/></svg>');
  const yday = new Date(); yday.setDate(yday.getDate() - 1);
  const yday2 = new Date(); yday2.setDate(yday2.getDate() - 3);
  S.entries = [
    {id: 'preview-e1', date: todayKey(), title: '公園をさんぽした', body: '風が気持ちよかった。', mood: '😊', tags: [], photos: [], by: 'preview-me', authorName: 'みお', createdAt: Date.now()},
    {id: 'preview-e2', date: dateStrOf(yday), title: 'おいしいパン', body: '駅前で見つけたよ。', mood: '🥰', tags: [], photos: ['preview-photo'], previewThumb: previewThumb, by: 'preview-a', authorName: type === 'lover' ? 'はな' : 'たろう', createdAt: Date.now() - 86400000},
    {id: 'preview-e3', date: dateStrOf(yday2), title: '', body: '夜ごはんを一緒に作った。', mood: '😌', tags: [], photos: [], by: 'preview-me', authorName: 'みお', createdAt: Date.now() - 3 * 86400000}
  ];
  S.qPacks = {};
  const mcIdx = DAILY_QUESTIONS.indexOf('今日の気分に近いのはどれ？');
  S.qState = {idx: mcIdx >= 0 ? mcIdx : 0, started: todayKey(), answers: {}, n: 5, history: [
    {n: 1, text: '休みの日は家でまったり派？外で遊ぶ派？', date: '2026-12-18', answers: {'preview-me': {text: '家でまったり', mood: '😊'}, 'preview-a': {text: '外で遊ぶ', mood: '🥰'}}},
    {n: 2, text: '最近の小さな幸せは？', date: '2026-12-19', answers: {'preview-me': {text: 'あったかいお茶', mood: '😌'}, 'preview-a': {text: '帰り道の夕焼け', mood: '😊'}}},
    {n: 3, text: '好きな動物は？', date: '2026-12-20', answers: {'preview-me': {text: 'うさぎ', mood: '🥰'}, 'preview-a': {text: 'ねこ', mood: '😆'}}},
    {n: 4, text: '朝ごはんはパン派？ごはん派？', date: '2026-12-21', answers: {'preview-me': {text: 'パン派', mood: '😊'}, 'preview-a': {text: 'ごはん派', mood: '😴'}}}
  ]};
  S.homeNotes = {'preview-a': {text: '今日の質問、あとで答えるね', name: type === 'lover' ? 'はな' : 'たろう', ts: Date.now() - 3600000}};
  S.qNudge = null;
  mediaMetaCache['preview-photo'] = {thumb: previewThumb};
  S.loginBonus = {week: bonusWeekKey(), days: [(new Date().getDay() + 6) % 7]};
  const members = {'preview-me': {name: 'みお', email: S.email, lastSeen: now}};
  if(type === 'group'){
    members['preview-a'] = {name: 'たろう', lastSeen: now - 1000};
    members['preview-b'] = {name: 'はな', lastSeen: now - 2000};
  }else{
    members['preview-a'] = {name: type === 'lover' ? 'はな' : 'たろう', lastSeen: now - 1000};
  }
  S.members = members;
  const play = emptyRoomPlay();
  play.relay.pages = [{uid: 'preview-a', name: type === 'lover' ? 'はな' : 'たろう', text: 'きょうは公園をさんぽしたよ。', ts: now - 3600000}];
  play.wishes = {w1: {text: '海を見にいく', by: 'preview-me', name: 'みお', done: false, ts: now}};
  play.capsules = {c1: {from: 'preview-me', name: 'みお', text: 'あけたら思い出してね', photo: '', openOn: '2027-01-01', createdAt: now}};
  S.roomPlay = play;
  previewRoomStore = {
    preview: {roomType: type, roomName: '', members: members, entries: S.entries.slice(), roomPlay: play, qState: S.qState},
    preview2: {roomType: 'family', roomName: 'かぞく', members: {'preview-me': {name: 'みお', lastSeen: now}, 'preview-f': {name: 'ママ', lastSeen: now}}, entries: [{id: 'preview-f1', date: todayKey(), title: 'ごはん', body: 'みんなで食べた。', mood: '😊', tags: [], photos: [], by: 'preview-f', authorName: 'ママ', createdAt: now}], roomPlay: emptyRoomPlay()}
  };
  myRooms = [
    {code: 'preview', owner: S.uid, members: members, createdAt: now, updatedAt: now, lastMsg: null, lastRead: {}, type: '', roomType: type, roomName: '', dailyQ: null},
    {code: 'preview2', owner: S.uid, members: previewRoomStore.preview2.members, createdAt: now - 1000, updatedAt: now - 1000, lastMsg: null, lastRead: {}, type: '', roomType: 'family', roomName: 'かぞく', dailyQ: null}
  ];
  applyTheme();
  showView('main');
  renderAll();
  renderRoomSettings();
  renderHomeRooms();
  renderHomeDaily();
  renderHomeNotes();
  renderQuestionsPage();
  renderCoinCard();
  applyRoomWording();
  switchPage('home');
}
document.addEventListener('DOMContentLoaded', init);
