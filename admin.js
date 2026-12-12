'use strict';
/* film 管理画面 */
const ADMIN_EMAIL = 'r3815027@gmail.com';
const PUSH_WORKER_URL = 'https://eternity-push.eternity-73a2e8d5.workers.dev';
const firebaseConfig = {apiKey: "AIzaSyCfqydG9N6dbmB9mz32TJCeTmrqdr1nb-8", authDomain: "futari-infinity.firebaseapp.com", projectId: "futari-infinity", storageBucket: "futari-infinity.firebasestorage.app", messagingSenderId: "1043800474616", appId: "1:1043800474616:web:e9d37610254433acba4c0d"};
const $ = id => document.getElementById(id);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtTime = ts => { if(!ts) return '—'; const d = new Date(ts); return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
const fmtRel = ts => { if(!ts) return '—'; const m = Math.floor((Date.now() - ts) / 60000); if(m < 1) return 'たった今'; if(m < 60) return m + '分前'; const h = Math.floor(m / 60); if(h < 24) return h + '時間前'; return Math.floor(h / 24) + '日前'; };
const accessBadge = ts => { if(!ts) return ''; const m = (Date.now() - ts) / 60000; return m <= 5 ? ' 🟢' : (m <= 1440 ? ' 🟡' : ''); };
let toastTimer = null;
function showToast(msg){ const t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.add('hidden'), 2600); }

let auth = null, db = null;
try{ if(firebase.apps.length === 0) firebase.initializeApp(firebaseConfig); auth = firebase.auth(); db = firebase.firestore(); }catch(e){ console.warn(e); }

let roomsData = []; // [{code, data}]
let inquiriesData = [];
let roomEntries = {}; // code -> entries[]
let bans = {uids: [], rooms: [], uidUntil: {}};
let maint = {maintenance: false, message: ''};
let evCfg = {events: [], hiddenEvents: []};
let currentRoom = null;

auth.onAuthStateChanged(async user => {
  if(user && (user.email || '').toLowerCase() === ADMIN_EMAIL){
    $('loginView').classList.add('hidden');
    $('mainView').classList.remove('hidden');
    $('adminEmail').textContent = user.email;
    await loadAll();
  }else{
    if(user){ try{ await auth.signOut(); }catch(e){} $('loginMsg').textContent = '管理者アカウントでログインしてください'; }
    $('loginView').classList.remove('hidden');
    $('mainView').classList.add('hidden');
  }
});
$('loginBtn').onclick = async () => { try{ await auth.signInWithPopup(new firebase.auth.GoogleAuthProvider()); }catch(e){ $('loginMsg').textContent = 'ログインできませんでした（' + ((e && e.code) || 'error') + '）'; } };
$('logoutBtn').onclick = () => auth.signOut();
document.querySelectorAll('.nav button').forEach(b => b.onclick = () => {
  document.querySelectorAll('.nav button').forEach(x => x.classList.toggle('active', x === b));
  document.querySelectorAll('.admin-sec').forEach(s => s.classList.toggle('hidden', s.id !== 'sec-' + b.dataset.sec));
  if(b.dataset.sec === 'rooms') renderRooms();
  if(b.dataset.sec === 'users') renderUsers();
  if(b.dataset.sec === 'inquiry') renderInquiries();
});

async function loadAll(){
  try{
    const snap = await db.collection('diaryrooms').get();
    roomsData = snap.docs.map(d => ({code: d.id, data: d.data() || {}}));
    roomEntries = {};
    for(const r of roomsData){
      try{
        const es = await db.collection('diaryrooms').doc(r.code).collection('entries').orderBy('date', 'desc').get();
        roomEntries[r.code] = es.docs.map(d => Object.assign({id: d.id}, d.data()));
      }catch(e){ roomEntries[r.code] = []; }
    }
  }catch(e){ console.warn('rooms load failed', e); roomsData = []; }
  try{
    const bs = await db.collection('config').doc('diaryBans').get();
    const bd = bs.exists ? (bs.data() || {}) : {};
    bans = {uids: Array.isArray(bd.uids) ? bd.uids : [], rooms: Array.isArray(bd.rooms) ? bd.rooms : [], uidUntil: (bd.uidUntil && typeof bd.uidUntil === 'object' && !Array.isArray(bd.uidUntil)) ? bd.uidUntil : {}};
  }catch(e){ console.warn('bans load failed', e); }
  try{
    const ms = await db.collection('config').doc('diary').get();
    maint = ms.exists ? (ms.data() || {maintenance: false, message: ''}) : {maintenance: false, message: ''};
    const md = ms.exists ? (ms.data() || {}) : {};
    evCfg = {events: Array.isArray(md.events) ? md.events : [], hiddenEvents: Array.isArray(md.hiddenEvents) ? md.hiddenEvents : []};
  }catch(e){ console.warn('maint load failed', e); }
  try{
    const iq = await db.collection('inquiries').orderBy('ts', 'desc').limit(100).get();
    inquiriesData = iq.docs.map(d => Object.assign({id: d.id}, d.data()));
  }catch(e){ console.warn('inquiries load failed', e); inquiriesData = []; }
  renderDash(); renderRooms(); renderUsers(); renderBans(); renderMaint(); renderEvents(); renderInquiries();
}
document.querySelectorAll('[data-atheme]').forEach(b => b.onclick = () => {
  document.documentElement.dataset.theme = b.dataset.atheme;
  try{ localStorage.setItem('admin_theme', b.dataset.atheme); }catch(e){}
});
$('reloadBtn').onclick = loadAll;

function memberNames(d){
  const ms = (d && d.members && typeof d.members === 'object') ? d.members : {};
  const seen = new Map();
  Object.values(ms).forEach(m => { if(m && m.email){ const prev = seen.get(m.email); if(!prev || (m.lastSeen || 0) > (prev.lastSeen || 0)) seen.set(m.email, m); } });
  return [...seen.values()].map(m => m.name || '（名前なし）');
}
function renderDash(){
  const users = new Set(); let entries = 0, photos = 0, last7 = 0;
  const weekAgo = Date.now() - 7 * 24 * 3600 * 1000;
  const activeRooms = roomsData.filter(r => !r.data.deletedAt);
  const deletedCount = roomsData.length - activeRooms.length;
  activeRooms.forEach(r => {
    Object.keys(r.data.members || {}).forEach(k => users.add(k));
    (roomEntries[r.code] || []).forEach(e => {
      entries++;
      photos += (e.photos || []).length;
      if((e.createdAt || 0) >= weekAgo) last7++;
    });
  });
  $('dashStats').innerHTML =
    '<span class="stat">部屋 <b>' + activeRooms.length + '</b></span>' +
    (deletedCount ? '<span class="stat">削除済み <b>' + deletedCount + '</b></span>' : '') +
    '<span class="stat">ユーザー <b>' + users.size + '</b></span>' +
    '<span class="stat">日記 <b>' + entries + '</b></span>' +
    '<span class="stat">写真 <b>' + photos + '</b></span>' +
    '<span class="stat">直近7日の日記 <b>' + last7 + '</b></span>';
}

/* ---------- 部屋 ---------- */
function renderRooms(){
  const q = ($('roomSearch').value || '').toLowerCase();
  const el = $('roomList');
  const list = roomsData.filter(r => {
    if(r.data.deletedAt) return false;
    if(!q) return true;
    const names = memberNames(r.data).join(' ');
    const emails = Object.values(r.data.members || {}).map(m => (m && m.email) || '').join(' ');
    return r.code.includes(q) || names.toLowerCase().includes(q) || emails.toLowerCase().includes(q);
  });
  el.innerHTML = list.length ? list.map(r => {
    const names = memberNames(r.data);
    const label = names.length ? names.join('＆') : '（メンバーなし）';
    const ents = roomEntries[r.code] || [];
    const photoCount = ents.reduce((a, e) => a + (e.photos || []).length, 0);
    return '<div class="item">🏠 <b>' + esc(label) + '</b>　部屋コード：' + esc(r.code.toUpperCase()) +
      '<br><span class="muted">日記 ' + ents.length + '件 ／ 写真 ' + photoCount + '枚 ／ 最終更新：' + esc(fmtRel(r.data.updatedAt)) + '</span>' +
      '<br><button class="small secondary" data-room="' + esc(r.code) + '">内容を見る</button>' +
      '<button class="small danger" data-room-del="' + esc(r.code) + '">削除</button></div>';
  }).join('') : '<p class="muted">部屋がありません</p>';
  el.querySelectorAll('[data-room]').forEach(b => b.onclick = () => openRoom(b.dataset.room));
  el.querySelectorAll('[data-room-del]').forEach(b => b.onclick = () => deleteRoomCompletely(b.dataset.roomDel));
  renderDeletedRooms();
}
function renderDeletedRooms(){
  const el = $('deletedRoomList'); if(!el) return;
  const list = roomsData.filter(r => r.data.deletedAt).sort((x, y) => (y.data.deletedAt || 0) - (x.data.deletedAt || 0));
  el.innerHTML = list.length ? list.map(r => {
    const names = memberNames(r.data);
    const label = names.length ? names.join('＆') : '（メンバーなし）';
    const ents = roomEntries[r.code] || [];
    const photoCount = ents.reduce((acc, e) => acc + (e.photos || []).length, 0);
    const remainMs = r.data.deletedAt + 7 * 24 * 3600 * 1000 - Date.now();
    const remainDays = Math.ceil(remainMs / (24 * 3600 * 1000));
    const expired = remainMs <= 0;
    return '<div class="item">🗑 <b>' + esc(label) + '</b>　部屋コード：' + esc(r.code.toUpperCase()) +
      '<br><span class="muted">日記 ' + ents.length + '件 ／ 写真 ' + photoCount + '枚 ／ 削除：' + esc(new Date(r.data.deletedAt).toLocaleString('ja-JP')) +
      (expired ? ' ／ <b>7日経過（復元不可）</b>' : ' ／ 復元期限まであと' + remainDays + '日') + '</span>' +
      '<br>' + (expired ? '' : '<button class="small secondary" data-room-restore="' + esc(r.code) + '">復元する</button>') +
      '<button class="small danger" data-room-del="' + esc(r.code) + '">完全削除</button></div>';
  }).join('') : '<p class="muted">削除された部屋はありません</p>';
  el.querySelectorAll('[data-room-restore]').forEach(b => b.onclick = () => restoreRoom(b.dataset.roomRestore));
  el.querySelectorAll('[data-room-del]').forEach(b => b.onclick = () => deleteRoomCompletely(b.dataset.roomDel));
}
async function restoreRoom(code){
  if(!confirm('部屋「' + code.toUpperCase() + '」を復元しますか？\nメンバーがまた使えるようになります。')) return;
  try{
    const del = firebase.firestore.FieldValue.delete();
    await db.collection('diaryrooms').doc(code).update({deletedAt: del, deletedBy: del, updatedAt: Date.now()});
    const r = roomsData.find(x => x.code === code);
    if(r){ delete r.data.deletedAt; delete r.data.deletedBy; }
    renderRooms(); renderDash(); renderUsers();
    showToast('部屋を復元しました');
  }catch(e){ console.warn('restore room failed', e); showToast('復元できませんでした（' + ((e && e.code) || 'error') + '）'); }
}
$('roomSearch').addEventListener('input', renderRooms);

async function openRoom(code){
  currentRoom = code;
  $('detailCode').textContent = code.toUpperCase();
  $('roomSummary').innerHTML = '<p class="muted">読み込み中…</p>';
  $('roomDetailCard').classList.remove('hidden');
  const r = roomsData.find(x => x.code === code);
  if(!r){ $('roomSummary').innerHTML = '<p class="muted">この部屋はもうありません</p>'; return; }
  const d = r.data;
  const members = (d.members && typeof d.members === 'object') ? d.members : {};
  const memberNames = Object.keys(members).map(k => (members[k] || {}).name || '（名前なし）');
  const memberList = Object.keys(members).map(k => {
    const m = members[k] || {};
    return '<div class="item">👤 ' + esc(m.name || '（名前なし）') + '　' + esc(m.email || '（メール不明）') + accessBadge(m.lastSeen) + '（最終アクセス：' + esc(fmtRel(m.lastSeen)) + '）' + tempBanButtonsHtml(k, m.name) +
      '<br><button class="small danger" data-kick="' + esc(k) + '" data-name="' + esc(m.name || '') + '">この部屋から' + esc(m.name || 'この人') + 'を追放</button></div>';
  });
  $('roomSummary').innerHTML = (memberList.length ? '<div class="item"><b>' + memberNames.map(esc).join(' & ') + '</b></div>' + memberList.join('') : '<p class="muted">メンバー情報なし</p>') +
    '<p class="muted">最終更新：' + esc(fmtTime(d.updatedAt)) + '</p>';
  wireTempBanButtons($('roomSummary'));
  $('roomSummary').querySelectorAll('[data-kick]').forEach(b => b.onclick = () => kickMemberAdmin(code, b.dataset.kick, b.dataset.name));
  // 日記一覧
  const ents = roomEntries[code] || [];
  const mv = $('roomMessages');
  mv.innerHTML = ents.length ? ents.map(e => '<div class="msg-line"><span class="muted">' + esc(e.date || '') + '</span> <b>' + esc(e.authorName || '') + '</b>' + (e.mood ? ' ' + esc(e.mood) : '') + (e.hidden ? ' <span class="pill">非表示中</span>' : '') +
    '<br>' + (e.title ? '<b>' + esc(e.title) + '</b><br>' : '') + esc((e.body || '').slice(0, 140)) +
    '<br><span class="muted">📷 ' + (e.photos || []).length + '枚' + ((e.tags && e.tags.length) ? ' ・ #' + e.tags.map(esc).join(' #') : '') + '</span>' +
    '<br><button class="small secondary" data-entry-hide="' + esc(e.id) + '" data-entry-hidden="' + (e.hidden ? '1' : '') + '">' + (e.hidden ? '表示に戻す' : '非表示にする') + '</button>' +
    '<button class="small danger" data-entry-del="' + esc(e.id) + '">削除</button></div>').join('') : '<p class="muted">日記はまだありません</p>';
  mv.querySelectorAll('[data-entry-hide]').forEach(b => b.onclick = () => toggleEntryHidden(code, b.dataset.entryHide, !!b.dataset.entryHidden));
  mv.querySelectorAll('[data-entry-del]').forEach(b => b.onclick = () => deleteEntryAdmin(code, b.dataset.entryDel));
}
async function kickMemberAdmin(code, uid, name){
  const label = name || 'この人';
  if(!confirm(label + ' をこの部屋から追放しますか？\n追放すると、この部屋のメンバーではなくなります。')) return;
  if(!confirm('本当に追放しますか？')) return;
  try{
    const r = roomsData.find(x => x.code === code); if(!r) return;
    const d = r.data || {};
    const del = firebase.firestore.FieldValue.delete();
    const upd = {updatedAt: Date.now()};
    ['members', 'pushSubs', 'lastRead', 'typing', 'reminders'].forEach(k => { upd[k + '.' + uid] = del; });
    await db.collection('diaryrooms').doc(code).update(upd);
    const prune = obj => { const o = Object.assign({}, obj || {}); delete o[uid]; return o; };
    r.data = Object.assign({}, d, {members: prune(d.members), pushSubs: prune(d.pushSubs), lastRead: prune(d.lastRead), typing: prune(d.typing), reminders: prune(d.reminders)});
    openRoom(code); renderRooms();
    showToast(label + 'を追放しました');
  }catch(e){ showToast('追放できませんでした（' + ((e && e.code) || 'error') + '）'); }
}

async function toggleEntryHidden(code, entryId, currentlyHidden){
  try{
    await db.collection('diaryrooms').doc(code).collection('entries').doc(entryId).set({hidden: !currentlyHidden}, {merge: true});
    const e = (roomEntries[code] || []).find(x => x.id === entryId);
    if(e) e.hidden = !currentlyHidden;
    openRoom(code);
    showToast(currentlyHidden ? '表示に戻しました' : '非表示にしました');
  }catch(e){ showToast('切り替えできませんでした（' + ((e && e.code) || 'error') + '）'); }
}
async function deleteEntryAdmin(code, entryId){
  const e = (roomEntries[code] || []).find(x => x.id === entryId);
  if(!e) return;
  if(!confirm('この日記を削除しますか？\n写真も一緒に消えます。元に戻せません。')) return;
  try{
    await db.collection('diaryrooms').doc(code).collection('entries').doc(entryId).delete();
    for(const pid of (e.photos || [])){
      try{
        const ref = db.collection('diaryrooms').doc(code).collection('media').doc(pid);
        const chunks = await ref.collection('chunks').get();
        for(const ch of chunks.docs) await ch.ref.delete();
        await ref.delete();
      }catch(err){ /* skip */ }
    }
    roomEntries[code] = (roomEntries[code] || []).filter(x => x.id !== entryId);
    openRoom(code); renderRooms(); renderDash();
    showToast('日記を削除しました');
  }catch(e){ showToast('削除できませんでした（' + ((e && e.code) || 'error') + '）'); }
}
$('closeDetail').onclick = () => { currentRoom = null; $('roomDetailCard').classList.add('hidden'); };
$('deleteRoomBtn').onclick = () => { if(currentRoom) deleteRoomCompletely(currentRoom); };
$('deleteAllMessagesBtn').onclick = () => { if(currentRoom) deleteAllMessagesAdmin(currentRoom); };
$('deleteAllEntriesBtn').onclick = () => { if(currentRoom) deleteAllEntriesAdmin(currentRoom); };

async function deleteAllMessagesAdmin(code){
  if(!confirm('この部屋のチャットメッセージをすべて削除しますか？\n元に戻せません。')) return;
  if(!confirm('本当に全削除しますか？')) return;
  try{
    const snap = await db.collection('diaryrooms').doc(code).collection('messages').get();
    for(const d of snap.docs) await d.ref.delete();
    showToast('メッセージを全削除しました（' + snap.size + '件）');
  }catch(e){ showToast('削除できませんでした（' + ((e && e.code) || 'error') + '）'); }
}
async function deleteAllEntriesAdmin(code){
  if(!confirm('この部屋の日記をすべて削除しますか？\n写真も一緒に消えます。元に戻せません。')) return;
  if(!confirm('本当に全削除しますか？')) return;
  try{
    const ref = db.collection('diaryrooms').doc(code);
    const snap = await ref.collection('entries').get();
    const photoIds = new Set();
    snap.docs.forEach(d => ((d.data().photos || [])).forEach(p => photoIds.add(p)));
    for(const d of snap.docs) await d.ref.delete();
    for(const pid of photoIds){
      try{
        const mref = ref.collection('media').doc(pid);
        const chunks = await mref.collection('chunks').get();
        for(const ch of chunks.docs) await ch.ref.delete();
        await mref.delete();
      }catch(err){ /* skip */ }
    }
    roomEntries[code] = [];
    openRoom(code); renderRooms(); renderDash();
    showToast('日記を全削除しました（' + snap.size + '件）');
  }catch(e){ showToast('削除できませんでした（' + ((e && e.code) || 'error') + '）'); }
}

async function deleteRoomCompletely(code){
  if(!confirm('部屋「' + code.toUpperCase() + '」を削除しますか？\n日記・写真がすべて消えます。')) return;
  if(!confirm('本当に削除しますか？元に戻せません。')) return;
  try{
    const ref = db.collection('diaryrooms').doc(code);
    const ents = await ref.collection('entries').get();
    for(const ed of ents.docs) await ed.ref.delete();
    const msgs = await ref.collection('messages').get();
    for(const md2 of msgs.docs) await md2.ref.delete();
    const media = await ref.collection('media').get();
    for(const md of media.docs){
      const chunks = await md.ref.collection('chunks').get();
      for(const ch of chunks.docs) await ch.ref.delete();
      await md.ref.delete();
    }
    await ref.delete();
    roomsData = roomsData.filter(r => r.code !== code);
    if(currentRoom === code){ currentRoom = null; $('roomDetailCard').classList.add('hidden'); }
    renderRooms(); renderDash(); renderUsers();
    showToast('部屋を削除しました');
  }catch(e){ console.warn('delete room failed', e); showToast('削除できませんでした（' + ((e && e.code) || 'error') + '）'); }
}

/* ---------- BAN（一時BAN含む） ---------- */
async function saveBans(msg){
  try{
    await db.collection('config').doc('diaryBans').set({uids: bans.uids, rooms: bans.rooms, uidUntil: bans.uidUntil || {}});
    renderBans(); renderUsers();
    showToast(msg || '保存しました');
  }catch(e){ console.warn('bans save failed', e); showToast('保存できませんでした（' + ((e && e.code) || 'error') + '）'); }
}
function tempBanRemain(uid){ const until = (bans.uidUntil || {})[uid] || 0; const ms = until - Date.now(); return ms > 0 ? ms : 0; }
function fmtRemain(ms){ const min = Math.ceil(ms / 60000); if(min < 60) return 'あと' + min + '分'; const hh = Math.floor(min / 60); if(hh < 24) return 'あと' + hh + '時間' + (min % 60 ? ' ' + (min % 60) + '分' : ''); return 'あと' + Math.floor(hh / 24) + '日'; }
async function tempBanUid(uid, name, hours){
  if(!uid) return;
  const label = name ? '「' + name + '」さん' : 'このユーザー';
  if(!confirm(label + ' を ' + hours + '時間の一時BANにしますか？\n期限が来ると自動で使えるようになります。')) return;
  if(!bans.uidUntil) bans.uidUntil = {};
  bans.uidUntil[uid] = Date.now() + hours * 3600 * 1000;
  await saveBans('一時BANにしました（' + hours + '時間）');
}
async function liftTempBan(uid){ if(!bans.uidUntil) return; delete bans.uidUntil[uid]; await saveBans('一時BANを解除しました'); }
function tempBanButtonsHtml(uid, name){
  const remain = tempBanRemain(uid);
  if(remain > 0) return ' <span class="pill">一時BAN中（' + esc(fmtRemain(remain)) + '）</span><br><button class="small secondary" data-temp-lift="' + esc(uid) + '">一時BANを解除する</button>';
  return '<br><button class="small secondary" data-temp-ban="' + esc(uid) + '" data-temp-name="' + esc(name || '') + '" data-temp-hours="1">一時BAN 1時間</button>' +
    '<button class="small secondary" data-temp-ban="' + esc(uid) + '" data-temp-name="' + esc(name || '') + '" data-temp-hours="24">一時BAN 24時間</button>';
}
function wireTempBanButtons(root){
  if(!root) return;
  root.querySelectorAll('[data-temp-ban]').forEach(b => b.onclick = () => tempBanUid(b.dataset.tempBan, b.dataset.tempName || '', parseInt(b.dataset.tempHours || '24', 10)));
  root.querySelectorAll('[data-temp-lift]').forEach(b => b.onclick = () => liftTempBan(b.dataset.tempLift));
}
async function toggleBanUid(uidKey){
  const i = bans.uids.indexOf(uidKey);
  if(i >= 0){ bans.uids.splice(i, 1); await saveBans('BANを解除しました'); }
  else{
    if(!confirm('このユーザーをBANしますか？\nアプリを使えなくなります。')) return;
    bans.uids.push(uidKey); await saveBans('BANしました');
  }
}
function renderInquiries(){
  const el = $('inquiryList'); if(!el) return;
  el.innerHTML = inquiriesData.length ? inquiriesData.map(q =>
    '<div class="item">📩 <b>' + esc(q.name || '（名前なし）') + '</b>　<span class="muted">' + esc(q.email || '') + ' ／ ' + esc(new Date(q.ts || 0).toLocaleString('ja-JP')) + '</span>' +
    (q.status === 'done' ? ' <span class="pill">対応済み</span>' : ' <span class="pill">未対応</span>') +
    '<br>' + esc(q.text || '').replace(/\n/g, '<br>') +
    '<br>' + (q.status === 'done' ? '' : '<button class="small secondary" data-inq-done="' + esc(q.id) + '">対応済みにする</button>') +
    '<button class="small danger" data-inq-del="' + esc(q.id) + '">削除</button></div>'
  ).join('') : '<p class="muted">問い合わせはありません</p>';
  el.querySelectorAll('[data-inq-done]').forEach(b => b.onclick = async () => {
    try{
      await db.collection('inquiries').doc(b.dataset.inqDone).update({status: 'done'});
      const q = inquiriesData.find(x => x.id === b.dataset.inqDone); if(q) q.status = 'done';
      renderInquiries(); showToast('対応済みにしました');
    }catch(e){ showToast('更新できませんでした'); }
  });
  el.querySelectorAll('[data-inq-del]').forEach(b => b.onclick = async () => {
    if(!confirm('この問い合わせを削除しますか？')) return;
    try{
      await db.collection('inquiries').doc(b.dataset.inqDel).delete();
      inquiriesData = inquiriesData.filter(x => x.id !== b.dataset.inqDel);
      renderInquiries(); showToast('削除しました');
    }catch(e){ showToast('削除できませんでした'); }
  });
}
function renderBans(){
  const el = $('banList');
  const items = [];
  bans.uids.forEach(u => items.push('<div class="item">ユーザー <span class="pill">BAN中</span><br><span class="muted">' + esc(u) + '</span><br><button class="small secondary" data-unban="' + esc(u) + '">BANを解除する</button></div>'));
  Object.keys(bans.uidUntil || {}).forEach(u => { const r = tempBanRemain(u); if(r > 0) items.push('<div class="item">ユーザー <span class="pill">一時BAN中（' + esc(fmtRemain(r)) + '）</span><br><span class="muted">' + esc(u) + '</span><br><button class="small secondary" data-temp-lift="' + esc(u) + '">一時BANを解除する</button></div>'); });
  bans.rooms.forEach(c => items.push('<div class="item">部屋 ' + esc(String(c).toUpperCase()) + ' <span class="pill">部屋BAN中</span></div>'));
  el.innerHTML = items.length ? items.join('') : '<p class="muted">BAN中のユーザー・部屋はありません</p>';
  el.querySelectorAll('[data-unban]').forEach(b => b.onclick = () => toggleBanUid(b.dataset.unban));
  wireTempBanButtons(el);
}

/* ---------- ユーザー管理 ---------- */
function collectUsers(){
  const map = new Map();
  roomsData.forEach(r => {
    const members = (r.data && r.data.members && typeof r.data.members === 'object') ? r.data.members : {};
    Object.keys(members).forEach(uid => {
      const m = members[uid] || {};
      const cur = map.get(uid) || {uid, name: '', email: '', lastSeen: 0, rooms: [], msgCount: 0};
      if((m.lastSeen || 0) >= (cur.lastSeen || 0)){ cur.name = m.name || cur.name; cur.email = m.email || cur.email; cur.lastSeen = m.lastSeen || 0; }
      if(!cur.rooms.includes(r.code)) cur.rooms.push(r.code);
      cur.msgCount += (roomEntries[r.code] || []).filter(x => x && x.by === uid).length;
      map.set(uid, cur);
    });
  });
  return [...map.values()].sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));
}
function renderUsers(){
  const q = ($('userSearch').value || '').toLowerCase();
  const el = $('userList');
  const users = collectUsers().filter(u => !q || (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q) || u.rooms.join(' ').includes(q));
  el.innerHTML = users.length ? users.map(u => {
    const banned = bans.uids.includes(u.uid);
    return '<div class="item">👤 <b>' + esc(u.name || '（名前なし）') + '</b>　' + esc(u.email || '（メール不明）') + accessBadge(u.lastSeen) +
      (banned ? ' <span class="pill">BAN中</span>' : '') +
      '<br><span class="muted">部屋：' + u.rooms.map(c => esc(c.toUpperCase())).join('、') + ' ／ 日記 ' + u.msgCount + '件 ／ 最終アクセス：' + esc(fmtRel(u.lastSeen)) + '<br>uid: ' + esc(u.uid) + '</span>' +
      '<br><button class="small secondary" data-reset-email="' + esc(u.email || '') + '">リセットメールを送る</button>' +
      '<button class="small ' + (banned ? 'secondary' : 'danger') + '" data-ban-uid="' + esc(u.uid) + '">' + (banned ? 'BANを解除する' : 'このユーザーをBANする') + '</button>' +
      '<button class="small danger" data-user-del="' + esc(u.uid) + '" data-user-name="' + esc(u.name || '') + '">記録を削除</button>' +
      tempBanButtonsHtml(u.uid, u.name) + '</div>';
  }).join('') : '<p class="muted">ユーザーがいません</p>';
  el.querySelectorAll('[data-ban-uid]').forEach(b => b.onclick = () => toggleBanUid(b.dataset.banUid));
  el.querySelectorAll('[data-reset-email]').forEach(b => b.onclick = () => sendResetMail(b.dataset.resetEmail));
  el.querySelectorAll('[data-user-del]').forEach(b => b.onclick = () => deleteUserRecord(b.dataset.userDel, b.dataset.userName));
  wireTempBanButtons(el);
}
$('userSearch').addEventListener('input', renderUsers);
async function sendResetMail(email){
  if(!email){ showToast('メールアドレスが分かりません'); return; }
  if(!confirm(email + ' にパスワード再設定メールを送りますか？')) return;
  try{ await auth.sendPasswordResetEmail(email); showToast('再設定メールを送りました'); }
  catch(e){ showToast('送れませんでした（' + ((e && e.code) || 'error') + '）'); }
}
async function deleteUserRecord(uid, name){
  const label = name ? '「' + name + '」さん' : 'このユーザー';
  if(!confirm(label + ' のアカウント情報を全て削除しますか？\n・プロフィール（名前・アイコン・誕生日・テーマ・背景）\n・全ての部屋のメンバー情報・通知登録・既読など\n削除後、本人が同じメールアドレスでログインすると、最初から作り直しになります。\n※ログイン用のアカウント自体は消えません（Firebaseコンソールで削除できます）。')) return;
  if(!confirm('本当に削除しますか？')) return;
  try{
    const del = firebase.firestore.FieldValue.delete();
    for(const r of roomsData){
      const d = r.data; const upd = {};
      ['members', 'pushSubs', 'lastRead', 'typing', 'reminders'].forEach(k => { if(d[k] && d[k][uid]) upd[k + '.' + uid] = del; });
      if(Object.keys(upd).length) await db.collection('diaryrooms').doc(r.code).update(upd);
    }
    await db.collection('users').doc(uid).set({wiped: true, wipedAt: Date.now()});
    if(bans.uids.includes(uid)){ bans.uids = bans.uids.filter(x => x !== uid); await saveBans(); }
    renderUsers(); renderRooms(); renderDash();
    showToast('記録を削除しました');
  }catch(e){ console.warn('delete user failed', e); showToast('削除できませんでした（' + ((e && e.code) || 'error') + '）'); }
}

/* ---------- お知らせ送信 ---------- */
$('noticeSend').onclick = async () => {
  const title = '管理者からのお知らせ';
  const body = $('noticeBody').value.trim();
  if(!body){ $('noticeMsg').textContent = '本文を入れてね'; return; }
  const byEndpoint = new Map();
  roomsData.forEach(r => { Object.values(r.data.pushSubs || {}).forEach(sub => { if(sub && sub.endpoint) byEndpoint.set(sub.endpoint, sub); }); });
  const subs = [...byEndpoint.values()];
  if(!subs.length){ $('noticeMsg').textContent = '通知を登録しているユーザーがいません'; return; }
  if(!confirm(subs.length + '件の購読に送信しますか？')) return;
  if(!confirm('本当に送信しますか？')) return;
  let ok = 0, ng = 0;
  const user = auth.currentUser;
  let tok = await user.getIdToken();
  for(const sub of subs){
    try{
      let res = await fetch(PUSH_WORKER_URL + '/notify', {method: 'POST', headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok}, body: JSON.stringify({subscription: sub, title, body})});
      if(res.status === 401){ tok = await user.getIdToken(true); res = await fetch(PUSH_WORKER_URL + '/notify', {method: 'POST', headers: {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + tok}, body: JSON.stringify({subscription: sub, title, body})}); }
      if(res.ok) ok++; else ng++;
    }catch(e){ ng++; }
  }
  $('noticeMsg').textContent = '送信しました（成功 ' + ok + '件 ／ 失敗 ' + ng + '件）';
  showToast('お知らせを送信しました');
};

/* ---------- カレンダーイベント ---------- */
const BUILTIN_EVENTS = [
  ['01-01','🎍','元旦'],['02-03','👹','節分'],['02-11','🇯🇵','建国記念の日'],['02-14','🍫','バレンタインデー'],
  ['02-23','🇯🇵','天皇誕生日'],['03-03','🎎','ひなまつり'],['03-14','🤍','ホワイトデー'],['','🌸','春分の日'],
  ['04-29','🇯🇵','昭和の日'],['05-03','🇯🇵','憲法記念日'],['05-04','🌿','みどりの日'],['05-05','🎏','こどもの日'],
  ['','🇯🇵','成人の日'],['','🇯🇵','海の日'],['07-07','🎋','七夕'],['08-11','⛰','山の日'],
  ['','🇯🇵','敬老の日'],['','🍂','秋分の日'],['','🇯🇵','スポーツの日'],['10-31','🎃','ハロウィン'],
  ['11-03','🇯🇵','文化の日'],['11-15','👘','七五三'],['11-23','🇯🇵','勤労感謝の日'],
  ['12-24','🎄','クリスマスイブ'],['12-25','🎅','クリスマス'],['12-31','🔔','大晦日']
];
async function saveEvCfg(){
  await db.collection('config').doc('diary').set({events: evCfg.events, hiddenEvents: evCfg.hiddenEvents}, {merge: true});
}
function renderEvents(){
  const cl = $('evCustomList'); if(!cl) return;
  if(!evCfg.events.length){ cl.innerHTML = '<p class="muted">独自イベントはまだありません</p>'; }
  else{
    cl.innerHTML = evCfg.events.map(ev =>
      '<div class="room-row"><span>' + esc(ev.icon || '📌') + ' ' + esc(ev.date || '') + ' ' + esc(ev.label || '') + '</span>' +
      '<button class="secondary small" data-ev-del="' + esc(ev.id || '') + '">削除</button></div>'
    ).join('');
    cl.querySelectorAll('[data-ev-del]').forEach(b => b.onclick = async () => {
      if(!confirm('このイベントを削除しますか？')) return;
      evCfg.events = evCfg.events.filter(ev => ev.id !== b.dataset.evDel);
      await saveEvCfg(); renderEvents(); showToast('削除しました');
    });
  }
  const dl = $('evDefaultList'); if(!dl) return;
  dl.innerHTML = BUILTIN_EVENTS.map(b =>
    '<label class="fld" style="display:flex;align-items:center;gap:8px"><input type="checkbox" data-ev-toggle="' + esc(b[2]) + '"' +
    (evCfg.hiddenEvents.indexOf(b[2]) < 0 ? ' checked' : '') + ' style="width:auto"> <span>' + esc(b[1]) + ' ' + esc(b[2]) + (b[0] ? '（' + esc(b[0]) + '）' : '') + '</span></label>'
  ).join('');
  dl.querySelectorAll('[data-ev-toggle]').forEach(cb => cb.onchange = async () => {
    const label = cb.dataset.evToggle;
    if(cb.checked) evCfg.hiddenEvents = evCfg.hiddenEvents.filter(x => x !== label);
    else if(evCfg.hiddenEvents.indexOf(label) < 0) evCfg.hiddenEvents.push(label);
    await saveEvCfg(); showToast('保存しました');
  });
}

/* ---------- メンテナンス ---------- */
function renderMaint(){
  $('maintState').textContent = maint.maintenance ? 'メンテナンス中' : '通常運用中';
  if(document.activeElement !== $('maintMessage')) $('maintMessage').value = maint.message || '';
}
async function setMaint(on){
  try{
    maint = {maintenance: on, message: $('maintMessage').value.trim()};
    await db.collection('config').doc('diary').set(maint, {merge: true});
    renderMaint();
    $('maintMsg').textContent = on ? 'メンテナンスを開始しました' : 'メンテナンスを終了しました';
    showToast($('maintMsg').textContent);
  }catch(e){ $('maintMsg').textContent = '保存できませんでした（' + ((e && e.code) || 'error') + '）'; }
}
$('evAdd').onclick = async () => {
  const date = $('evDate').value.trim();
  const icon = $('evIcon').value.trim() || '📌';
  const label = $('evLabel').value.trim();
  if(!/^\d{2}-\d{2}$/.test(date)){ $('evMsg').textContent = '日付は「12-25」の形式で入れてね'; return; }
  const mm = parseInt(date.slice(0, 2), 10), dd = parseInt(date.slice(3, 5), 10);
  if(mm < 1 || mm > 12 || dd < 1 || dd > 31){ $('evMsg').textContent = '日付が正しくありません'; return; }
  if(!label){ $('evMsg').textContent = '名前を入れてね'; return; }
  evCfg.events.push({id: 'ev' + Date.now(), date: date, icon: icon, label: label});
  await saveEvCfg();
  $('evDate').value = ''; $('evIcon').value = ''; $('evLabel').value = '';
  $('evMsg').textContent = '追加しました';
  renderEvents(); showToast('イベントを追加しました');
};
$('maintOn').onclick = () => { if(confirm('メンテナンスを開始しますか？\n管理者以外のユーザーはアプリを使えなくなります。')) setMaint(true); };
$('maintOff').onclick = () => setMaint(false);

/* ---------- ファイル編集（GitHub） ---------- */
const GH_REPO = {owner: 'ryoya0320', repo: 'genzo'};
const EDITABLE_FILES = ['index.html', 'app.js', 'style.css', 'admin.html', 'admin.js', 'sw.js', 'manifest.webmanifest', 'version.json'];
let currentFile = '', currentSha = '';
function ghToken(){ try{ return localStorage.getItem('gh_token') || sessionStorage.getItem('gh_token') || ''; }catch(e){ return ''; } }
function b64encodeUtf8(str){
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  bytes.forEach(b => { bin += String.fromCharCode(b); });
  return btoa(bin);
}
function b64decodeUtf8(b64){
  const bin = atob(String(b64 || '').replace(/\n/g, ''));
  const bytes = new Uint8Array(bin.length);
  for(let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}
async function ghApi(path, opts){
  const tok = ghToken();
  if(!tok) throw new Error('トークン未設定');
  const res = await fetch('https://api.github.com/repos/' + GH_REPO.owner + '/' + GH_REPO.repo + '/contents/' + path, Object.assign({headers: {Authorization: 'Bearer ' + tok, Accept: 'application/vnd.github+json'}}, opts || {}));
  if(!res.ok) throw new Error('GitHub API ' + res.status);
  return res.json();
}
async function ghGetFile(path){
  const j = await ghApi(path);
  return {content: b64decodeUtf8(j.content || ''), sha: j.sha};
}
async function ghPutFile(path, content, sha, message){
  const j = await ghApi(path, {method: 'PUT', headers: {Authorization: 'Bearer ' + ghToken(), Accept: 'application/vnd.github+json', 'Content-Type': 'application/json'}, body: JSON.stringify({message, content: b64encodeUtf8(content), sha})});
  return j.content && j.content.sha;
}
function renderGhTokenState(){ $('ghTokenState').textContent = ghToken() ? 'トークン設定済み' : 'トークン未設定'; }
$('ghTokenSave').onclick = () => {
  const v = $('ghToken').value.trim();
  if(!v){ showToast('トークンを入れてね'); return; }
  try{ localStorage.setItem('gh_token', v); }catch(e){}
  $('ghToken').value = '';
  renderGhTokenState();
  showToast('トークンを保存しました');
};
async function loadFileIntoEditor(path){
  currentFile = path;
  $('currentFileName').textContent = path;
  $('fileMsg').textContent = '読み込み中…';
  try{
    const f = await ghGetFile(path);
    currentSha = f.sha;
    $('fileEditor').value = f.content;
    $('fileMsg').textContent = '読み込んだよ';
  }catch(e){ $('fileMsg').textContent = '読み込めませんでした（' + e.message + '）。トークンと権限を確認してね'; }
}
$('fileButtons').innerHTML = EDITABLE_FILES.map(f => '<button class="small secondary" data-file="' + f + '">' + f + '</button>').join('');
$('fileButtons').querySelectorAll('[data-file]').forEach(b => b.onclick = () => loadFileIntoEditor(b.dataset.file));
$('fileLoad').onclick = () => { if(currentFile) loadFileIntoEditor(currentFile); };
function bumpVersionString(v){
  const m = String(v || '').match(/^(.*?)(\d+)$/);
  if(!m) return v + 'x';
  return m[1] + (parseInt(m[2], 10) + 1);
}
$('fileSave').onclick = async () => {
  if(!currentFile){ showToast('ファイルを選んでね'); return; }
  if(!confirm(currentFile + ' を保存しますか？\n公開中のアプリに反映されます。')) return;
  const msgEl = $('fileMsg');
  msgEl.textContent = '保存中…';
  try{
    let content = $('fileEditor').value;
    const appFiles = ['index.html', 'app.js', 'style.css'];
    let newVer = '';
    if(appFiles.includes(currentFile)){
      const vj = await ghGetFile('version.json');
      const cur = JSON.parse(vj.content);
      newVer = bumpVersionString(cur.version);
      if(currentFile === 'app.js'){
        content = content.replace(/const APP_VERSION = '[^']*';/, "const APP_VERSION = '" + newVer + "';");
        $('fileEditor').value = content;
      }
    }
    currentSha = await ghPutFile(currentFile, content, currentSha, '管理画面から ' + currentFile + ' を編集');
    if(newVer){
      if(currentFile !== 'app.js'){
        const aj = await ghGetFile('app.js');
        const newApp = aj.content.replace(/const APP_VERSION = '[^']*';/, "const APP_VERSION = '" + newVer + "';");
        if(newApp !== aj.content) await ghPutFile('app.js', newApp, aj.sha, '版を ' + newVer + ' に更新');
      }
      const vj2 = await ghGetFile('version.json');
      await ghPutFile('version.json', JSON.stringify({version: newVer}) + '\n', vj2.sha, '版を ' + newVer + ' に更新');
      msgEl.textContent = '保存したよ（版は ' + newVer + ' になったよ）。アプリ側に行き渡るまで少し待ってね';
    }else{
      msgEl.textContent = '保存したよ';
    }
    showToast('保存しました');
  }catch(e){ msgEl.textContent = '保存できませんでした（' + e.message + '）'; }
};
renderGhTokenState();
