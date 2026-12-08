// ============================================================
//  CONFIG — SUPABASE (script.js)
// ============================================================
var SUPABASE_URL = "https://ktkknwdiibamypnphixk.supabase.co";
var SUPABASE_KEY = "sb_publishable_Ow7jjx5ZlII8iKgFevAiQw_NRiVU0-b";
var supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

// ============================================================
//  STATE
// ============================================================
var currentUser = null, currentUserData = null;
var activeChatFriendId = null, activeChatId = null, activeFriendData = null;
var typingTimer = null, ringtoneSynth = null, ringtoneInterval = null;
var peerConnection = null, localStream = null, screenStream = null, isScreenSharing = false;
var remoteStream = null;
var activeCallId = null, activeCallRecord = null, callTimerInterval = null, callStartTime = null;
var processedCallerCandidates = 0, processedCalleeCandidates = 0;
var mainRealtimeChannel = null, activeChatChannel = null, activeCallChannel = null;
var dCurrentTab = "chats";
var activeCallType = null;
var myOfferSdp = "", myAnswerSdp = "", lastRemoteOfferSdp = "", lastRemoteAnswerSdp = "", ringTimeout = null;
var rtcConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ]
};

// ============================================================
//  HELPERS
// ============================================================
function bind(id, evt, fn) { var el = document.getElementById(id); if (el) el.addEventListener(evt, fn); }

function showToast(msg, type) {
  var c = document.getElementById("toast-container");
  if (!c) return;
  var t = document.createElement("div");
  t.className = "toast" + (type === "error" ? " error" : type === "success" ? " success" : "");
  t.innerText = msg;
  c.appendChild(t);
  setTimeout(function() { if (t.parentNode) t.parentNode.removeChild(t); }, 3400);
}

function emojiToSVG(s) {
  s = (s || "👤").trim().substring(0, 2);
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100%" height="100%" fill="black"/><text x="50%" y="55%" font-size="50" dominant-baseline="middle" text-anchor="middle" fill="white">' + s + '</text></svg>';
  return "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
}

function shortUUID(id) { return id ? (id.substring(0, 8) + "…") : "-"; }

function dedupeBy(arr, key) {
  var seen = {}, out = [];
  (arr || []).forEach(function(x) {
    var k = x[key];
    if (k === undefined || k === null) { out.push(x); return; }
    if (!seen[k]) { seen[k] = true; out.push(x); }
  });
  return out;
}

function friendlyDbError(err) {
  if (!err) return "Unknown error";
  var m = err.message || String(err);
  if (err.code === "42501" || /permission denied|row-level security/i.test(m)) {
    return "Database permission denied (" + m + "). Run supabase_fix.sql once in the Supabase SQL Editor.";
  }
  return m;
}

// ============================================================
//  LOCAL-ONLY WALLPAPER (INDEXEDDB — NEVER SENT TO SERVER)
// ============================================================
function openWallpaperDB() {
  return new Promise(function(resolve, reject) {
    if (!window.indexedDB) { reject(new Error("IndexedDB unavailable")); return; }
    var req = indexedDB.open("nlb_local_media", 1);
    req.onupgradeneeded = function(e) {
      var db = e.target.result;
      if (!db.objectStoreNames.contains("wallpapers")) db.createObjectStore("wallpapers");
    };
    req.onsuccess = function(e) { resolve(e.target.result); };
    req.onerror = function(e) { reject(e.target.error); };
  });
}

async function saveLocalWallpaper(file) {
  var db = await openWallpaperDB();
  return new Promise(function(resolve, reject) {
    var tx = db.transaction("wallpapers", "readwrite");
    tx.objectStore("wallpapers").put(file, "current_wallpaper");
    tx.oncomplete = function() { resolve(); };
    tx.onerror = function(e) { reject(e.target.error); };
  });
}

async function loadLocalWallpaper() {
  try {
    var db = await openWallpaperDB();
    var blob = await new Promise(function(resolve) {
      var tx = db.transaction("wallpapers", "readonly");
      var req = tx.objectStore("wallpapers").get("current_wallpaper");
      req.onsuccess = function() { resolve(req.result || null); };
      req.onerror = function() { resolve(null); };
    });
    if (blob) {
      var url = URL.createObjectURL(blob);
      document.body.style.backgroundImage = 'url("' + url + '")';
      document.body.style.backgroundSize = "cover";
      document.body.style.backgroundPosition = "center";
    }
  } catch (_) {}
}

async function clearLocalWallpaper() {
  try {
    var db = await openWallpaperDB();
    await new Promise(function(resolve) {
      var tx = db.transaction("wallpapers", "readwrite");
      tx.objectStore("wallpapers").delete("current_wallpaper");
      tx.oncomplete = function() { resolve(); };
      tx.onerror = function() { resolve(); };
    });
  } catch (_) {}
  document.body.style.backgroundImage = "none";
  showToast("Local wallpaper cleared", "success");
}

// ============================================================
//  THEME + WALLPAPER INIT
// ============================================================
function applyTheme(t) {
  document.documentElement.setAttribute("data-theme", t);
  localStorage.setItem("nlb-theme", t);
  var dk = document.getElementById("m-theme-dark"), lt = document.getElementById("m-theme-light");
  if (dk && lt) { dk.classList.toggle("active", t === "dark"); lt.classList.toggle("active", t === "light"); }
}
(function() {
  applyTheme(localStorage.getItem("nlb-theme") || "dark");
  loadLocalWallpaper();
})();

// ============================================================
//  PRIVACY & FORGOT PASSWORD
// ============================================================
bind("privacy-link", "click", function(e) {
  e.preventDefault();
  document.getElementById("privacy-modal").classList.remove("hidden");
});
bind("btn-privacy-close", "click", function() {
  document.getElementById("privacy-modal").classList.add("hidden");
});

bind("btn-forgot-pw", "click", function() {
  document.getElementById("forgot-modal").classList.remove("hidden");
  var e = document.getElementById("auth-email");
  var fe = document.getElementById("forgot-email");
  if (e && fe && e.value.trim()) fe.value = e.value.trim();
});
bind("btn-forgot-cancel", "click", function() {
  document.getElementById("forgot-modal").classList.add("hidden");
});
bind("btn-forgot-send", "click", async function() {
  var email = document.getElementById("forgot-email").value.trim();
  if (!email) { showToast("Please enter your email", "error"); return; }
  this.disabled = true; this.innerText = "Sending...";
  var { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + window.location.pathname
  });
  this.disabled = false; this.innerText = "Send Link";
  if (error) showToast("Failed: " + error.message, "error");
  else { showToast("Reset link sent! Check your email.", "success"); document.getElementById("forgot-modal").classList.add("hidden"); }
});

// ============================================================
//  PASSWORD EYE & AUTH TABS
// ============================================================
bind("eye-toggle", "click", function() {
  var i = document.getElementById("auth-password");
  var o = document.getElementById("eye-open"), c = document.getElementById("eye-closed");
  if (i.type === "password") { i.type = "text"; o.classList.add("hidden"); c.classList.remove("hidden"); }
  else { i.type = "password"; o.classList.remove("hidden"); c.classList.add("hidden"); }
});

var isRegisterTab = false;
bind("tab-login", "click", function() {
  isRegisterTab = false;
  document.getElementById("tab-login").classList.add("active");
  document.getElementById("tab-register").classList.remove("active");
  document.getElementById("signup-fields").classList.add("hidden");
});
bind("tab-register", "click", function() {
  isRegisterTab = true;
  document.getElementById("tab-register").classList.add("active");
  document.getElementById("tab-login").classList.remove("active");
  document.getElementById("signup-fields").classList.remove("hidden");
});

bind("btn-auth-submit", "click", async function() {
  var email = document.getElementById("auth-email").value.trim();
  var password = document.getElementById("auth-password").value;
  if (!email || !password) { showToast("Please fill out all fields", "error"); return; }

  if (isRegisterTab) {
    var name = document.getElementById("auth-nickname").value.trim() || "User";
    var emoji = document.getElementById("auth-emoji").value.trim() || "🦊";
    freshLogin = true;
    var { data, error } = await supabaseClient.auth.signUp({
      email: email, password: password,
      options: { data: { display_name: name, emoji: emoji } }
    });
    if (error) { freshLogin = false; showToast(error.message, "error"); return; }
    if (data.user && data.session) {
      await supabaseClient.from("profiles").upsert({
        id: data.user.id, email: email, display_name: name, emoji: emoji, tag_id: data.user.id
      }, { onConflict: "id" });
      showToast("Account created!", "success");
    } else {
      showToast("Account registered! Confirm email (if required) and sign in.", "success");
    }
  } else {
    freshLogin = true;
    var { error } = await supabaseClient.auth.signInWithPassword({ email: email, password: password });
    if (error) {
      freshLogin = false;
      var card = document.getElementById("auth-card");
      card.classList.add("error-mode");
      showToast("Incorrect email or password", "error");
      setTimeout(function() { card.classList.remove("error-mode"); }, 2000);
    } else { showToast("Welcome back!", "success"); }
  }
});

// ============================================================
//  LOGOUT & SESSION
// ============================================================
async function doLogout() { await supabaseClient.auth.signOut(); }
bind("btn-logout-m", "click", doLogout);
bind("d-btn-logout", "click", doLogout);
bind("dock-logout", "click", doLogout);

async function handleSession(session) {
  if (session && session.user && currentUser && currentUser.id === session.user.id) {
    currentUser = session.user;
    return;
  }
  if (session && session.user) {
    currentUser = session.user;
    var { data: profile } = await supabaseClient.from("profiles").select("*").eq("id", currentUser.id).maybeSingle();
    if (!profile) {
      var m = currentUser.user_metadata || {};
      var np = {
        id: currentUser.id, email: currentUser.email,
        display_name: m.display_name || "User", emoji: m.emoji || "🦊", tag_id: currentUser.id
      };
      var { data: ins } = await supabaseClient.from("profiles").upsert(np, { onConflict: "id" }).select().single();
      profile = ins || np;
    }
    currentUserData = profile;
    var mayContinue = await claimOrVerifySession();
    if (!mayContinue) { await forceLogout(KICK_MSG); return; }
    document.getElementById("auth-screen").classList.add("hidden");
    updateAllProfileUI();
    showMobileOrDesktop();
    await loadRequestsList();
    await loadFriendsAndChatsList();
    await loadLogsList();
    await checkExistingIncomingCalls();
    subscribeGlobalRealtime();
    subscribePresence();
    startSessionGuard();
  } else {
    currentUser = null; currentUserData = null;
    cleanupChannels();
    document.getElementById("auth-screen").classList.remove("hidden");
    document.getElementById("mobile-app").classList.add("hidden");
    document.getElementById("desktop-app").classList.add("hidden");
    document.getElementById("mobile-chat-screen").classList.add("hidden");
  }
}
supabaseClient.auth.getSession().then(function(r) { handleSession(r.data.session); });
supabaseClient.auth.onAuthStateChange(function(_e, s) { handleSession(s); });

function updateAllProfileUI() {
  if (!currentUserData) return;
  var av = emojiToSVG(currentUserData.emoji);
  var el;
  el = document.getElementById("my-avatar-m"); if (el) el.src = av;
  el = document.getElementById("my-name-m"); if (el) el.innerText = currentUserData.display_name;
  el = document.getElementById("my-id-m"); if (el) { el.innerText = currentUserData.id; el.title = "Tap to copy UUID"; el.style.cursor = "pointer"; el.onclick = function() { navigator.clipboard.writeText(currentUserData.id); showToast("UUID copied!", "success"); }; }
  el = document.getElementById("my-avatar-d"); if (el) el.src = av;
  el = document.getElementById("my-name-d"); if (el) el.innerText = currentUserData.display_name;
  el = document.getElementById("my-id-d"); if (el) { el.innerText = currentUserData.id; el.title = "Click to copy UUID"; el.style.cursor = "pointer"; el.onclick = function() { navigator.clipboard.writeText(currentUserData.id); showToast("UUID copied!", "success"); }; }
}

function showMobileOrDesktop() {
  var isDesktop = window.innerWidth >= 768;
  document.getElementById("mobile-app").classList.toggle("hidden", isDesktop);
  document.getElementById("desktop-app").classList.toggle("hidden", !isDesktop);
}
window.addEventListener("resize", function() { if (currentUser) showMobileOrDesktop(); });


// ============================================================
//  ONE ACTIVE LOGIN PER ACCOUNT (newest login wins, older one is signed out)
// ============================================================
var DEVICE_ID = (function() {
  try {
    var d = localStorage.getItem("nlb_device_id");
    if (!d) {
      d = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now() + "-" + Math.random().toString(36).slice(2));
      localStorage.setItem("nlb_device_id", d);
    }
    return d;
  } catch (e) { return "dev-" + Math.random().toString(36).slice(2) + Date.now(); }
})();
var freshLogin = false, sessionChannel = null, sessionCheckTimer = null, forcingLogout = false;
var KICK_MSG = "You were signed out because this account was opened on another device.";

async function forceLogout(msg) {
  if (forcingLogout) return;
  forcingLogout = true;
  try { if (activeCallId) await terminateCall(); } catch (_) {}
  try { await supabaseClient.auth.signOut({ scope: "local" }); } catch (_) {}
  showToast(msg || KICK_MSG, "error");
  setTimeout(function() { forcingLogout = false; }, 1500);
}

// true = this device may continue, false = another device has taken over
async function claimOrVerifySession() {
  var res = await supabaseClient.from("active_sessions").select("session_token").eq("user_id", currentUser.id).maybeSingle();
  if (res.error) { console.warn("Single-login rule skipped (run supabase_single_session.sql):", res.error.message); return true; }
  var row = res.data;
  if (freshLogin || !row) {
    freshLogin = false;
    var up = await supabaseClient.from("active_sessions").upsert({
      user_id: currentUser.id, session_token: DEVICE_ID,
      device_info: (navigator.userAgent || "").slice(0, 120), updated_at: new Date().toISOString()
    }, { onConflict: "user_id" });
    if (up.error) console.warn("Could not claim session:", up.error.message);
    return true;
  }
  return row.session_token === DEVICE_ID;
}

async function checkSessionStillMine() {
  if (!currentUser) return;
  var r = await supabaseClient.from("active_sessions").select("session_token").eq("user_id", currentUser.id).maybeSingle();
  if (r.error || !r.data) return;
  if (r.data.session_token !== DEVICE_ID) forceLogout(KICK_MSG);
}

function startSessionGuard() {
  stopSessionGuard();
  sessionChannel = supabaseClient.channel("session-guard-" + currentUser.id)
    .on("postgres_changes", { event: "*", schema: "public", table: "active_sessions", filter: "user_id=eq." + currentUser.id }, function(p) {
      var row = p.new;
      if (row && row.session_token && row.session_token !== DEVICE_ID) forceLogout(KICK_MSG);
    }).subscribe();
  // safety net in case a realtime message is missed
  sessionCheckTimer = setInterval(function() { if (!document.hidden) checkSessionStillMine(); }, 60000);
}

function stopSessionGuard() {
  if (sessionCheckTimer) { clearInterval(sessionCheckTimer); sessionCheckTimer = null; }
  if (sessionChannel) { supabaseClient.removeChannel(sessionChannel); sessionChannel = null; }
}

document.addEventListener("visibilitychange", function() { if (!document.hidden) checkSessionStillMine(); });

function cleanupChannels() {
  stopPresence();
  stopSessionGuard();
  if (mainRealtimeChannel) { supabaseClient.removeChannel(mainRealtimeChannel); mainRealtimeChannel = null; }
  if (activeChatChannel) { supabaseClient.removeChannel(activeChatChannel); activeChatChannel = null; }
  if (activeCallChannel) { supabaseClient.removeChannel(activeCallChannel); activeCallChannel = null; }
}


// ============================================================
//  ONLINE / OFFLINE (Realtime Presence + 25s heartbeat timeout)
// ============================================================
var PRESENCE_TIMEOUT_MS = 25000, PRESENCE_BEAT_MS = 20000;
var presenceChannel = null, presenceBeatTimer = null, presenceUiTimer = null, presenceReady = false;
var presenceLast = {}, presenceKey = {};

function isOnline(id) {
  return !!(id && presenceLast[id] && (Date.now() - presenceLast[id]) < PRESENCE_TIMEOUT_MS);
}

function updatePresenceUI() {
  document.querySelectorAll(".pres-dot").forEach(function(d) {
    d.classList.toggle("on", isOnline(d.getAttribute("data-uid")));
  });
  var on = activeChatFriendId ? isOnline(activeChatFriendId) : false;
  ["m-chat-status", "d-chat-status"].forEach(function(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = on ? "● online" : "offline";
    el.classList.toggle("status-on", on);
  });
}

function presenceBeat() {
  if (presenceChannel && presenceReady) presenceChannel.track({ ts: Date.now() });
}

function stopPresence() {
  if (presenceBeatTimer) { clearInterval(presenceBeatTimer); presenceBeatTimer = null; }
  if (presenceUiTimer) { clearInterval(presenceUiTimer); presenceUiTimer = null; }
  if (presenceChannel) { try { presenceChannel.untrack(); } catch (_) {} supabaseClient.removeChannel(presenceChannel); presenceChannel = null; }
  presenceReady = false; presenceLast = {}; presenceKey = {};
}

function subscribePresence() {
  if (!currentUser) return;
  stopPresence();
  presenceChannel = supabaseClient.channel("nlb-presence", { config: { presence: { key: currentUser.id } } });
  presenceChannel.on("presence", { event: "sync" }, function() {
    var state = presenceChannel.presenceState();
    var now = Date.now(), alive = {};
    Object.keys(state).forEach(function(uid) {
      alive[uid] = true;
      var k = state[uid].map(function(m) { return (m.presence_ref || "") + ":" + (m.ts || ""); }).join("|");
      if (presenceKey[uid] !== k) { presenceKey[uid] = k; presenceLast[uid] = now; }
    });
    Object.keys(presenceLast).forEach(function(uid) {
      if (!alive[uid]) { delete presenceLast[uid]; delete presenceKey[uid]; }
    });
    updatePresenceUI();
  }).subscribe(function(status) {
    if (status === "SUBSCRIBED") { presenceReady = true; presenceBeat(); }
  });
  presenceBeatTimer = setInterval(presenceBeat, PRESENCE_BEAT_MS);
  presenceUiTimer = setInterval(updatePresenceUI, 1000);
}

document.addEventListener("visibilitychange", function() { if (!document.hidden) presenceBeat(); });
window.addEventListener("online", presenceBeat);
window.addEventListener("beforeunload", function() { try { if (presenceChannel) presenceChannel.untrack(); } catch (_) {} });

// ============================================================
//  GLOBAL REALTIME
// ============================================================
function subscribeGlobalRealtime() {
  if (!currentUser) return;
  if (mainRealtimeChannel) supabaseClient.removeChannel(mainRealtimeChannel);
  mainRealtimeChannel = supabaseClient.channel("global-" + currentUser.id)
    .on("postgres_changes", { event: "*", schema: "public", table: "friend_requests", filter: "receiver_id=eq." + currentUser.id }, function() { loadRequestsList(); })
    .on("postgres_changes", { event: "*", schema: "public", table: "friends", filter: "user_id=eq." + currentUser.id }, function() { loadFriendsAndChatsList(); })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "calls", filter: "callee_id=eq." + currentUser.id }, function(p) {
      var c = p.new;
      if (c && c.status === "dialing" && !activeCallId) { activeCallId = c.id; activeCallRecord = c; presentIncomingRing(c); }
    }).subscribe();
}

// ============================================================
//  MOBILE TABS & SETTINGS
// ============================================================
["chats", "friends", "logs", "settings"].forEach(function(name) {
  bind("m-nav-" + name, "click", function() {
    ["chats", "friends", "logs", "settings"].forEach(function(n) {
      var b = document.getElementById("m-nav-" + n), v = document.getElementById("m-view-" + n);
      if (b) b.classList.remove("active");
      if (v) v.classList.add("hidden");
    });
    var btn = document.getElementById("m-nav-" + name), view = document.getElementById("m-view-" + name);
    if (btn) btn.classList.add("active");
    if (view) view.classList.remove("hidden");
  });
});

bind("m-theme-dark", "click", function() { applyTheme("dark"); });
bind("m-theme-light", "click", function() { applyTheme("light"); });
bind("m-bg-color", "input", function() { document.documentElement.style.setProperty("--bg-base", this.value); });
bind("m-btn-wallpaper", "click", function() { var w = document.getElementById("m-wallpaper"); if (w) w.click(); });
bind("m-wallpaper", "change", async function(e) {
  var f = e.target.files[0]; if (!f) return;
  try {
    await saveLocalWallpaper(f);
    await loadLocalWallpaper();
    showToast("Wallpaper saved locally on device", "success");
  } catch (err) { showToast("Local wallpaper error: " + err.message, "error"); }
  e.target.value = "";
});
bind("m-btn-clear-wallpaper", "click", clearLocalWallpaper);

bind("m-btn-change-pw", "click", async function() {
  var np = prompt("New password (6+ chars):");
  if (np && np.length >= 6) {
    var { error } = await supabaseClient.auth.updateUser({ password: np });
    showToast(error ? "Error: " + error.message : "Password changed!", error ? "error" : "success");
  } else showToast("Password must be 6+ chars", "error");
});
bind("m-btn-delete-acc", "click", async function() {
  if (confirm("Delete profile and sign out?")) {
    await supabaseClient.from("profiles").delete().eq("id", currentUser.id);
    await supabaseClient.auth.signOut();
  }
});

// ============================================================
//  FRIEND REQUEST — UUID BASED
// ============================================================
async function acceptFriendRequest(r) {
  var rpc = await supabaseClient.rpc("accept_friend_request", { req_id: String(r.id) });
  if (!rpc.error) { showToast("Friend accepted!", "success"); return true; }
  var missing = rpc.error.code === "PGRST202" || rpc.error.code === "42883" || /could not find the function/i.test(rpc.error.message || "");
  if (!missing) { showToast("Accept failed: " + friendlyDbError(rpc.error), "error"); return false; }
  var cid = [currentUser.id, r.sender_id].sort().join("_");
  var up = await supabaseClient.from("friends").upsert([
    { user_id: currentUser.id, friend_id: r.sender_id, chat_id: cid, cleared_at: 0, unread_count: 0 },
    { user_id: r.sender_id, friend_id: currentUser.id, chat_id: cid, cleared_at: 0, unread_count: 0 }
  ], { onConflict: "user_id,friend_id" });
  if (up.error) { showToast("Accept failed: " + friendlyDbError(up.error), "error"); return false; }
  var del = await supabaseClient.from("friend_requests").delete().eq("id", r.id);
  if (del.error) { showToast("Friend added, but request cleanup failed: " + friendlyDbError(del.error), "error"); }
  else showToast("Friend accepted!", "success");
  return true;
}

async function sendFriendRequest(rawInput) {
  if (!rawInput || !currentUserData) { showToast("Please enter a User UUID", "error"); return; }
  var target = rawInput.trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(target)) {
    showToast("Invalid UUID format", "error"); return;
  }
  if (target === currentUser.id) { showToast("That's your own UUID", "error"); return; }

  var f1 = await supabaseClient.from("profiles").select("*").eq("id", target).maybeSingle();
  if (f1.error) { showToast("Lookup failed: " + friendlyDbError(f1.error), "error"); return; }
  var found = f1.data;
  if (!found) { showToast("User not found with this UUID", "error"); return; }

  var ex = await supabaseClient.from("friends").select("id").eq("user_id", currentUser.id).eq("friend_id", found.id).limit(1);
  if (ex.error) { showToast("Check failed: " + friendlyDbError(ex.error), "error"); return; }
  if (ex.data && ex.data.length > 0) { showToast("Already connected on your side. If " + found.display_name + " cannot see you, run supabase_repair.sql once.", "error"); return; }

  var sent = await supabaseClient.from("friend_requests").select("id").eq("sender_id", currentUser.id).eq("receiver_id", found.id).limit(1);
  if (sent.error) { showToast("Check failed: " + friendlyDbError(sent.error), "error"); return; }
  if (sent.data && sent.data.length > 0) { showToast("Request already sent to " + found.display_name, "error"); return; }

  var back = await supabaseClient.from("friend_requests").select("id").eq("sender_id", found.id).eq("receiver_id", currentUser.id).limit(1);
  if (!back.error && back.data && back.data.length > 0) { showToast(found.display_name + " already sent you a request. Accept it in Pending.", "error"); return; }

  var ins = await supabaseClient.from("friend_requests").insert({
    sender_id: currentUser.id, receiver_id: found.id,
    sender_name: currentUserData.display_name, sender_emoji: currentUserData.emoji
  });
  if (ins.error) {
    if (ins.error.code === "23505") { showToast("Request already sent to " + found.display_name, "error"); return; }
    showToast("Failed: " + friendlyDbError(ins.error), "error"); return;
  }
  showToast("Request sent to " + found.display_name + "!", "success");
}
bind("m-btn-add-friend", "click", function() {
  var inp = document.getElementById("m-friend-search");
  if (!inp) return;
  sendFriendRequest(inp.value);
  inp.value = "";
});

async function loadRequestsList() {
  if (!currentUser) return;
  var { data: reqs } = await supabaseClient.from("friend_requests").select("*").eq("receiver_id", currentUser.id).order("created_at", { ascending: false });
  reqs = dedupeBy(reqs, "sender_id");
  var m = document.getElementById("m-requests-list");
  if (m) {
    m.innerHTML = "";
    if (!reqs || reqs.length === 0) m.innerHTML = '<p style="color:var(--text-dim);font-size:12px;">No incoming signals.</p>';
    else reqs.forEach(function(r) {
      var c = document.createElement("div"); c.className = "request-card";
      c.innerHTML = `<div class="request-meta"><img class="user-avatar" src="${emojiToSVG(r.sender_emoji)}"><span class="user-name">${r.sender_name}</span></div><div class="friend-actions"><button class="action-btn accept">✓</button><button class="action-btn reject">✗</button></div>`;
      m.appendChild(c);
      c.querySelector(".accept").addEventListener("click", async function() {
        var ok = await acceptFriendRequest(r);
        if (ok) { loadRequestsList(); loadFriendsAndChatsList(); }
      });
      c.querySelector(".reject").addEventListener("click", async function() {
        await supabaseClient.from("friend_requests").delete().eq("id", r.id);
        loadRequestsList();
      });
    });
  }
  if (document.getElementById("d-panel-content") && dCurrentTab === "friends") renderDesktopFriendsPanel();
}

var friendsLoadSeq = 0;
async function loadFriendsAndChatsList() {
  if (!currentUser) return;
  var mySeq = ++friendsLoadSeq;
  var uid = currentUser.id;
  var res = await supabaseClient.from("friends").select("*").eq("user_id", uid);
  if (mySeq !== friendsLoadSeq || !currentUser) return;
  if (res.error) { showToast("Could not load friends: " + friendlyDbError(res.error), "error"); return; }
  var mChats = document.getElementById("m-chats-list");
  var mFriends = document.getElementById("m-friends-list");
  if (!mChats || !mFriends) return;
  var rows = dedupeBy(res.data, "friend_id");
  if (rows.length === 0) {
    mChats.innerHTML = '<div style="color:var(--text-dim);font-size:13px;text-align:center;padding-top:40px;">No Active Chats yet</div>';
    mFriends.innerHTML = '<p style="color:var(--text-dim);font-size:12px;">No friends connected yet.</p>';
    window.__friendsCache = [];
    refreshDesktopListPanel();
    return;
  }
  var ids = rows.map(function(r) { return r.friend_id; });
  var pr = await supabaseClient.from("profiles").select("*").in("id", ids);
  if (mySeq !== friendsLoadSeq || !currentUser) return;
  if (pr.error) { showToast("Could not load friend profiles: " + friendlyDbError(pr.error), "error"); return; }
  var map = {}; (pr.data || []).forEach(function(p) { map[p.id] = p; });
  window.__friendsCache = rows.map(function(r) { return { row: r, profile: map[r.friend_id] }; }).filter(function(x) { return x.profile; });

  var chatFrag = document.createDocumentFragment();
  var friendFrag = document.createDocumentFragment();
  window.__friendsCache.forEach(function(item) {
    var f = item.profile, r = item.row;
    var fc = document.createElement("div"); fc.className = "friend-card";
    fc.innerHTML = `<div class="friend-meta"><span class="av-wrap"><img class="user-avatar" src="${emojiToSVG(f.emoji)}"><i class="pres-dot" data-uid="${f.id}"></i></span><div class="user-info"><span class="user-name">${f.display_name}</span><span class="user-tag">${shortUUID(f.id)}</span></div></div><div class="friend-actions"><button class="action-btn message">💬</button></div>`;
    friendFrag.appendChild(fc);
    fc.querySelector(".message").addEventListener("click", function() { openMobileChat(f, r); });

    var cnt = r.unread_count || 0;
    var cc = document.createElement("div"); cc.className = "chat-card";
    cc.innerHTML = `<div class="chat-meta"><span class="av-wrap"><img class="user-avatar" src="${emojiToSVG(f.emoji)}"><i class="pres-dot" data-uid="${f.id}"></i></span><div class="user-info"><span class="user-name">${f.display_name}</span><span class="user-tag">Tap to continue</span></div></div>${cnt > 0 ? '<div class="unread-badge">' + cnt + '</div>' : ''}`;
    chatFrag.appendChild(cc);
    cc.addEventListener("click", function() { openMobileChat(f, r); });
  });
  mChats.innerHTML = ""; mFriends.innerHTML = "";
  mChats.appendChild(chatFrag); mFriends.appendChild(friendFrag);
  refreshDesktopListPanel();
  updatePresenceUI();
}

// ============================================================
//  CHAT
// ============================================================
bind("m-chat-send", "click", function() { sendMessage(document.getElementById("m-chat-input")); });
bind("m-chat-input", "keypress", function(e) { if (e.key === "Enter") sendMessage(this); });
bind("m-chat-input", "input", onTypingInput);
bind("m-chat-back", "click", function() {
  document.getElementById("mobile-chat-screen").classList.add("hidden");
  if (activeChatChannel) { supabaseClient.removeChannel(activeChatChannel); activeChatChannel = null; }
  activeChatFriendId = null; activeChatId = null; activeFriendData = null;
});

async function openMobileChat(friend, rel) {
  activeChatFriendId = friend.id; activeFriendData = friend;
  activeChatId = [currentUser.id, friend.id].sort().join("_");
  document.getElementById("m-chat-name").innerText = friend.display_name;
  document.getElementById("m-chat-avatar").src = emojiToSVG(friend.emoji);
  document.getElementById("mobile-chat-screen").classList.remove("hidden");
  await supabaseClient.from("friends").update({ unread_count: 0 }).eq("user_id", currentUser.id).eq("friend_id", friend.id);
  loadFriendsAndChatsList();
  var cleared = rel ? (rel.cleared_at || 0) : 0;
  await loadMessagesInto("m-messages", cleared);
  subscribeChat("m");
  updatePresenceUI();
}

bind("d-chat-send", "click", function() { sendMessage(document.getElementById("d-chat-input")); });
bind("d-chat-input", "keypress", function(e) { if (e.key === "Enter") sendMessage(this); });
bind("d-chat-input", "input", onTypingInput);
bind("m-chat-clear", "click", clearChat);
bind("d-chat-clear", "click", clearChat);

async function openDesktopChat(friend, rel) {
  activeChatFriendId = friend.id; activeFriendData = friend;
  activeChatId = [currentUser.id, friend.id].sort().join("_");
  var nn = document.getElementById("d-chat-name"); if (nn) nn.innerText = friend.display_name;
  var av = document.getElementById("d-chat-avatar"); if (av) av.src = emojiToSVG(friend.emoji);
  var es = document.getElementById("d-empty-state"); if (es) es.classList.add("hidden");
  var cs = document.getElementById("d-chat-shell"); if (cs) cs.classList.remove("hidden");
  await supabaseClient.from("friends").update({ unread_count: 0 }).eq("user_id", currentUser.id).eq("friend_id", friend.id);
  loadFriendsAndChatsList();
  var cleared = rel ? (rel.cleared_at || 0) : 0;
  await loadMessagesInto("d-messages", cleared);
  subscribeChat("d");
  updatePresenceUI();
}

function onTypingInput() {
  if (!activeChatId || !currentUser) return;
  supabaseClient.from("typing_status").upsert({ chat_id: activeChatId, user_id: currentUser.id, is_typing: true, updated_at: new Date().toISOString() }, { onConflict: "chat_id,user_id" });
  clearTimeout(typingTimer);
  typingTimer = setTimeout(function() {
    if (!activeChatId || !currentUser) return;
    supabaseClient.from("typing_status").upsert({ chat_id: activeChatId, user_id: currentUser.id, is_typing: false, updated_at: new Date().toISOString() }, { onConflict: "chat_id,user_id" });
  }, 2500);
}
async function loadMessagesInto(containerId, clearedAt) {
  var { data: msgs } = await supabaseClient.from("messages").select("*").eq("chat_id", activeChatId).order("created_at", { ascending: true });
  var c = document.getElementById(containerId);
  if (!c) return;
  c.innerHTML = "";
  (msgs || []).forEach(function(m) { if (new Date(m.created_at).getTime() > clearedAt) appendMessage(containerId, m); });
}
function appendMessage(containerId, msg) {
  var c = document.getElementById(containerId);
  if (!c) return;
  var b = document.createElement("div");
  b.className = "msg-bubble " + (msg.sender_id === currentUser.id ? "me" : "other");
  b.innerText = msg.text;
  c.appendChild(b); c.scrollTop = c.scrollHeight;
}
async function sendMessage(input) {
  if (!input) return;
  var txt = input.value.trim();
  if (!txt || !activeChatId || !activeChatFriendId) return;
  input.value = "";
  await supabaseClient.from("messages").insert({ chat_id: activeChatId, sender_id: currentUser.id, text: txt });
  var { data: pr } = await supabaseClient.from("friends").select("unread_count").eq("user_id", activeChatFriendId).eq("friend_id", currentUser.id).maybeSingle();
  if (pr) await supabaseClient.from("friends").update({ unread_count: (pr.unread_count || 0) + 1 }).eq("user_id", activeChatFriendId).eq("friend_id", currentUser.id);
  await supabaseClient.from("typing_status").upsert({ chat_id: activeChatId, user_id: currentUser.id, is_typing: false, updated_at: new Date().toISOString() }, { onConflict: "chat_id,user_id" });
}
function subscribeChat(prefix) {
  if (activeChatChannel) supabaseClient.removeChannel(activeChatChannel);
  var container = prefix + "-messages", typingEl = prefix + "-typing";
  activeChatChannel = supabaseClient.channel("chat-" + activeChatId + "-" + prefix)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: "chat_id=eq." + activeChatId }, async function(p) {
      appendMessage(container, p.new);
      if (p.new.sender_id === activeChatFriendId) {
        await supabaseClient.from("friends").update({ unread_count: 0 }).eq("user_id", currentUser.id).eq("friend_id", activeChatFriendId);
      }
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "typing_status", filter: "chat_id=eq." + activeChatId }, function(p) {
      var r = p.new;
      if (r && r.user_id === activeChatFriendId) {
        var el = document.getElementById(typingEl);
        if (!el) return;
        if (r.is_typing) { el.innerText = (activeFriendData ? activeFriendData.display_name : "Peer") + " is typing..."; el.classList.remove("hidden"); }
        else el.classList.add("hidden");
      }
    }).subscribe();
}
async function clearChat() {
  if (!activeChatFriendId) return;
  if (!confirm("Clear transmission stream?")) return;
  await supabaseClient.from("friends").update({ cleared_at: Date.now() }).eq("user_id", currentUser.id).eq("friend_id", activeChatFriendId);
  var a = document.getElementById("m-messages"); if (a) a.innerHTML = "";
  var b = document.getElementById("d-messages"); if (b) b.innerHTML = "";
  showToast("Chat cleared!", "success");
}

// ============================================================
//  DESKTOP NAV & PANELS
// ============================================================
["chats", "friends", "logs", "settings"].forEach(function(name) {
  bind("d-nav-" + name, "click", function() {
    ["chats", "friends", "logs", "settings"].forEach(function(n) {
      var b = document.getElementById("d-nav-" + n); if (b) b.classList.remove("active");
    });
    var btn = document.getElementById("d-nav-" + name); if (btn) btn.classList.add("active");
    if (dCurrentTab === name && name === "friends") return;
    dCurrentTab = name;
    refreshDesktopListPanel();
  });
});

(function() {
  var shell = document.getElementById("desktop-app");
  var dockSidebar = document.getElementById("dock-sidebar");
  var dockList = document.getElementById("dock-list");
  var dockChat = document.getElementById("dock-chat");
  function syncDock() {
    if (!shell) return;
    if (dockSidebar) dockSidebar.classList.toggle("active", !shell.classList.contains("hide-sidebar"));
    if (dockList) dockList.classList.toggle("active", !shell.classList.contains("hide-list"));
    if (dockChat) dockChat.classList.toggle("active", !shell.classList.contains("hide-chat"));
  }
  bind("btn-hide-sidebar", "click", function() { if (shell) { shell.classList.add("hide-sidebar"); syncDock(); } });
  bind("btn-hide-list", "click", function() { if (shell) { shell.classList.add("hide-list"); syncDock(); } });
  bind("btn-hide-chat", "click", function() { if (shell) { shell.classList.add("hide-chat"); syncDock(); } });
  bind("btn-hide-chat-empty", "click", function() { if (shell) { shell.classList.add("hide-chat"); syncDock(); } });
  if (dockSidebar) dockSidebar.addEventListener("click", function() { if (shell) { shell.classList.toggle("hide-sidebar"); syncDock(); } });
  if (dockList) dockList.addEventListener("click", function() { if (shell) { shell.classList.toggle("hide-list"); syncDock(); } });
  if (dockChat) dockChat.addEventListener("click", function() { if (shell) { shell.classList.toggle("hide-chat"); syncDock(); } });
  syncDock();
})();

function refreshDesktopListPanel() {
  var titleEl = document.getElementById("d-panel-title");
  var subEl = document.getElementById("d-panel-sub");
  var content = document.getElementById("d-panel-content");
  if (!titleEl || !content) return;
  if (dCurrentTab === "chats") {
    titleEl.textContent = "Chats";
    if (subEl) subEl.innerText = (window.__friendsCache ? window.__friendsCache.length : 0) + " active";
    content.innerHTML = "";
    if (!window.__friendsCache || window.__friendsCache.length === 0) {
      content.innerHTML = '<p style="color:var(--text-dim);font-size:13px;text-align:center;padding:40px 20px;">No active chats. Add friends to begin.</p>';
    } else {
      window.__friendsCache.forEach(function(item) {
        var f = item.profile, r = item.row;
        var cnt = r.unread_count || 0;
        var cc = document.createElement("div"); cc.className = "chat-card"; cc.style.marginBottom = "8px";
        cc.innerHTML = `<div class="chat-meta"><span class="av-wrap"><img class="user-avatar" src="${emojiToSVG(f.emoji)}"><i class="pres-dot" data-uid="${f.id}"></i></span><div class="user-info"><span class="user-name">${f.display_name}</span><span class="user-tag">${shortUUID(f.id)}</span></div></div>${cnt > 0 ? '<div class="unread-badge">' + cnt + '</div>' : ''}`;
        content.appendChild(cc);
        cc.addEventListener("click", function() { openDesktopChat(f, r); });
      });
    }
  } else if (dCurrentTab === "friends") {
    titleEl.textContent = "Friends";
    if (subEl) subEl.innerText = "";
    renderDesktopFriendsPanel();
  } else if (dCurrentTab === "logs") {
    titleEl.textContent = "Logs";
    if (subEl) subEl.innerText = "";
    loadLogsList().then(function() {
      var m = document.getElementById("m-logs-list");
      content.innerHTML = m ? m.innerHTML : "";
    });
  } else if (dCurrentTab === "settings") {
    titleEl.textContent = "Settings";
    if (subEl) subEl.innerText = "";
    var cur = document.documentElement.getAttribute("data-theme") || "dark";
    content.innerHTML = `
      <div class="settings-group" style="margin-bottom:12px;">
        <h4>Appearance</h4>
        <div class="settings-row">
          <label>Theme</label>
          <div class="theme-pill">
            <button id="d-theme-dark" class="${cur === 'dark' ? 'active' : ''}">Dark</button>
            <button id="d-theme-light" class="${cur === 'light' ? 'active' : ''}">Glass</button>
          </div>
        </div>
        <div class="settings-row">
          <label>Local Wallpaper</label>
          <div style="display:flex;gap:6px;">
            <input type="file" id="d-wallpaper" accept="image/*" style="display:none;">
            <button id="d-btn-wallpaper" class="settings-btn">Upload</button>
            <button id="d-btn-clear-wallpaper" class="settings-btn secondary">Reset</button>
          </div>
        </div>
      </div>
      <div class="settings-group" style="margin-bottom:12px;">
        <h4>Liquid Glass</h4>
        <div class="settings-row"><label>Glass effect (uses GPU)</label><button class="settings-btn" data-lg-toggle>On</button></div>
        <div class="settings-row"><label>Glass strength</label><input type="range" min="0" max="100" value="55" data-lg-level></div>
      </div>
      <div class="settings-group">
        <h4>Account</h4>
        <div class="settings-row"><label>Change Password</label><button id="d-btn-change-pw" class="settings-btn">Change</button></div>
        <div class="settings-row"><label>Delete Account</label><button id="d-btn-delete-acc" class="settings-btn danger">Delete</button></div>
      </div>`;
    if (window.NLBGlass) window.NLBGlass.syncUI();
    bind("d-theme-dark", "click", function() { applyTheme("dark"); refreshDesktopListPanel(); });
    bind("d-theme-light", "click", function() { applyTheme("light"); refreshDesktopListPanel(); });
    bind("d-btn-wallpaper", "click", function() { var w = document.getElementById("d-wallpaper"); if (w) w.click(); });
    bind("d-wallpaper", "change", async function(e) {
      var f = e.target.files[0]; if (!f) return;
      try {
        await saveLocalWallpaper(f);
        await loadLocalWallpaper();
        showToast("Wallpaper saved locally on device", "success");
      } catch (err) { showToast("Wallpaper error: " + err.message, "error"); }
      e.target.value = "";
    });
    bind("d-btn-clear-wallpaper", "click", clearLocalWallpaper);
    bind("d-btn-change-pw", "click", async function() {
      var np = prompt("New password (6+ chars):");
      if (np && np.length >= 6) {
        var { error } = await supabaseClient.auth.updateUser({ password: np });
        showToast(error ? "Error: " + error.message : "Password changed!", error ? "error" : "success");
      } else showToast("6+ chars needed", "error");
    });
    bind("d-btn-delete-acc", "click", async function() {
      if (confirm("Delete profile and sign out?")) {
        await supabaseClient.from("profiles").delete().eq("id", currentUser.id);
        await supabaseClient.auth.signOut();
      }
    });
  }
}

var dFriendsSeq = 0;
async function renderDesktopFriendsPanel() {
  var content = document.getElementById("d-panel-content");
  if (!content || !currentUser) return;
  var mySeq = ++dFriendsSeq;
  var res = await supabaseClient.from("friend_requests").select("*").eq("receiver_id", currentUser.id).order("created_at", { ascending: false });
  // a newer render started, or the tab changed: this one is stale, drop it
  if (mySeq !== dFriendsSeq || dCurrentTab !== "friends") return;
  var reqs = dedupeBy(res.data, "sender_id");

  // build the whole panel off-screen, then swap it in ONE step (no half-filled lists, no double append)
  var wrap = document.createElement("div");
  wrap.innerHTML = `
    <div class="search-friend-box" style="margin-bottom:16px;">
      <input type="text" id="d-friend-search" placeholder="Paste user UUID">
      <button id="d-btn-add-friend" class="btn">Add</button>
    </div>
    <h3 class="section-title" style="margin-top:16px;">Pending</h3>
    <div id="d-reqs-list" class="requests-list" style="margin-bottom:16px;"></div>
    <h3 class="section-title">Network</h3>
    <div id="d-friends-list" class="friends-list"></div>`;
  var rl = wrap.querySelector("#d-reqs-list");
  var fl = wrap.querySelector("#d-friends-list");

  wrap.querySelector("#d-btn-add-friend").addEventListener("click", function() {
    var inp = wrap.querySelector("#d-friend-search");
    if (!inp) return;
    sendFriendRequest(inp.value);
    inp.value = "";
  });

  if (reqs.length === 0) rl.innerHTML = '<p style="color:var(--text-dim);font-size:12px;">No pending requests.</p>';
  else reqs.forEach(function(r) {
    var c = document.createElement("div"); c.className = "request-card"; c.style.marginBottom = "8px";
    c.innerHTML = `<div class="request-meta"><img class="user-avatar" src="${emojiToSVG(r.sender_emoji)}"><span class="user-name">${r.sender_name}</span></div><div class="friend-actions"><button class="action-btn accept">✓</button><button class="action-btn reject">✗</button></div>`;
    rl.appendChild(c);
    c.querySelector(".accept").addEventListener("click", async function() {
      var ok = await acceptFriendRequest(r);
      if (ok) { refreshDesktopListPanel(); loadFriendsAndChatsList(); }
    });
    c.querySelector(".reject").addEventListener("click", async function() {
      await supabaseClient.from("friend_requests").delete().eq("id", r.id); refreshDesktopListPanel();
    });
  });

  var seen = {};
  var list = (window.__friendsCache || []).filter(function(item) {
    var id = item.profile.id;
    if (seen[id]) return false;
    seen[id] = true; return true;
  });
  if (list.length === 0) {
    fl.innerHTML = '<p style="color:var(--text-dim);font-size:12px;">No friends yet.</p>';
  } else {
    list.forEach(function(item) {
      var f = item.profile, r = item.row;
      var fc = document.createElement("div"); fc.className = "friend-card"; fc.style.marginBottom = "8px";
      fc.innerHTML = `<div class="friend-meta"><span class="av-wrap"><img class="user-avatar" src="${emojiToSVG(f.emoji)}"><i class="pres-dot" data-uid="${f.id}"></i></span><div class="user-info"><span class="user-name">${f.display_name}</span><span class="user-tag">${shortUUID(f.id)}</span></div></div><div class="friend-actions"><button class="action-btn message">💬</button></div>`;
      fl.appendChild(fc);
      fc.querySelector(".message").addEventListener("click", function() { openDesktopChat(f, r); });
    });
  }
  content.replaceChildren(wrap);
  updatePresenceUI();
}

// ============================================================
//  LOGS
// ============================================================
async function loadLogsList() {
  if (!currentUser) return;
  var { data: logs } = await supabaseClient.from("call_logs").select("*").eq("user_id", currentUser.id).order("created_at", { ascending: false });
  var c = document.getElementById("m-logs-list"); if (!c) return;
  c.innerHTML = "";
  if (!logs || logs.length === 0) { c.innerHTML = '<p style="color:var(--text-dim);font-size:12px;text-align:center;padding-top:40px;">Logs clear.</p>'; return; }
  logs.forEach(function(log) {
    var t = new Date(log.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    var d = log.duration > 0 ? Math.floor(log.duration / 60) + "m " + (log.duration % 60) + "s" : "No Answer";
    if (log.status === "rejected") d = "Declined";
    var card = document.createElement("div"); card.className = "log-card";
    card.innerHTML = `<div style="display:flex;align-items:center;gap:12px;"><img class="user-avatar" src="${emojiToSVG(log.peer_emoji)}" style="width:34px;height:34px;"><div><span style="font-size:14px;font-weight:600;display:block;">${log.peer_name}</span><span style="font-size:11px;color:var(--text-dim);">${log.direction.toUpperCase()} • ${log.call_type.toUpperCase()}</span></div></div><div style="text-align:right;"><span style="font-size:12px;font-weight:600;color:var(--accent);display:block;">${d}</span><span style="font-size:10px;color:var(--text-dim);">${t}</span></div>`;
    c.appendChild(card);
  });
}

// ============================================================
//  RINGTONE + DRAG
// ============================================================
function buildRinging() {
  if (ringtoneSynth) return;
  try {
    var echo = new Tone.FeedbackDelay("8n", 0.3).toDestination();
    echo.wet.value = 0.28;
    ringtoneSynth = new Tone.PolySynth(Tone.FMSynth).connect(echo);
    ringtoneSynth.set({
      harmonicity: 3.01, modulationIndex: 1.4,
      oscillator: { type: "sine" },
      envelope: { attack: 0.005, decay: 0.7, sustain: 0, release: 0.9 },
      modulation: { type: "sine" },
      modulationEnvelope: { attack: 0.002, decay: 0.35, sustain: 0, release: 0.3 }
    });
    ringtoneSynth.volume.value = -9;
  } catch (e) { ringtoneSynth = null; }
}
// mode "in"  = soft bell arpeggio (someone is calling you)
// mode "out" = gentle two-note ding-dong (you are calling)
function startRingtone(mode) {
  try {
    killRingtone();
    Tone.start(); buildRinging();
    var out = mode === "out";
    var play = function() {
      if (!ringtoneSynth) return;
      var n = Tone.now();
      if (out) {
        ringtoneSynth.triggerAttackRelease("A4", "8n", n, 0.7);
        ringtoneSynth.triggerAttackRelease("E5", "8n", n + 0.24, 0.7);
      } else {
        ["E5", "G#5", "B5", "E6"].forEach(function(note, i) {
          ringtoneSynth.triggerAttackRelease(note, "16n", n + i * 0.14, 0.8);
        });
      }
    };
    play();
    ringtoneInterval = setInterval(play, out ? 3000 : 2400);
  } catch (e) {}
}
function killRingtone() {
  if (ringtoneInterval) { clearInterval(ringtoneInterval); ringtoneInterval = null; }
  try { if (ringtoneSynth) ringtoneSynth.releaseAll(); } catch (e) {}
}

(function(el) {
  if (!el) return;
  var p1=0,p2=0,p3=0,p4=0;
  el.onmousedown = down; el.ontouchstart = down;
  function down(e) {
    e = e || window.event;
    var x = e.type === "touchstart" ? e.touches[0].clientX : e.clientX;
    var y = e.type === "touchstart" ? e.touches[0].clientY : e.clientY;
    p3 = x; p4 = y;
    document.onmouseup = up; document.ontouchend = up;
    document.onmousemove = move; document.ontouchmove = move;
  }
  function move(e) {
    e = e || window.event;
    var x = e.type === "touchmove" ? e.touches[0].clientX : e.clientX;
    var y = e.type === "touchmove" ? e.touches[0].clientY : e.clientY;
    p1 = p3 - x; p2 = p4 - y; p3 = x; p4 = y;
    var t = el.offsetTop - p2, l = el.offsetLeft - p1;
    var par = el.parentElement;
    if (t < 10) t = 10; if (l < 10) l = 10;
    if (t + el.clientHeight > par.clientHeight - 10) t = par.clientHeight - el.clientHeight - 10;
    if (l + el.clientWidth > par.clientWidth - 10) l = par.clientWidth - el.clientWidth - 10;
    el.style.top = t + "px"; el.style.left = l + "px";
  }
  function up() { document.onmouseup = null; document.ontouchend = null; document.onmousemove = null; document.ontouchmove = null; }
})(document.getElementById("local-video-container"));

// ============================================================
//  CALL BINDS — AUDIO, VIDEO & SCREEN SHARE
// ============================================================
bind("btn-call-mute", "click", async function() {
  var btn = this;
  var a = localStream ? localStream.getAudioTracks() : [];
  if (a.length > 0) {
    a[0].enabled = !a[0].enabled;
    btn.classList.toggle("muted", !a[0].enabled);
    btn.title = a[0].enabled ? "Mute Mic" : "Unmute Mic";
    showToast(a[0].enabled ? "Microphone on" : "Microphone muted", "success");
    return;
  }
  // joined without a mic: turn it on now
  if (!peerConnection || btn.getAttribute("data-busy")) return;
  btn.setAttribute("data-busy", "1");
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw { name: "SecurityError" };
    var ms = await navigator.mediaDevices.getUserMedia({ audio: true });
    var tr = ms.getAudioTracks()[0];
    var at = peerConnection.getTransceivers().find(function(t) {
      return t.receiver && t.receiver.track && t.receiver.track.kind === "audio" && t.sender;
    });
    if (at) {
      await at.sender.replaceTrack(tr);
      var cd = at.currentDirection;
      if (cd !== "sendrecv" && cd !== "sendonly") {
        at.direction = "sendrecv";
        if (cd !== null && cd !== undefined) await renegotiateNow();
      }
    } else {
      peerConnection.addTrack(tr, ms);
      await renegotiateNow();
    }
    if (!localStream) localStream = new MediaStream();
    localStream.addTrack(tr);
    btn.classList.remove("muted"); btn.title = "Mute Mic";
    showToast("Microphone on", "success");
  } catch (e) {
    showToast(mediaErrText(e, "Microphone"), "error");
  }
  btn.removeAttribute("data-busy");
});
bind("btn-call-end", "click", terminateCall);
bind("btn-call-reject", "click", rejectIncoming);
bind("m-btn-voice", "click", function() { initCall("voice"); });
bind("m-btn-video", "click", function() { initCall("video"); });
bind("d-btn-voice", "click", function() { initCall("voice"); });
bind("d-btn-video", "click", function() { initCall("video"); });

bind("btn-call-share", "click", async function() {
  if (!peerConnection || !activeCallId) return;
  if (isScreenSharing) { await stopScreenShare(); return; }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    showToast("Screen sharing is not supported on this device/browser", "error");
    return;
  }
  try {
    var stream = await navigator.mediaDevices.getDisplayMedia({ video: { cursor: "always", width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 15 } }, audio: false });
    await attachScreenStream(stream, true);
  } catch (e) {
    if (screenStream && !isScreenSharing) { screenStream.getTracks().forEach(function(t) { t.stop(); }); screenStream = null; }
    if (e.name !== "NotAllowedError") showToast("Screen share failed: " + e.message, "error");
  }
});

function getVideoTransceiver() {
  if (!peerConnection) return null;
  return peerConnection.getTransceivers().find(function(t) {
    return t.receiver && t.receiver.track && t.receiver.track.kind === "video" && t.sender;
  }) || null;
}

async function renegotiateNow() {
  for (var i = 0; i < 20 && peerConnection.signalingState !== "stable"; i++) {
    await new Promise(function(r) { setTimeout(r, 150); });
  }
  var offer = await peerConnection.createOffer();
  await peerConnection.setLocalDescription(offer);
  myOfferSdp = offer.sdp;
  var res = await supabaseClient.from("calls").update({ offer: { type: offer.type, sdp: offer.sdp } }).eq("id", activeCallId);
  if (res.error) showToast("Screen share signal failed: " + friendlyDbError(res.error), "error");
}


// ---------- screen-share signal + self-diagnosis ----------
function sendShareSignal(on) {
  try {
    if (activeCallChannel) activeCallChannel.send({ type: "broadcast", event: "share", payload: { on: !!on } });
  } catch (_) {}
}

async function videoStats() {
  var out = { sentBytes: 0, recvPackets: 0, decodedFrames: 0 };
  if (!peerConnection) return out;
  try {
    var rep = await peerConnection.getStats();
    rep.forEach(function(r) {
      var kind = r.kind || r.mediaType;
      if (kind !== "video") return;
      if (r.type === "outbound-rtp") out.sentBytes += r.bytesSent || 0;
      if (r.type === "inbound-rtp") { out.recvPackets += r.packetsReceived || 0; out.decodedFrames += r.framesDecoded || 0; }
    });
  } catch (_) {}
  return out;
}

function handleRemoteShare(p) {
  if (!p || !peerConnection) return;
  var vp = document.getElementById("call-video-viewports");
  if (p.on) {
    // rescue: make sure the incoming video track is really inside the remote stream
    peerConnection.getReceivers().forEach(function(r) {
      if (r.track && r.track.kind === "video" && remoteStream && !remoteStream.getTracks().some(function(x) { return x.id === r.track.id; })) {
        remoteStream.addTrack(r.track);
      }
    });
    showRemoteVideo();
    setTimeout(showRemoteVideo, 1500);
    showToast("Your friend is sharing their screen", "success");
    setTimeout(async function() {
      if (!peerConnection) return;
      var st = await videoStats();
      console.log("[screen-share] receiver stats", st);
      if (st.recvPackets === 0) showToast("Screen video is not reaching this device (network/firewall).", "error");
      else if (st.decodedFrames === 0) showToast("Screen video arrives but this browser/device cannot decode it.", "error");
    }, 4500);
  } else if (vp && activeCallType !== "video" && !isScreenSharing) {
    vp.classList.add("hidden");
  }
}

async function attachScreenStream(stream, renegotiate) {
  screenStream = stream;
  var screenTrack = stream.getVideoTracks()[0];
  var vt = getVideoTransceiver();
  var needNego = false;
  try { screenTrack.contentHint = "detail"; } catch (_) {}
  if (vt) {
    // normal case: the call already has a video lane, just put the screen into it (no new negotiation)
    await vt.sender.replaceTrack(screenTrack);
    try {
      var prm = vt.sender.getParameters();
      if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}];
      prm.encodings[0].maxBitrate = 2000000;
      await vt.sender.setParameters(prm);
    } catch (_) {}
    var cd = vt.currentDirection;
    if (cd !== "sendrecv" && cd !== "sendonly") {
      vt.direction = "sendrecv";
      needNego = (cd !== null && cd !== undefined);
    }
  } else {
    peerConnection.addTrack(screenTrack, stream);
    needNego = true;
  }
  if (needNego && renegotiate) await renegotiateNow();
  document.getElementById("call-video-viewports").classList.remove("hidden");
  document.getElementById("local-video").srcObject = stream;
  document.getElementById("local-video-container").classList.remove("hidden");
  document.getElementById("local-video-container").classList.add("sharing");
  document.getElementById("btn-call-share").classList.add("active");
  isScreenSharing = true;
  screenTrack.onended = function() { stopScreenShare(); };
  showToast("Screen sharing active", "success");
  sendShareSignal(true);
  setTimeout(async function() {
    if (!isScreenSharing || !peerConnection) return;
    var st = await videoStats();
    console.log("[screen-share] sender stats", st);
    if (st.sentBytes === 0) showToast("Your screen is not being sent. Check the connection and try again.", "error");
  }, 4500);
}

async function stopScreenShare() {
  if (!isScreenSharing) return;
  if (screenStream) {
    screenStream.getTracks().forEach(function(t) { t.stop(); });
    screenStream = null;
  }
  var camTrack = (localStream && localStream.getVideoTracks().length > 0) ? localStream.getVideoTracks()[0] : null;
  var vt = getVideoTransceiver();
  if (vt) {
    try { await vt.sender.replaceTrack(camTrack); } catch (_) {}
  }
  var box = document.getElementById("local-video-container");
  var vp = document.getElementById("call-video-viewports");
  if (camTrack) {
    document.getElementById("local-video").srcObject = localStream;
    box.classList.remove("hidden");
    vp.classList.remove("hidden");
  } else {
    document.getElementById("local-video").srcObject = null;
    box.classList.add("hidden");
    if (activeCallType !== "video" && (!remoteStream || remoteStream.getVideoTracks().length === 0)) vp.classList.add("hidden");
  }
  box.classList.remove("sharing");
  document.getElementById("btn-call-share").classList.remove("active");
  isScreenSharing = false;
  sendShareSignal(false);
  showToast("Screen sharing stopped", "success");
}

// ============================================================
//  CALL FLOW (AUDIO, VIDEO & SCREEN SHARE)
// ============================================================
async function checkExistingIncomingCalls() {
  if (!currentUser) return;
  var { data: cs } = await supabaseClient.from("calls").select("*").eq("callee_id", currentUser.id).eq("status", "dialing").order("created_at", { ascending: false }).limit(1);
  if (cs && cs.length > 0 && !activeCallId) { activeCallId = cs[0].id; activeCallRecord = cs[0]; presentIncomingRing(cs[0]); }
}

function buildLocalStream(opts) {
  var tracks = [];
  if (opts && opts.audioTrack) tracks.push(opts.audioTrack);
  if (opts && opts.videoTrack) tracks.push(opts.videoTrack);
  return new MediaStream(tracks);
}

function applyLocalMediaUI(type) {
  var vp = document.getElementById("call-video-viewports");
  var box = document.getElementById("local-video-container");
  var lv = document.getElementById("local-video");
  var hasCam = !!localStream && localStream.getVideoTracks().length > 0;
  if (type === "video") vp.classList.remove("hidden");
  if (hasCam) { lv.srcObject = localStream; box.classList.remove("hidden"); vp.classList.remove("hidden"); }
  else { lv.srcObject = null; box.classList.add("hidden"); }
  var noMic = !localStream || localStream.getAudioTracks().length === 0;
  var mb = document.getElementById("btn-call-mute");
  mb.classList.toggle("muted", noMic);
  mb.title = noMic ? "Joined without mic" : "Mute Mic";
  document.getElementById("btn-call-share").classList.remove("hidden");
}

function waitForPeerConnected(ms) {
  return new Promise(function(resolve) {
    var t0 = Date.now();
    (function poll() {
      if (!peerConnection) { resolve(false); return; }
      var st = peerConnection.iceConnectionState;
      if (st === "connected" || st === "completed") { resolve(true); return; }
      if (Date.now() - t0 > ms) { resolve(false); return; }
      setTimeout(poll, 300);
    })();
  });
}

function showRemoteVideo() {
  var vp = document.getElementById("call-video-viewports");
  var rv = document.getElementById("remote-video");
  if (vp) vp.classList.remove("hidden");
  if (rv) {
    rv.muted = true;
    rv.srcObject = remoteStream;
    var pr = rv.play();
    if (pr && pr.catch) pr.catch(function() {});
  }
  var ra = document.getElementById("remote-audio");
  if (ra && ra.srcObject !== remoteStream) {
    ra.srcObject = remoteStream;
    var pa = ra.play();
    if (pa && pa.catch) pa.catch(function() {});
  }
}

function setupPeerConnection(isCaller, type) {
  remoteStream = new MediaStream();
  var rv = document.getElementById("remote-video");
  if (rv) { rv.muted = true; rv.srcObject = remoteStream; }
  var ra = document.getElementById("remote-audio");
  if (ra) {
    ra.srcObject = remoteStream;
    var pa0 = ra.play();
    if (pa0 && pa0.catch) pa0.catch(function() {});
  }

  peerConnection = new RTCPeerConnection(rtcConfiguration);
  if (localStream) {
    localStream.getTracks().forEach(function(t) { peerConnection.addTrack(t, localStream); });
  }
  if (isCaller) {
    if (!localStream || localStream.getAudioTracks().length === 0) peerConnection.addTransceiver("audio", { direction: "sendrecv" });
    // always reserve a two-way video lane (even for voice calls) so screen share can start any time
    if (!localStream || localStream.getVideoTracks().length === 0) peerConnection.addTransceiver("video", { direction: "sendrecv" });
  }
  peerConnection.ontrack = function(e) {
    var tracks = (e.streams && e.streams[0]) ? e.streams[0].getTracks() : (e.track ? [e.track] : []);
    tracks.forEach(function(tr) {
      if (!remoteStream.getTracks().some(function(existing) { return existing.id === tr.id; })) remoteStream.addTrack(tr);
    });
    if (e.track && e.track.kind === "video") {
      var vtr = e.track;
      vtr.onunmute = function() { showRemoteVideo(); };
      if (!vtr.muted || activeCallType === "video") showRemoteVideo();
    }
  };
  return peerConnection;
}

// ============================================================
//  PRE-CALL LOBBY (mic / camera / screen check before joining)
// ============================================================
var pre = null;
function preEl(id) { return document.getElementById(id); }

function mediaErrText(e, label) {
  var n = e && e.name;
  if (n === "NotAllowedError" || n === "SecurityError") return label + " permission is blocked. Allow it in your browser/site settings, or join without it.";
  if (n === "NotFoundError" || n === "OverconstrainedError") return "No " + label.toLowerCase() + " found on this device. You can still join without it.";
  if (n === "NotReadableError" || n === "AbortError") return label + " is busy or used by another app. You can still join without it.";
  return label + " could not be started" + (e && e.message ? " (" + e.message + ")" : "") + ". You can still join without it.";
}

function stopPreMeter(p) {
  if (p.raf) { cancelAnimationFrame(p.raf); p.raf = null; }
  if (p.ctx) { try { p.ctx.close(); } catch (_) {} p.ctx = null; }
  var fill = preEl("precall-meter"); if (fill) fill.style.width = "0%";
}

function startPreMeter(p) {
  stopPreMeter(p);
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !p.audioTrack) return;
    p.ctx = new AC();
    if (p.ctx.resume) p.ctx.resume();
    var src = p.ctx.createMediaStreamSource(new MediaStream([p.audioTrack]));
    var an = p.ctx.createAnalyser(); an.fftSize = 256; src.connect(an);
    var data = new Uint8Array(an.fftSize);
    var fill = preEl("precall-meter");
    (function loop() {
      if (pre !== p || !p.ctx) return;
      an.getByteTimeDomainData(data);
      var sum = 0;
      for (var i = 0; i < data.length; i++) { var v = (data[i] - 128) / 128; sum += v * v; }
      var rms = Math.sqrt(sum / data.length);
      fill.style.width = Math.min(100, Math.round(rms * 300)) + "%";
      p.raf = requestAnimationFrame(loop);
    })();
  } catch (_) {}
}

function renderPreCall() {
  var p = pre; if (!p) return;
  var mic = preEl("precall-mic"), cam = preEl("precall-cam"), scr = preEl("precall-screen");
  var isVideo = p.type === "video";

  mic.classList.toggle("on", !!p.audioTrack);
  mic.classList.toggle("bad", !!p.msg.mic && !p.audioTrack);
  mic.disabled = p.micBusy;
  preEl("precall-mic-state").innerText = p.micBusy ? "..." : (p.audioTrack ? "On" : "Off");

  cam.classList.toggle("on", !!p.videoTrack);
  cam.classList.toggle("bad", !!p.msg.cam && !p.videoTrack);
  cam.disabled = p.camBusy || !isVideo;
  preEl("precall-cam-state").innerText = !isVideo ? "Voice call" : (p.camBusy ? "..." : (p.videoTrack ? "On" : "Off"));

  scr.classList.toggle("on", !!p.screenStream);
  scr.classList.toggle("screen-on", !!p.screenStream);
  scr.disabled = p.screenBusy;
  preEl("precall-screen-state").innerText = p.screenBusy ? "..." : (p.screenStream ? "Share on join" : "Off");

  var stream = p.screenStream || p.camStream || null;
  var key = p.screenStream ? "s" + p.screenStream.id : (p.camStream ? "c" + p.camStream.id : "");
  var v = preEl("precall-video");
  if (key !== p.key) {
    v.srcObject = stream; p.key = key;
    if (stream && v.play) v.play().catch(function() {});
  }
  preEl("precall-preview").classList.toggle("screen", !!p.screenStream);
  var ph = preEl("precall-placeholder");
  ph.classList.toggle("hidden", !!stream);
  ph.innerText = isVideo ? "Camera is off" : "Voice call: camera not used";

  var lines = [];
  if (p.msg.mic) lines.push(p.msg.mic);
  if (p.msg.cam) lines.push(p.msg.cam);
  if (p.msg.screen) lines.push(p.msg.screen);
  if (!p.audioTrack && !p.msg.mic) lines.push("You will join with your mic OFF.");
  if (isVideo && !p.videoTrack && !p.msg.cam) lines.push("You will join with your camera OFF.");
  if (p.screenStream) lines.push("Check the preview above. This exact screen will be shared when you join.");
  var st = preEl("precall-status");
  st.style.whiteSpace = "pre-line";
  st.textContent = lines.join("\n");
}

async function preSetMic(on) {
  var p = pre; if (!p || p.micBusy) return;
  if (!on) {
    stopPreMeter(p);
    if (p.audioTrack) p.audioTrack.stop();
    p.audioTrack = null; p.msg.mic = "";
    renderPreCall(); return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    p.msg.mic = "Microphone is not available here (the site needs HTTPS)."; renderPreCall(); return;
  }
  p.micBusy = true; renderPreCall();
  try {
    var s = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (pre !== p) { s.getTracks().forEach(function(t) { t.stop(); }); return; }
    p.audioTrack = s.getAudioTracks()[0]; p.msg.mic = "";
    startPreMeter(p);
  } catch (e) { p.audioTrack = null; p.msg.mic = mediaErrText(e, "Microphone"); }
  p.micBusy = false;
  if (pre === p) renderPreCall();
}

async function preSetCam(on) {
  var p = pre; if (!p || p.camBusy || p.type !== "video") return;
  if (!on) {
    if (p.videoTrack) p.videoTrack.stop();
    p.videoTrack = null; p.camStream = null; p.msg.cam = "";
    renderPreCall(); return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    p.msg.cam = "Camera is not available here (the site needs HTTPS)."; renderPreCall(); return;
  }
  p.camBusy = true; renderPreCall();
  try {
    var s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 } } });
    if (pre !== p) { s.getTracks().forEach(function(t) { t.stop(); }); return; }
    p.videoTrack = s.getVideoTracks()[0]; p.camStream = new MediaStream([p.videoTrack]); p.msg.cam = "";
  } catch (e) { p.videoTrack = null; p.camStream = null; p.msg.cam = mediaErrText(e, "Camera"); }
  p.camBusy = false;
  if (pre === p) renderPreCall();
}

async function preToggleScreen() {
  var p = pre; if (!p || p.screenBusy) return;
  if (p.screenStream) {
    p.screenStream.getTracks().forEach(function(t) { t.stop(); });
    p.screenStream = null; p.msg.screen = "";
    renderPreCall(); return;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
    p.msg.screen = "Screen sharing is not supported on this device/browser."; renderPreCall(); return;
  }
  p.screenBusy = true; renderPreCall();
  try {
    var s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
    if (pre !== p) { s.getTracks().forEach(function(t) { t.stop(); }); return; }
    p.screenStream = s; p.msg.screen = "";
    s.getVideoTracks()[0].onended = function() {
      if (pre === p && p.screenStream === s) { p.screenStream = null; renderPreCall(); }
    };
  } catch (e) {
    p.msg.screen = e && e.name === "NotAllowedError" ? "Screen selection was cancelled." : "Screen share failed: " + (e && e.message ? e.message : "unknown error");
  }
  p.screenBusy = false;
  if (pre === p) renderPreCall();
}

async function openPreCall(type, role, onConfirm) {
  closePreCall(true);
  var p = pre = {
    type: type, role: role, onConfirm: onConfirm,
    audioTrack: null, videoTrack: null, camStream: null, screenStream: null,
    micBusy: false, camBusy: false, screenBusy: false, msg: {}, ctx: null, raf: null, key: "x"
  };
  preEl("precall-title").innerText = role === "incoming" ? "Join Call" : "Start Call";
  preEl("precall-sub").innerText = (role === "incoming" ? "Incoming " : "") + (type === "video" ? "video" : "voice") + " call. Set up your devices first. You can join with mic and camera off.";
  preEl("precall-join").innerText = role === "incoming" ? "Join" : "Start";
  if (role === "incoming") killRingtone();
  preEl("precall-modal").classList.remove("hidden");
  renderPreCall();
  await preSetMic(true);
  if (pre === p && type === "video") await preSetCam(true);
}

function confirmPreCall() {
  var p = pre;
  if (!p || p.micBusy || p.camBusy || p.screenBusy) return;
  stopPreMeter(p);
  pre = null;
  preEl("precall-modal").classList.add("hidden");
  preEl("precall-video").srcObject = null;
  p.onConfirm({ audioTrack: p.audioTrack, videoTrack: p.videoTrack, screenStream: p.screenStream });
}

function closePreCall(stopTracks) {
  var modal = preEl("precall-modal");
  if (modal) modal.classList.add("hidden");
  var p = pre;
  if (!p) return;
  stopPreMeter(p);
  if (stopTracks) {
    if (p.audioTrack) p.audioTrack.stop();
    if (p.videoTrack) p.videoTrack.stop();
    if (p.screenStream) p.screenStream.getTracks().forEach(function(t) { t.stop(); });
  }
  pre = null;
  var v = preEl("precall-video"); if (v) v.srcObject = null;
}

bind("precall-mic", "click", function() { if (pre) preSetMic(!pre.audioTrack); });
bind("precall-cam", "click", function() { if (pre && pre.type === "video") preSetCam(!pre.videoTrack); });
bind("precall-screen", "click", preToggleScreen);
bind("precall-cancel", "click", function() { closePreCall(true); });
bind("precall-join", "click", confirmPreCall);

function initCall(type) {
  if (!activeChatFriendId) { showToast("Open a chat first", "error"); return; }
  if (activeCallId) { showToast("You are already in a call", "error"); return; }
  openPreCall(type, "outgoing", function(opts) { startOutgoingCall(type, opts); });
}

async function startOutgoingCall(type, opts) {
  activeCallType = type;
  showCallUI(type, "outgoing", activeChatFriendId);
  startRingtone("out");
  processedCallerCandidates = 0; processedCalleeCandidates = 0;
  myOfferSdp = ""; myAnswerSdp = ""; lastRemoteOfferSdp = ""; lastRemoteAnswerSdp = "";
  try {
    localStream = buildLocalStream(opts);
    applyLocalMediaUI(type);
    setupPeerConnection(true, type);
    if (opts.screenStream) await attachScreenStream(opts.screenStream, false);

    var buf = [];
    var offer = await peerConnection.createOffer();
    await peerConnection.setLocalDescription(offer);
    myOfferSdp = offer.sdp;
    var { data: created, error } = await supabaseClient.from("calls").insert({
      caller_id: currentUser.id, callee_id: activeChatFriendId, caller_name: currentUserData.display_name, caller_emoji: currentUserData.emoji,
      call_type: type, status: "dialing", offer: { type: offer.type, sdp: offer.sdp }, caller_candidates: [], callee_candidates: []
    }).select().single();
    if (error || !created) throw new Error(error ? friendlyDbError(error) : "init failed");
    activeCallId = created.id; activeCallRecord = created;
    peerConnection.onicecandidate = async function(ev) {
      if (ev.candidate && activeCallId) {
        buf.push(ev.candidate.toJSON());
        await supabaseClient.from("calls").update({ caller_candidates: buf }).eq("id", activeCallId);
      }
    };
    subscribeCall(activeCallId, "outgoing");
    ringTimeout = setTimeout(function() {
      if (activeCallId && !callStartTime && activeCallRecord && activeCallRecord.status === "dialing") {
        showToast("No answer", "error");
        terminateCall();
      }
    }, 45000);
  } catch (e) {
    console.error(e);
    if (opts && opts.screenStream) opts.screenStream.getTracks().forEach(function(t) { t.stop(); });
    showToast("Call error: " + (e.message || "network error"), "error");
    resetCallUI();
  }
}

function presentIncomingRing(call) {
  document.getElementById("incoming-caller-name").innerText = call.caller_name;
  document.getElementById("incoming-caller-avatar").src = emojiToSVG(call.caller_emoji);
  document.getElementById("incoming-call-type").innerText = call.call_type.toUpperCase() + " CALL";
  document.getElementById("incoming-call-modal").classList.remove("hidden");
  startRingtone("in");
  subscribeCall(call.id, "incoming");
  document.getElementById("btn-call-accept").onclick = function() {
    openPreCall(call.call_type, "incoming", function(opts) { acceptCall(call, opts); });
  };
}

async function acceptCall(call, opts) {
  activeCallType = call.call_type;
  document.getElementById("incoming-call-modal").classList.add("hidden");
  killRingtone();
  showCallUI(call.call_type, "incoming", call.caller_id);
  document.getElementById("call-status-label").innerText = "Establishing...";
  processedCallerCandidates = 0; processedCalleeCandidates = 0;
  try {
    localStream = buildLocalStream(opts);
    applyLocalMediaUI(call.call_type);
    setupPeerConnection(false, call.call_type);
    var buf = [];
    peerConnection.onicecandidate = async function(ev) {
      if (ev.candidate && activeCallId) {
        buf.push(ev.candidate.toJSON());
        await supabaseClient.from("calls").update({ callee_candidates: buf }).eq("id", activeCallId);
      }
    };
    lastRemoteOfferSdp = call.offer.sdp;
    await peerConnection.setRemoteDescription(new RTCSessionDescription(call.offer));
    peerConnection.getTransceivers().forEach(function(t) {
      if (t.receiver && t.receiver.track && t.sender && !t.sender.track) {
        try { t.direction = "sendrecv"; } catch (_) {}
      }
    });
    var ex = call.caller_candidates || [];
    for (var i = 0; i < ex.length; i++) {
      try { await peerConnection.addIceCandidate(new RTCIceCandidate(ex[i])); processedCallerCandidates++; } catch (e) {}
    }
    var ans = await peerConnection.createAnswer();
    await peerConnection.setLocalDescription(ans);
    myAnswerSdp = ans.sdp;
    await supabaseClient.from("calls").update({ status: "accepted", answer: { type: ans.type, sdp: ans.sdp } }).eq("id", call.id);
    document.getElementById("call-status-label").innerText = "Encrypted";
    beginTimer();
    if (opts && opts.screenStream) {
      waitForPeerConnected(8000).then(function() {
        if (peerConnection && activeCallId === call.id && !isScreenSharing) {
          attachScreenStream(opts.screenStream, true).catch(function(err) { showToast("Screen share failed: " + err.message, "error"); });
        }
      });
    }
  } catch (e) {
    console.error(e);
    if (opts && opts.screenStream) opts.screenStream.getTracks().forEach(function(t) { t.stop(); });
    showToast("Could not join call: " + (e.message || "error"), "error");
    rejectIncoming();
  }
}

function subscribeCall(callId, role) {
  if (activeCallChannel) supabaseClient.removeChannel(activeCallChannel);
  activeCallChannel = supabaseClient.channel("call-" + callId)
    .on("broadcast", { event: "share" }, function(m) { handleRemoteShare(m.payload); })
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "calls", filter: "id=eq." + callId }, async function(p) {
      var d = p.new; if (!d) return; activeCallRecord = d;
      if (d.status === "rejected") {
        if (role === "outgoing") { await createLog(d.call_type, "outgoing", d.callee_id, "rejected", 0); showToast("Call declined", "error"); }
        resetCallUI(); return;
      }
      if (d.status === "ended") {
        killRingtone(); document.getElementById("incoming-call-modal").classList.add("hidden");
        if (role === "incoming" && callStartTime) await createLog(d.call_type, "incoming", d.caller_id, "answered", calcDur());
        resetCallUI(); return;
      }
      // Handle the answer / mid-call (screen-share) renegotiation.
      // We compare against the exact SDP text we sent ourselves, NOT peerConnection.localDescription
      // (localDescription gets ICE candidates added, so it never equals what was stored in the DB).
      if (d.status === "accepted" && peerConnection) {
        if (d.offer && d.offer.sdp !== myOfferSdp && d.offer.sdp !== lastRemoteOfferSdp) {
          lastRemoteOfferSdp = d.offer.sdp;
          try {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(d.offer));
            var reAns = await peerConnection.createAnswer();
            await peerConnection.setLocalDescription(reAns);
            myAnswerSdp = reAns.sdp;
            var ur = await supabaseClient.from("calls").update({ answer: { type: reAns.type, sdp: reAns.sdp } }).eq("id", callId);
            if (ur.error) showToast("Call signal failed: " + friendlyDbError(ur.error), "error");
          } catch (_) {}
        } else if (d.answer && d.answer.sdp !== myAnswerSdp && d.answer.sdp !== lastRemoteAnswerSdp && peerConnection.signalingState === "have-local-offer") {
          lastRemoteAnswerSdp = d.answer.sdp;
          try {
            await peerConnection.setRemoteDescription(new RTCSessionDescription(d.answer));
            killRingtone(); document.getElementById("call-status-label").innerText = "Encrypted";
            beginTimer();
            if (isScreenSharing) setTimeout(function() { sendShareSignal(true); }, 800);
          } catch (_) {}
        }
      }
      if (role === "outgoing") {
        var cc = d.callee_candidates || [];
        while (processedCalleeCandidates < cc.length && peerConnection && peerConnection.remoteDescription) {
          try { await peerConnection.addIceCandidate(new RTCIceCandidate(cc[processedCalleeCandidates])); } catch (e) {}
          processedCalleeCandidates++;
        }
      } else {
        var ac = d.caller_candidates || [];
        while (processedCallerCandidates < ac.length && peerConnection && peerConnection.remoteDescription) {
          try { await peerConnection.addIceCandidate(new RTCIceCandidate(ac[processedCallerCandidates])); } catch (e) {}
          processedCallerCandidates++;
        }
      }
    }).subscribe();
}

async function rejectIncoming() {
  killRingtone(); document.getElementById("incoming-call-modal").classList.add("hidden");
  if (activeCallId) await supabaseClient.from("calls").update({ status: "rejected" }).eq("id", activeCallId);
  resetCallUI();
}
async function terminateCall() {
  killRingtone();
  if (isScreenSharing) await stopScreenShare();
  if (activeCallId && activeCallRecord) {
    var d = activeCallRecord, dur = calcDur();
    var dir = d.caller_id === currentUser.id ? "outgoing" : "incoming";
    var pid = dir === "outgoing" ? d.callee_id : d.caller_id;
    await supabaseClient.from("calls").update({ status: "ended" }).eq("id", activeCallId);
    await createLog(d.call_type, dir, pid, dur > 0 ? "answered" : "missed", dur);
  }
  resetCallUI();
}
function beginTimer() {
  if (ringTimeout) { clearTimeout(ringTimeout); ringTimeout = null; }
  if (callStartTime) return;
  callStartTime = Date.now();
  var td = document.getElementById("call-timer"); td.classList.remove("hidden");
  callTimerInterval = setInterval(function() {
    var s = calcDur();
    td.innerText = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
  }, 1000);
}
function calcDur() { return callStartTime ? Math.floor((Date.now() - callStartTime) / 1000) : 0; }
async function showCallUI(type, dir, target) {
  var { data: f } = await supabaseClient.from("profiles").select("*").eq("id", target).maybeSingle();
  if (f) {
    document.getElementById("call-party-name").innerText = f.display_name;
    document.getElementById("call-party-avatar").src = emojiToSVG(f.emoji);
  }
  document.getElementById("call-status-label").innerText = dir === "outgoing" ? "Contacting..." : "Establishing...";
  document.getElementById("call-screen").classList.remove("hidden");
}
function resetCallUI() {
  killRingtone();
  closePreCall(true);
  if (ringTimeout) { clearTimeout(ringTimeout); ringTimeout = null; }
  myOfferSdp = ""; myAnswerSdp = ""; lastRemoteOfferSdp = ""; lastRemoteAnswerSdp = "";
  if (localStream) { localStream.getTracks().forEach(function(t) { t.stop(); }); localStream = null; }
  if (screenStream) { screenStream.getTracks().forEach(function(t) { t.stop(); }); screenStream = null; }
  if (peerConnection) { peerConnection.close(); peerConnection = null; }
  if (activeCallChannel) { supabaseClient.removeChannel(activeCallChannel); activeCallChannel = null; }
  clearInterval(callTimerInterval); callTimerInterval = null; callStartTime = null;
  isScreenSharing = false;
  activeCallType = null;
  remoteStream = null;
  document.getElementById("call-screen").classList.add("hidden");
  document.getElementById("call-video-viewports").classList.add("hidden");
  document.getElementById("call-timer").classList.add("hidden");
  document.getElementById("call-timer").innerText = "00:00";
  document.getElementById("btn-call-mute").classList.remove("muted");
  document.getElementById("btn-call-share").classList.remove("active");
  document.getElementById("local-video-container").classList.remove("sharing");
  activeCallId = null; activeCallRecord = null;
}
async function createLog(type, dir, peerId, status, dur) {
  if (!currentUser) return;
  var { data: p } = await supabaseClient.from("profiles").select("display_name, emoji").eq("id", peerId).maybeSingle();
  await supabaseClient.from("call_logs").insert({
    user_id: currentUser.id, peer_id: peerId, peer_name: p ? p.display_name : "Unknown",
    peer_emoji: p ? p.emoji : "👤", call_type: type, direction: dir, status: status, duration: dur
  });
  loadLogsList();
}
