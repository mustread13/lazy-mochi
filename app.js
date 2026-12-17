// ============================================================================
// LAZY MOCHI — SHARED APPLICATION LOGIC, CLOUD SYNC & REAL-TIME NOTIFICATIONS
// Powers: index.html, updates.html, genres.html, rankings.html,
//         novel.html, reader.html, and admin.html
// ============================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  browserLocalPersistence,
  setPersistence,
  signInAnonymously,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  onSnapshot,
  increment,
  arrayUnion,
  arrayRemove,
  query,
  orderBy,
  limit
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// ==================== 1. FIREBASE & ADMIN CONFIGURATION ====================
const appId = "lazy-mochi-a23aa";

// Add your registered Admin / Translator email address(es) here (case-insensitive)
const ADMIN_EMAILS = [
  "nabilasarah450@gmail.com"
];

const firebaseConfig = {
  apiKey: "AIzaSyDHNH0uOGNVRYhBWi6xdOtZA-h1t6mhe0I",
  authDomain: "lazy-mochi-a23aa.firebaseapp.com",
  projectId: "lazy-mochi-a23aa",
  storageBucket: "lazy-mochi-a23aa.firebasestorage.app",
  messagingSenderId: "671750397773",
  appId: "1:671750397773:web:ba568297da1739f3366104",
  measurementId: "G-FHJ42P8K0K"
};

let app = null;
let auth = null;
let db = null;
let activeAuthUser = null;
let isSigningIn = false;

let unsubscribeUserDoc = null;
let unsubscribeStats = null;
let unsubscribeComments = null;
let unsubscribeCatalog = null;
let unsubscribeGenres = null;
let unsubscribeReleaseFeed = null;

let liveNovelStats = {};
let liveChapterComments = [];
let authModalMode = "login";

try {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getFirestore(app);
} catch (initErr) {
  console.error("Firebase initialization warning:", initErr);
}

// ==================== 2. CATALOG, GENRES & SHARED STATE ====================
const STATIC_NOVELS = [];
let NOVELS = [...STATIC_NOVELS];
const TRENDING_RANKINGS = [];

const DEFAULT_SITE_GENRES = [
  "Xianxia/Wuxia",
  "Romance",
  "System",
  "Historical",
  "Slice of Life",
  "Comedy",
  "Transmigration"
];

let SITE_GENRES = [...DEFAULT_SITE_GENRES];

const COVER_PRESETS = {
  peach: {
    bg: "linear-gradient(155deg, #F6D5CE 0%, #D9E6DF 52%, #9AB8A8 100%)",
    accent: "#E57A63"
  },
  lavender: {
    bg: "linear-gradient(155deg, #E2D9F3 0%, #F4DCE0 55%, #B8A9C9 100%)",
    accent: "#8C6BB1"
  },
  gold: {
    bg: "linear-gradient(155deg, #F9E4B7 0%, #F3C69F 55%, #C88A55 100%)",
    accent: "#D9822B"
  },
  bamboo: {
    bg: "linear-gradient(155deg, #D4EAD9 0%, #A9CEBA 55%, #65947E 100%)",
    accent: "#4A8B6F"
  }
};

let activeGenre = "All";
let searchQuery = "";
let featuredIndex = 0;
let bookshelf = [];
let currentUser = null;
let themeMode = "light";

let readerState = {
  novelId: null,
  chapterIndex: 0,
  fontSize: 18,
  lineHeight: 1.8,
  showGlossary: true
};

let updatesFilterStatus = "all";
let genresPageActiveTag = "All";
let rankingsPageTab = "views";
let hasRecordedPageView = false;

// Real-Time Notification State
let releaseFeedItems = [];
let readNotifIds = new Set();
let notifFilterTab = "bookshelf"; // 'bookshelf' | 'all'
let initialReleaseSnapshotDone = false;
const knownReleaseIds = new Set();

const AUTH_CACHE_KEY = "lazy_mochi_auth_cache";
const RELEASE_FEED_CACHE_KEY = "lazy_mochi_release_feed";
const READ_NOTIFS_CACHE_KEY = "lazy_mochi_read_notifs";
const NOTIF_TAB_CACHE_KEY = "lazy_mochi_notif_tab";

// ==================== 3. AUTH CACHE, ADMIN CHECK & HELPERS ====================
function saveAuthCache(userObj) {
  try {
    if (userObj && userObj.uid && userObj.email) {
      localStorage.setItem(
        AUTH_CACHE_KEY,
        JSON.stringify({
          uid: userObj.uid,
          email: userObj.email,
          displayName: userObj.name || userObj.displayName || userObj.email.split("@")[0]
        })
      );
    } else {
      localStorage.removeItem(AUTH_CACHE_KEY);
    }
  } catch (e) {}
}

function hydrateAuthFromCache() {
  try {
    const raw = localStorage.getItem(AUTH_CACHE_KEY);
    if (!raw) return;
    const cached = JSON.parse(raw);
    if (cached && cached.uid && cached.email) {
      currentUser = {
        uid: cached.uid,
        name: cached.displayName || cached.email.split("@")[0],
        email: cached.email
      };
    }
  } catch (e) {}
}

function isCurrentUserAdmin() {
  if (!currentUser || !currentUser.email) return false;
  const userEmail = String(currentUser.email).trim().toLowerCase();
  return ADMIN_EMAILS.some(
    allowed => String(allowed || "").trim().toLowerCase() === userEmail
  );
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function getQueryParams() {
  return new URLSearchParams(window.location.search);
}

function getNovelUrl(novelId) {
  return `novel.html?id=${encodeURIComponent(novelId)}`;
}

function getReaderUrl(novelId, chapterIndex = 0, chapterNum = null) {
  if (chapterNum !== null && chapterNum !== undefined) {
    return `reader.html?id=${encodeURIComponent(novelId)}&novel=${encodeURIComponent(novelId)}&ch=${encodeURIComponent(chapterIndex)}&num=${encodeURIComponent(chapterNum)}`;
  }
  return `reader.html?id=${encodeURIComponent(novelId)}&novel=${encodeURIComponent(novelId)}&ch=${encodeURIComponent(chapterIndex)}`;
}

function formatRelativeTime(timestamp) {
  const ts = Number(timestamp || 0);
  if (!ts) return "Just now";
  const diffSec = Math.max(1, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" });
}

function showToast(message) {
  const container = document.getElementById("toastContainer");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className =
    "toast-enter px-4 py-2.5 rounded-xl bg-[#2A2320] dark:bg-[#322C38] text-white text-xs font-semibold shadow-lg border border-white/10 max-w-sm";
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 4200);
}

function getHomeGenreFilters() {
  return ["All", ...SITE_GENRES, "Completed"];
}

// ==================== 4. SLEEPING BLACK CAT SVG & COVER VISUALS ====================
function getMochiCatSvg(className = "w-12 h-9 inline-block") {
  return `
    <svg viewBox="0 0 120 92" class="${className}" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="Lazy Mochi Black Cat Icon">
      <path d="M46 58C46 40 65 30 85 33C103 36 112 50 110 66C108 77 97 82 81 82H48C38 82 32 76 34 67C35 61 40 58 46 58Z" fill="#323034" stroke="#1E1C20" stroke-width="3" stroke-linecap="round"/>
      <path d="M68 37C81 36 94 41 101 50" stroke="#574B46" stroke-width="3" stroke-linecap="round" opacity="0.65"/>
      <path d="M106 64C112 69 110 81 97 82C86 83 80 77 82 71C84 66 91 66 93 70" fill="#323034" stroke="#1E1C20" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="75" cy="78" rx="7" ry="4.5" fill="#3A373C" stroke="#1E1C20" stroke-width="2.5"/>
      <path d="M21 52C19 37 29 27 45 27C61 27 72 37 70 52C68 65 57 71 45 71C33 71 23 65 21 52Z" fill="#363338" stroke="#1E1C20" stroke-width="3"/>
      <path d="M23 36L19 19C18.5 17 20.5 15.5 22.5 16.5L36 25" fill="#363338" stroke="#1E1C20" stroke-width="3" stroke-linejoin="round"/>
      <path d="M24 33L22 22L32 27" fill="#F29B9B"/>
      <path d="M53 25L65 14C66.8 12.5 69.5 13.8 69 16.2L66 35" fill="#363338" stroke="#1E1C20" stroke-width="3" stroke-linejoin="round"/>
      <path d="M56 26L65 18L64 31" fill="#F29B9B"/>
      <path d="M31 67C39 72 53 72 62 66" stroke="#D94E4E" stroke-width="4" stroke-linecap="round"/>
      <circle cx="46.5" cy="73.5" r="4.5" fill="#F5B841" stroke="#1E1C20" stroke-width="2"/>
      <line x1="43" y1="73.5" x2="50" y2="73.5" stroke="#1E1C20" stroke-width="1.5"/>
      <ellipse cx="32" cy="75" rx="9" ry="5.5" fill="#3A373C" stroke="#1E1C20" stroke-width="2.6"/>
      <ellipse cx="57" cy="76" rx="9.5" ry="5.5" fill="#3A373C" stroke="#1E1C20" stroke-width="2.6"/>
      <path d="M29 48C32 52 37 52 40 48" stroke="#181619" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M51 48C54 52 59 52 62 48" stroke="#181619" stroke-width="2.6" stroke-linecap="round"/>
      <ellipse cx="29" cy="54" rx="4.2" ry="2.4" fill="#E87A7A" opacity="0.55"/>
      <ellipse cx="62" cy="54" rx="4.2" ry="2.4" fill="#E87A7A" opacity="0.55"/>
      <ellipse cx="45.5" cy="53.5" rx="2.5" ry="1.8" fill="#F4979C"/>
      <path d="M41.5 56.5C43 58.5 45 58.5 45.5 56.5C46 58.5 48 58.5 49.5 56.5" stroke="#181619" stroke-width="2" stroke-linecap="round"/>
      <line x1="14" y1="50" x2="23" y2="51" stroke="#1E1C20" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="13" y1="55" x2="22" y2="55" stroke="#1E1C20" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="68" y1="51" x2="77" y2="50" stroke="#1E1C20" stroke-width="1.8" stroke-linecap="round"/>
      <line x1="69" y1="55" x2="78" y2="55" stroke="#1E1C20" stroke-width="1.8" stroke-linecap="round"/>
    </svg>
  `;
}

function renderCoverVisual(novel, sizeClass = "w-full h-full") {
  const style = (novel && novel.coverStyle) || COVER_PRESETS.peach;
  const rawCover = String(style.coverImage || "").trim();
  const isValidImageSrc =
    rawCover.startsWith("data:image/") ||
    rawCover.startsWith("https://") ||
    rawCover.startsWith("http://");

  const fallbackSvg = `
    <div class="cover-art ${sizeClass} flex items-center justify-center" style="background: ${escapeHtml(style.bg || COVER_PRESETS.peach.bg)};">
      <svg viewBox="0 0 160 220" class="w-full h-full" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
        <circle cx="118" cy="48" r="24" fill="#FFF8EF" opacity="0.55"/>
        <path d="M0 165 Q45 125 90 158 T160 145 L160 220 L0 220 Z" fill="#5D736A" opacity="0.35"/>
        <path d="M0 182 Q60 150 115 178 T160 170 L160 220 L0 220 Z" fill="#3D4F48" opacity="0.45"/>
        <circle cx="32" cy="44" r="5" fill="#F29B9B" opacity="0.6"/>
        <circle cx="46" cy="36" r="4" fill="#F7B7B7" opacity="0.7"/>
        <circle cx="24" cy="58" r="3.5" fill="#F29B9B" opacity="0.5"/>
        <circle cx="132" cy="86" r="4" fill="#F7B7B7" opacity="0.6"/>
      </svg>
    </div>
  `;

  if (!isValidImageSrc) {
    return fallbackSvg;
  }

  return `
    <div class="cover-art ${sizeClass} relative overflow-hidden" style="background: ${escapeHtml(style.bg || COVER_PRESETS.peach.bg)};">
      <img
        src="${escapeHtml(rawCover)}"
        alt="${escapeHtml(novel.title || "Novel Cover")}"
        class="w-full h-full object-cover"
        onerror="this.style.display='none'; if (this.nextElementSibling) this.nextElementSibling.classList.remove('hidden');"
      />
      <div class="hidden w-full h-full">
        ${fallbackSvg}
      </div>
    </div>
  `;
}

// ==================== 5. LIVE METRICS (VIEWS & STAR RATINGS) ====================
function getNovelMetrics(novel) {
  const stats = liveNovelStats[String(novel.id)] || {};
  const views = Number(stats.views || 0);
  const baseRating = Number(novel.rating || 5.0);
  const count = Number(stats.ratingCount || 0);
  const sum = Number(stats.ratingSum || 0);
  const avgRating = count > 0 ? sum / count : baseRating;
  const userRating =
    activeAuthUser && stats.userRatings && stats.userRatings[activeAuthUser.uid]
      ? Number(stats.userRatings[activeAuthUser.uid])
      : 0;

  return { views, avgRating, ratingCount: count, userRating };
}

function formatViews(num) {
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`;
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K`;
  return String(num);
}

async function incrementNovelView(novelId) {
  if (!db || !activeAuthUser) return;
  const key = String(novelId);
  const current = liveNovelStats[key] || {
    views: 0,
    ratingSum: 0,
    ratingCount: 0,
    userRatings: {}
  };
  liveNovelStats[key] = {
    ...current,
    views: Number(current.views || 0) + 1
  };

  try {
    const statRef = doc(db, "artifacts", appId, "public", "data", "novelStats", key);
    await setDoc(statRef, { views: increment(1) }, { merge: true });
  } catch (err) {
    console.error("Failed to update view count:", err);
  }
}

async function rateNovel(novelId, stars) {
  if (!db || !activeAuthUser) {
    showToast("Connecting to live service, please try again...");
    return;
  }
  if (activeAuthUser.isAnonymous) {
    showToast("Please sign in or create an account to rate novels!");
    openLoginModal();
    return;
  }

  const key = String(novelId);
  const existing = liveNovelStats[key] || {
    views: 0,
    ratingSum: 0,
    ratingCount: 0,
    userRatings: {}
  };
  const userRatings = { ...(existing.userRatings || {}) };
  const prevStar = Number(userRatings[activeAuthUser.uid] || 0);

  let ratingSum = Number(existing.ratingSum || 0);
  let ratingCount = Number(existing.ratingCount || 0);

  if (prevStar > 0) {
    ratingSum = ratingSum - prevStar + stars;
  } else {
    ratingSum += stars;
    ratingCount += 1;
  }
  userRatings[activeAuthUser.uid] = stars;

  const updated = {
    ...existing,
    ratingSum,
    ratingCount,
    userRatings
  };
  liveNovelStats[key] = updated;

  try {
    const statRef = doc(db, "artifacts", appId, "public", "data", "novelStats", key);
    await setDoc(statRef, updated, { merge: true });
    showToast(`Rated ${stars} ★ — thank you!`);
    renderNovelDetailPage();
  } catch (err) {
    console.error("Failed to save star rating:", err);
    showToast("Could not save rating right now.");
  }
}

// ==================== 6. REAL-TIME CHAPTER RELEASE NOTIFICATIONS ====================
function loadLocalReleaseFeed() {
  try {
    const raw = localStorage.getItem(RELEASE_FEED_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        releaseFeedItems = parsed;
      }
    }
  } catch (e) {}

  try {
    const rawRead = localStorage.getItem(READ_NOTIFS_CACHE_KEY);
    if (rawRead) {
      const parsedRead = JSON.parse(rawRead);
      if (Array.isArray(parsedRead)) {
        readNotifIds = new Set(parsedRead.map(String));
      }
    }
  } catch (e) {}

  try {
    const savedTab = localStorage.getItem(NOTIF_TAB_CACHE_KEY);
    if (savedTab === "all" || savedTab === "bookshelf") {
      notifFilterTab = savedTab;
    }
  } catch (e) {}
}

function saveLocalReleaseFeed() {
  try {
    localStorage.setItem(
      RELEASE_FEED_CACHE_KEY,
      JSON.stringify(releaseFeedItems.slice(0, 40))
    );
  } catch (e) {}
}

function saveLocalReadNotifs() {
  try {
    localStorage.setItem(
      READ_NOTIFS_CACHE_KEY,
      JSON.stringify(Array.from(readNotifIds).slice(-200))
    );
  } catch (e) {}
}

async function recordChapterReleaseEvent({ novel, chapterNum, chapterTitle, batchCount = 1 }) {
  if (!novel) return;
  const releaseId = `rel_${novel.id}_${chapterNum}_${Date.now()}`;
  const entry = {
    id: releaseId,
    novelId: String(novel.id),
    novelTitle: novel.title || "Untitled Series",
    chapterNum: Number(chapterNum || 1),
    chapterTitle: chapterTitle || `Chapter ${chapterNum}`,
    batchCount: Number(batchCount || 1),
    createdAt: Date.now()
  };

  knownReleaseIds.add(entry.id);
  releaseFeedItems = [entry, ...releaseFeedItems.filter(r => r.id !== entry.id)].slice(0, 40);
  saveLocalReleaseFeed();
  renderNotifications();

  if (db && activeAuthUser) {
    try {
      const relRef = doc(db, "artifacts", appId, "public", "data", "releaseFeed", entry.id);
      await setDoc(relRef, entry, { merge: true });
    } catch (err) {
      console.error("Failed to write releaseFeed notification:", err);
    }
  }
}

function triggerBrowserPopUpAlert(releaseItem) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  const novel = NOVELS.find(n => String(n.id) === String(releaseItem.novelId));
  const titleText =
    releaseItem.batchCount > 1
      ? `${releaseItem.novelTitle} (+${releaseItem.batchCount} New Chapters)`
      : `${releaseItem.novelTitle} — New Chapter`;
  const bodyText =
    releaseItem.batchCount > 1
      ? `Latest: ${releaseItem.chapterTitle} • Tap to read on Lazy Mochi`
      : `${releaseItem.chapterTitle} is now available!`;

  try {
    const popup = new Notification(titleText, {
      body: bodyText,
      tag: releaseItem.id
    });
    popup.onclick = () => {
      window.focus();
      openNotificationRelease(releaseItem.id, releaseItem.novelId, releaseItem.chapterNum);
      popup.close();
    };
  } catch (err) {
    console.warn("Browser notification popup warning:", err);
  }
}

async function requestBrowserNotificationPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) {
    showToast("Your browser does not support pop-up desktop notifications.");
    return;
  }

  if (Notification.permission === "granted") {
    showToast("Browser pop-up alerts are already active 🔔");
    renderNotifications();
    return;
  }

  if (Notification.permission === "denied") {
    showToast("Notifications are blocked in browser site settings. Please allow them in your address bar.");
    renderNotifications();
    return;
  }

  try {
    const perm = await Notification.requestPermission();
    if (perm === "granted") {
      showToast("Browser pop-up alerts enabled! 🔔");
      new Notification("Lazy Mochi Alerts Active", {
        body: "You'll receive pop-up alerts whenever new chapters drop!"
      });
    } else {
      showToast("Pop-up alerts were not enabled.");
    }
    renderNotifications();
  } catch (err) {
    console.error("Notification permission error:", err);
  }
}

function startReleaseFeedListener() {
  if (!db || !activeAuthUser) return;
  if (unsubscribeReleaseFeed) unsubscribeReleaseFeed();

  const feedCol = collection(db, "artifacts", appId, "public", "data", "releaseFeed");
  const feedQuery = query(feedCol, orderBy("createdAt", "desc"), limit(30));

  unsubscribeReleaseFeed = onSnapshot(
    feedQuery,
    snapshot => {
      const cloudItems = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        cloudItems.push({ id: docSnap.id, ...data });
      });

      const cloudIds = new Set(cloudItems.map(item => String(item.id)));
      const localOnly = releaseFeedItems.filter(item => !cloudIds.has(String(item.id)));
      const merged = [...cloudItems, ...localOnly]
        .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0))
        .slice(0, 40);

      if (!initialReleaseSnapshotDone) {
        merged.forEach(item => knownReleaseIds.add(String(item.id)));
        initialReleaseSnapshotDone = true;
      } else {
        for (const item of merged) {
          const itemId = String(item.id);
          if (!knownReleaseIds.has(itemId)) {
            knownReleaseIds.add(itemId);
            const isBookmarked = bookshelf.some(id => String(id) === String(item.novelId));
            if (isBookmarked || notifFilterTab === "all") {
              triggerBrowserPopUpAlert(item);
            }
          }
        }
      }

      releaseFeedItems = merged;
      saveLocalReleaseFeed();
      renderNotifications();
    },
    err => console.error("Release feed listener error:", err)
  );
}

function ensureNavbarNotificationBell() {
  const loginBtn = document.getElementById("loginBtn");
  if (!loginBtn || !loginBtn.parentElement) return;

  // Avoid duplicate injection if a page already includes #notifDropdown
  if (document.getElementById("notifDropdown")) return;

  const wrapper = document.createElement("div");
  wrapper.id = "notifBellWrapper";
  wrapper.className = "relative";
  wrapper.innerHTML = `
    <button
      id="notifBellBtn"
      type="button"
      onclick="toggleNotifications()"
      aria-label="Chapter Release Notifications"
      class="p-2 rounded-full hover:bg-[#F3EAE0] dark:hover:bg-[#26222B] text-[#5A4F49] dark:text-[#C5BDB6] transition-colors relative"
    >
      <svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">
        <path stroke-linecap="round" stroke-linejoin="round" d="M15 17h5l-1.4-1.4A2 2 0 0 1 18 14.2V11a6 6 0 1 0-12 0v3.2c0 .5-.2 1-.6 1.4L4 17h5m6 0v1a3 3 0 1 1-6 0v-1m6 0H9" />
      </svg>
      <span id="notifDot" class="hidden absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-[#E57A63] text-white text-[9.5px] font-extrabold flex items-center justify-center shadow-2xs">0</span>
    </button>
    <div
      id="notifDropdown"
      class="hidden absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl bg-white dark:bg-[#1F1C24] border border-[#EFE4D8] dark:border-[#322C38] shadow-xl p-3.5 z-50"
    >
      <div id="notifList" class="space-y-2 text-xs"></div>
    </div>
  `;

  loginBtn.parentElement.insertBefore(wrapper, loginBtn);

  // Close dropdown when clicking outside
  document.addEventListener("click", evt => {
    const dd = document.getElementById("notifDropdown");
    const bellWrap = document.getElementById("notifBellWrapper") || (dd && dd.parentElement);
    if (dd && !dd.classList.contains("hidden") && bellWrap && !bellWrap.contains(evt.target)) {
      dd.classList.add("hidden");
    }
  });
}

function getRelevantNotifications() {
  const shelfSet = new Set(bookshelf.map(id => String(id)));
  const relevant =
    notifFilterTab === "bookshelf"
      ? releaseFeedItems.filter(item => shelfSet.has(String(item.novelId)))
      : releaseFeedItems;
  return relevant;
}

function setNotifFilterTab(tab) {
  notifFilterTab = tab === "all" ? "all" : "bookshelf";
  try {
    localStorage.setItem(NOTIF_TAB_CACHE_KEY, notifFilterTab);
  } catch (e) {}
  renderNotifications();
}

async function openNotificationRelease(notifId, novelId, chapterNum) {
  if (notifId) {
    readNotifIds.add(String(notifId));
    saveLocalReadNotifs();
    renderNotifications();
    saveUserProfileToCloud();
  }

  const novel = NOVELS.find(n => String(n.id) === String(novelId));
  let chapterIndex = 0;
  if (novel && Array.isArray(novel.chapters)) {
    const foundIdx = novel.chapters.findIndex(c => Number(c.num) === Number(chapterNum));
    chapterIndex = foundIdx !== -1 ? foundIdx : Math.max(0, novel.chapters.length - 1);
  }

  window.location.href = getReaderUrl(novelId, chapterIndex, chapterNum);
}

async function markNotifsRead() {
  const items = getRelevantNotifications();
  items.forEach(item => readNotifIds.add(String(item.id)));
  saveLocalReadNotifs();
  renderNotifications();
  showToast("All notifications marked as read ✓");
  await saveUserProfileToCloud();
}

function renderNotifications() {
  ensureNavbarNotificationBell();

  const notifDot = document.getElementById("notifDot");
  const notifList = document.getElementById("notifList");

  const shelfSet = new Set(bookshelf.map(id => String(id)));
  const unreadForBadge = releaseFeedItems.filter(item => {
    const isUnread = !readNotifIds.has(String(item.id));
    if (!isUnread) return false;
    return shelfSet.size > 0 ? shelfSet.has(String(item.novelId)) : true;
  });

  if (notifDot) {
    if (unreadForBadge.length > 0) {
      notifDot.classList.remove("hidden");
      notifDot.textContent = unreadForBadge.length > 9 ? "9+" : String(unreadForBadge.length);
    } else {
      notifDot.classList.add("hidden");
    }
  }

  if (!notifList) return;

  // Normalize parent container header if index.html had a static header above #notifList
  const dropdownEl = document.getElementById("notifDropdown");
  if (dropdownEl) {
    dropdownEl.classList.remove("w-72");
    dropdownEl.classList.add("w-80", "sm:w-96");
    const staticHeader = dropdownEl.firstElementChild;
    if (staticHeader && staticHeader.id !== "notifList") {
      staticHeader.classList.add("hidden");
    }
  }

  const displayedItems = getRelevantNotifications();
  const browserPerm =
    typeof window !== "undefined" && "Notification" in window
      ? Notification.permission
      : "unsupported";

  const alertBannerHtml =
    browserPerm === "granted"
      ? `<div class="flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10.5px] font-semibold">
           <span>🔔 Browser Pop-up Alerts: ON</span>
           <span>Live</span>
         </div>`
      : browserPerm === "default"
      ? `<button type="button" onclick="requestBrowserNotificationPermission()" class="w-full flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-[#FCECE3] dark:bg-[#31262B] text-[#E57A63] hover:bg-[#E57A63] hover:text-white text-[10.5px] font-bold transition-colors">
           <span>🔔 Enable Browser Pop-up Alerts</span>
           <span>Turn On →</span>
         </button>`
      : "";

  const headerHtml = `
    <div class="space-y-2 pb-2 border-b border-[#EFE4D8] dark:border-[#2E2934]">
      <div class="flex items-center justify-between">
        <span class="text-xs font-extrabold text-[#2A2320] dark:text-white">Chapter Release Alerts</span>
        <button type="button" onclick="markNotifsRead()" class="text-[11px] font-semibold text-[#E57A63] hover:underline">Mark all read</button>
      </div>
      <div class="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#FDF9F3] dark:bg-[#26222B] border border-[#EFE4D8] dark:border-[#342F3B] text-[11px] font-bold">
        <button
          type="button"
          onclick="setNotifFilterTab('bookshelf')"
          class="py-1 rounded-lg transition-colors ${
            notifFilterTab === "bookshelf"
              ? "bg-[#E57A63] text-white shadow-2xs"
              : "text-[#6E625B] dark:text-[#B5ADA6] hover:text-[#E57A63]"
          }"
        >My Bookshelf (${shelfSet.size})</button>
        <button
          type="button"
          onclick="setNotifFilterTab('all')"
          class="py-1 rounded-lg transition-colors ${
            notifFilterTab === "all"
              ? "bg-[#E57A63] text-white shadow-2xs"
              : "text-[#6E625B] dark:text-[#B5ADA6] hover:text-[#E57A63]"
          }"
        >All Releases (${releaseFeedItems.length})</button>
      </div>
      ${alertBannerHtml}
    </div>
  `;

  if (displayedItems.length === 0) {
    const emptyMsg =
      notifFilterTab === "bookshelf"
        ? shelfSet.size === 0
          ? `Your bookshelf is empty. Bookmark a series or switch to <strong>All Releases</strong> to see every new chapter!`
          : `No new chapter releases for your bookmarked series yet.`
        : `No chapter releases recorded yet. New chapters published in Admin Studio will appear here live!`;

    notifList.innerHTML = `
      ${headerHtml}
      <div class="py-5 px-2 text-center space-y-1.5 text-[11px] text-[#7B6F67] dark:text-[#A39A93]">
        <div class="flex justify-center">${getMochiCatSvg("w-11 h-8")}</div>
        <p class="leading-relaxed">${emptyMsg}</p>
      </div>
    `;
    return;
  }

  const itemsHtml = displayedItems.slice(0, 15).map(item => {
    const isUnread = !readNotifIds.has(String(item.id));
    const novel = NOVELS.find(n => String(n.id) === String(item.novelId));
    const safeId = escapeHtml(item.id);
    const safeNovelId = escapeHtml(item.novelId);
    const batchLabel =
      Number(item.batchCount || 1) > 1
        ? `<span class="px-1.5 py-0.2 rounded bg-[#E57A63]/15 text-[#E57A63] text-[9.5px] font-bold">+${item.batchCount} ch.</span>`
        : "";

    return `
      <button
        type="button"
        onclick="openNotificationRelease('${safeId}', '${safeNovelId}', ${Number(item.chapterNum || 1)})"
        class="w-full text-left flex items-center gap-2.5 p-2 rounded-xl border transition-colors ${
          isUnread
            ? "bg-[#FCECE3]/65 dark:bg-[#31252B]/70 border-[#F2D2C2] dark:border-[#46333D]"
            : "bg-[#FDF9F3] dark:bg-[#26222B] border-[#EFE4D8] dark:border-[#342F3B] opacity-80"
        } hover:border-[#E57A63]"
      >
        <div class="w-9 h-12 rounded-lg overflow-hidden shrink-0 border border-[#EFE4D8] dark:border-[#342F3B]">
          ${novel ? renderCoverVisual(novel) : `<div class="w-full h-full bg-[#FCECE3] dark:bg-[#2E262C] flex items-center justify-center text-xs">📖</div>`}
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center justify-between gap-1">
            <span class="text-[10.5px] font-extrabold text-[#E57A63] truncate">${escapeHtml(item.novelTitle)}</span>
            <span class="text-[9.5px] text-[#9B8E85] shrink-0">${formatRelativeTime(item.createdAt)}</span>
          </div>
          <div class="text-[11.5px] font-bold text-[#2A2320] dark:text-white truncate mt-0.5">
            ${escapeHtml(item.chapterTitle || `Chapter ${item.chapterNum}`)}
          </div>
          <div class="flex items-center gap-1.5 mt-0.5">
            ${batchLabel}
            <span class="text-[10px] text-[#8C7F77] dark:text-[#A39A93]">Tap to read →</span>
          </div>
        </div>
        ${isUnread ? `<span class="w-2 h-2 rounded-full bg-[#E57A63] shrink-0" title="Unread"></span>` : ""}
      </button>
    `;
  }).join("");

  notifList.innerHTML = `
    ${headerHtml}
    <div class="max-h-72 overflow-y-auto space-y-1.5 pr-0.5">
      ${itemsHtml}
    </div>
  `;
}

// ==================== 7. HOME PAGE: FEATURED CAROUSEL ====================
function getFeaturedNovels() {
  const featured = NOVELS.filter(n => n.featured);
  return featured.length > 0 ? featured : NOVELS.slice(0, 4);
}

function renderFeatured() {
  const spotlightEl = document.getElementById("featuredSpotlight");
  const companionsEl = document.getElementById("featuredCompanions");
  const dotsEl = document.getElementById("featuredDots");
  if (!spotlightEl || !companionsEl || !dotsEl) return;

  const featuredList = getFeaturedNovels();

  if (featuredList.length === 0) {
    dotsEl.innerHTML = `<span class="w-2 h-2 rounded-full bg-[#E57A63]"></span>`;
    spotlightEl.innerHTML = `
      <div class="w-full flex flex-col sm:flex-row items-center gap-5 py-3 px-2 text-center sm:text-left">
        <div class="w-24 h-32 rounded-2xl bg-[#FDF9F3] dark:bg-[#26222B] border border-dashed border-[#E2C9BC] dark:border-[#3D3442] flex flex-col items-center justify-center shrink-0 text-[#C89B8B]">
          <div class="mb-1.5">${getMochiCatSvg("w-12 h-9")}</div>
          <span class="text-[10px] font-semibold uppercase tracking-wider">Cover Slot</span>
        </div>
        <div class="flex-1 space-y-2">
          <span class="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[#FCECE3] dark:bg-[#33262B] text-[#E57A63]">Spotlight Ready</span>
          <h3 class="text-lg font-extrabold text-[#2A2320] dark:text-white">No Featured Stories Yet</h3>
          <p class="text-xs text-[#7B6F67] dark:text-[#A39A93] leading-relaxed">
            Your main featured webnovel spotlight will appear here once you create a series in <strong>Admin Studio</strong>.
          </p>
        </div>
      </div>
    `;

    companionsEl.innerHTML = [1, 2, 3].map(slot => `
      <div class="bg-white/75 dark:bg-[#1B181E]/75 rounded-2xl border border-dashed border-[#E8C9B9] dark:border-[#352D3A] p-4 flex flex-col items-center justify-center text-center min-h-[190px]">
        <div class="w-10 h-10 rounded-full bg-[#FCECE3] dark:bg-[#2A2229] text-[#E57A63] flex items-center justify-center text-sm font-bold mb-2">+${slot}</div>
        <div class="text-xs font-bold text-[#4A413C] dark:text-[#D5CEC8]">Featured Slot ${slot}</div>
        <div class="text-[11px] text-[#9B8E85] mt-0.5">Awaiting translation</div>
      </div>
    `).join("");
    return;
  }

  if (featuredIndex >= featuredList.length) featuredIndex = 0;
  const active = featuredList[featuredIndex];
  const inShelf = bookshelf.some(id => String(id) === String(active.id));
  const metrics = getNovelMetrics(active);

  dotsEl.innerHTML = featuredList.map((_, idx) => `
    <button onclick="setFeaturedIndex(${idx})" aria-label="Slide ${idx + 1}" class="h-2 rounded-full transition-all ${idx === featuredIndex ? "w-5 bg-[#E57A63]" : "w-2 bg-[#DFC3B5] dark:bg-[#4A3E46] hover:bg-[#E57A63]/60"}"></button>
  `).join("");

  spotlightEl.innerHTML = `
    <a href="${getNovelUrl(active.id)}" class="w-full sm:w-40 h-52 sm:h-auto rounded-xl overflow-hidden shrink-0 shadow-sm group block">
      <div class="w-full h-full transition-transform duration-300 group-hover:scale-105">${renderCoverVisual(active)}</div>
    </a>
    <div class="flex-1 flex flex-col justify-between min-w-0">
      <div>
        <a href="${getNovelUrl(active.id)}" class="block text-lg sm:text-[21px] font-extrabold text-[#2A2320] dark:text-white leading-snug hover:text-[#E57A63] transition-colors line-clamp-2">
          ${escapeHtml(active.title)}
        </a>
        <div class="flex flex-wrap items-center gap-1.5 mt-2">
          ${(active.tags || []).map(tag => `
            <span class="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#F7F1EB] dark:bg-[#2A2630] text-[#6E625B] dark:text-[#C5BDB6] border border-[#EAE0D5] dark:border-[#3A3442]">${escapeHtml(tag)}</span>
          `).join("")}
        </div>
        <div class="flex items-center gap-3 text-xs font-bold text-[#2A2320] dark:text-white mt-2">
          <span class="flex items-center gap-1">
            <span class="text-[#F5A623]">★</span>
            <span>${metrics.avgRating.toFixed(1)}</span>
            ${metrics.ratingCount > 0 ? `<span class="text-[10.5px] font-normal text-[#8C7F77]">(${metrics.ratingCount})</span>` : ""}
          </span>
          <span class="text-[11px] font-medium text-[#8C7F77] dark:text-[#A39A93]">👁 ${formatViews(metrics.views)} views</span>
        </div>
        <p class="text-xs text-[#6E625B] dark:text-[#A89F98] leading-relaxed mt-2 line-clamp-3">${escapeHtml(active.synopsis || "")}</p>
      </div>
      <div class="flex flex-wrap items-center gap-2.5 mt-4 pt-1">
        <a href="${getReaderUrl(active.id, 0)}" class="px-4 py-2 rounded-xl bg-[#E57A63] hover:bg-[#D6674F] text-white text-xs font-bold flex items-center gap-1.5 shadow-xs transition-colors">
          <span>▶</span> Read Chapter 1
        </a>
        <button onclick="toggleBookshelf(${active.id})" class="px-3.5 py-2 rounded-xl border border-[#E5D8CC] dark:border-[#3A3442] bg-white dark:bg-[#252129] hover:border-[#E57A63] text-xs font-semibold text-[#3A302C] dark:text-[#E5DFD9] flex items-center gap-1.5 transition-colors">
          <span>${inShelf ? "✓" : "🔖"}</span> ${inShelf ? "In Bookshelf" : "Add to Bookshelf"}
        </button>
      </div>
    </div>
  `;

  const companions = [];
  for (let i = 1; i <= 3; i++) {
    if (featuredList.length > 1) {
      companions.push(featuredList[(featuredIndex + i) % featuredList.length]);
    }
  }

  companionsEl.innerHTML = companions.map(novel => {
    const compMetrics = getNovelMetrics(novel);
    return `
      <a href="${getNovelUrl(novel.id)}" class="bg-white dark:bg-[#1B181E] rounded-2xl border border-[#F3DFD3] dark:border-[#332C38] p-3 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between group">
        <div>
          <div class="w-full aspect-[4/3.6] rounded-xl overflow-hidden mb-2.5">
            <div class="w-full h-full transition-transform duration-300 group-hover:scale-105">${renderCoverVisual(novel)}</div>
          </div>
          <h4 class="text-[13px] font-bold text-[#2A2320] dark:text-white leading-snug line-clamp-2 group-hover:text-[#E57A63] transition-colors">${escapeHtml(novel.title)}</h4>
          <div class="flex flex-wrap gap-1 mt-1.5">
            ${(novel.tags || []).slice(0, 2).map(tag => `
              <span class="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#F7F1EB] dark:bg-[#2A2630] text-[#7B6F67] dark:text-[#B5ADA6]">${escapeHtml(tag)}</span>
            `).join("")}
          </div>
        </div>
        <div class="flex items-center justify-between text-[11px] font-bold text-[#2A2320] dark:text-white mt-2">
          <span class="flex items-center gap-1"><span class="text-[#F5A623]">★</span><span>${compMetrics.avgRating.toFixed(1)}</span></span>
          <span class="text-[10px] font-normal text-[#8C7F77]">👁 ${formatViews(compMetrics.views)}</span>
        </div>
      </a>
    `;
  }).join("");
}

function prevFeatured() {
  const list = getFeaturedNovels();
  if (list.length <= 1) return;
  featuredIndex = (featuredIndex - 1 + list.length) % list.length;
  renderFeatured();
}

function nextFeatured() {
  const list = getFeaturedNovels();
  if (list.length <= 1) return;
  featuredIndex = (featuredIndex + 1) % list.length;
  renderFeatured();
}

function setFeaturedIndex(idx) {
  featuredIndex = idx;
  renderFeatured();
}

// ==================== 8. HOME PAGE: GENRE FILTERS & NOVELS GRID ====================
function renderGenreFilters() {
  const container = document.getElementById("genreFilters");
  if (!container) return;

  const filterList = getHomeGenreFilters();
  if (!filterList.includes(activeGenre)) {
    activeGenre = "All";
  }

  container.innerHTML = filterList.map(genre => {
    const isActive = activeGenre === genre;
    const safeGenre = escapeHtml(genre);
    const jsSafeGenre = genre.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    return `
      <button onclick="selectGenre('${jsSafeGenre}')" class="px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all ${
        isActive
          ? "bg-[#E57A63] text-white shadow-xs"
          : "bg-white dark:bg-[#1E1B22] text-[#6E625B] dark:text-[#C5BDB6] border border-[#EAE0D5] dark:border-[#322C38] hover:border-[#E57A63] hover:text-[#E57A63]"
      }">${safeGenre}</button>
    `;
  }).join("");
}

function selectGenre(genre) {
  activeGenre = genre;
  renderGenreFilters();
  renderNovelsGrid();
}

function handleSearch(val) {
  searchQuery = (val || "").trim().toLowerCase();
  const clearBtn = document.getElementById("clearSearchBtn");
  if (clearBtn) clearBtn.classList.toggle("hidden", searchQuery.length === 0);
  renderNovelsGrid();
}

function clearSearch() {
  searchQuery = "";
  const input = document.getElementById("searchInput");
  if (input) input.value = "";
  const clearBtn = document.getElementById("clearSearchBtn");
  if (clearBtn) clearBtn.classList.add("hidden");
  renderNovelsGrid();
}

function resetAllFilters() {
  activeGenre = "All";
  clearSearch();
  renderGenreFilters();
  renderNovelsGrid();
}

function renderNovelsGrid() {
  const grid = document.getElementById("novelsGrid");
  const emptyState = document.getElementById("emptySearchState");
  const emptyHeading = document.getElementById("emptyStateHeading");
  const emptySubtext = document.getElementById("emptyStateSubtext");
  const emptyResetBtn = document.getElementById("emptyStateResetBtn");
  const countBadge = document.getElementById("novelCountBadge");
  if (!grid || !emptyState) return;

  const filtered = NOVELS.filter(novel => {
    const matchesGenre =
      activeGenre === "All" ||
      (activeGenre === "Completed" && novel.status === "Completed") ||
      novel.primaryCategory === activeGenre ||
      (novel.tags || []).some(t => t.toLowerCase() === activeGenre.toLowerCase());

    const matchesQuery =
      !searchQuery ||
      novel.title.toLowerCase().includes(searchQuery) ||
      (novel.author || "").toLowerCase().includes(searchQuery) ||
      (novel.tags || []).some(t => t.toLowerCase().includes(searchQuery));

    return matchesGenre && matchesQuery;
  });

  if (countBadge) countBadge.textContent = filtered.length > 0 ? `${filtered.length} series` : "";

  if (filtered.length === 0) {
    grid.innerHTML = "";
    emptyState.classList.remove("hidden");
    if (NOVELS.length === 0) {
      emptyHeading.textContent = "No chapter updates posted yet";
      emptySubtext.innerHTML = `Sign in as Admin and open <strong>Admin Studio</strong> to publish your first translated webnovel.`;
      emptyResetBtn.classList.add("hidden");
    } else {
      emptyHeading.textContent = "No matching webnovels found";
      emptySubtext.textContent = "Try clearing your search term or switching back to All genres.";
      emptyResetBtn.classList.remove("hidden");
    }
    return;
  }

  emptyState.classList.add("hidden");

  grid.innerHTML = filtered.map(novel => {
    const chapters = novel.chapters || [];
    const latestTwo = chapters.slice(-2).reverse();
    const metrics = getNovelMetrics(novel);

    return `
      <div class="bg-white dark:bg-[#1E1B22] rounded-2xl border border-[#EFE4D8] dark:border-[#322C38] p-2.5 shadow-2xs hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between group">
        <div>
          <a href="${getNovelUrl(novel.id)}" class="block w-full aspect-[3/3.7] rounded-xl overflow-hidden mb-2.5 relative">
            <div class="w-full h-full transition-transform duration-300 group-hover:scale-105">${renderCoverVisual(novel)}</div>
            ${novel.status === "Completed" ? `<span class="absolute top-2 left-2 px-2 py-0.5 rounded-md bg-emerald-600/90 text-white text-[9.5px] font-bold uppercase tracking-wider">Completed</span>` : ""}
          </a>

          <a href="${getNovelUrl(novel.id)}" class="block text-[12.5px] font-bold text-[#2A2320] dark:text-white leading-snug line-clamp-2 hover:text-[#E57A63] transition-colors">
            ${escapeHtml(novel.title)}
          </a>

          <div class="flex items-center justify-between text-[11px] font-bold text-[#2A2320] dark:text-white mt-1">
            <span class="flex items-center gap-1"><span class="text-[#F5A623]">★</span><span>${metrics.avgRating.toFixed(1)}</span></span>
            <span class="text-[10px] font-normal text-[#8C7F77]">👁 ${formatViews(metrics.views)}</span>
          </div>
        </div>

        <div class="mt-2 pt-2 border-t border-[#F4ECE3] dark:border-[#2C2733] space-y-1 text-[11px]">
          ${latestTwo.length > 0 ? latestTwo.map((chap, idx) => {
            const realIdx = chapters.indexOf(chap);
            return `
              <a href="${getReaderUrl(novel.id, realIdx, chap.num)}" class="w-full flex items-center justify-between text-left hover:text-[#E57A63] transition-colors ${idx === 0 ? "font-semibold text-[#3A302C] dark:text-[#E5DFD9]" : "text-[#8C7F77] dark:text-[#9E958E]"}">
                <span class="truncate">Ch. ${chap.num}</span>
                <span class="text-[10px] text-[#9B8E85] shrink-0 ml-1">${escapeHtml(chap.time || "")}</span>
              </a>
            `;
          }).join("") : `<div class="text-[10.5px] text-[#9B8E85] italic">Chapters coming soon</div>`}
        </div>
      </div>
    `;
  }).join("");
}

// ==================== 9. SIDEBAR: TRENDING & SYNCED BOOKSHELF ====================
function renderTrending() {
  const listEl = document.getElementById("trendingList");
  if (!listEl) return;

  const rankingSource = TRENDING_RANKINGS.length > 0
    ? TRENDING_RANKINGS
    : [...NOVELS]
        .sort((a, b) => getNovelMetrics(b).views - getNovelMetrics(a).views)
        .slice(0, 5)
        .map((n, i) => ({ rank: i + 1, novelId: n.id, title: n.title }));

  if (rankingSource.length === 0) {
    listEl.innerHTML = `<li class="py-4 text-center text-xs text-[#7B6F67] dark:text-[#A39A93]">Rankings will appear once chapters go live.</li>`;
    return;
  }

  listEl.innerHTML = rankingSource.map(item => {
    const novel = NOVELS.find(n => String(n.id) === String(item.novelId));
    const rankColors = { 1: "text-[#E57A63]", 2: "text-[#E89B4C]", 3: "text-[#D9B15F]" };
    const metrics = novel ? getNovelMetrics(novel) : { views: 0 };
    const tagStart = novel ? `<a href="${getNovelUrl(novel.id)}"` : `<div`;
    const tagEnd = novel ? `</a>` : `</div>`;

    return `
      <li>
        ${tagStart} class="flex items-center gap-3 p-1.5 rounded-xl hover:bg-[#FDF9F3] dark:hover:bg-[#26222B] transition-colors group">
          <span class="w-4 text-center text-xs font-extrabold ${rankColors[item.rank] || "text-[#9B8E85]"}">${item.rank}</span>
          <div class="w-9 h-11 rounded-lg overflow-hidden shrink-0 border border-[#EFE4D8] dark:border-[#342F3B]">
            ${novel ? renderCoverVisual(novel) : `<div class="w-full h-full bg-[#FCECE3] dark:bg-[#2E262C] flex items-center justify-center text-xs">📖</div>`}
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-xs font-bold text-[#2A2320] dark:text-white truncate group-hover:text-[#E57A63] transition-colors">${escapeHtml(item.title)}</div>
            <div class="text-[10.5px] text-[#9B8E85] truncate">${novel ? `${(novel.chapters || []).length} Chapters • 👁 ${formatViews(metrics.views)}` : "Featured Series"}</div>
          </div>
        ${tagEnd}
      </li>
    `;
  }).join("");
}

async function saveUserProfileToCloud() {
  if (!db || !activeAuthUser || activeAuthUser.isAnonymous) return;
  try {
    const userRef = doc(db, "artifacts", appId, "users", activeAuthUser.uid, "profile", "settings");
    await setDoc(
      userRef,
      {
        bookshelf,
        readNotifIds: Array.from(readNotifIds).slice(-200),
        theme: themeMode,
        displayName: currentUser ? currentUser.name : "Mochi Reader",
        email: currentUser ? currentUser.email : ""
      },
      { merge: true }
    );
  } catch (err) {
    console.error("Failed to sync profile:", err);
  }
}

async function toggleBookshelf(novelId) {
  if (!currentUser || !activeAuthUser || activeAuthUser.isAnonymous) {
    showToast("Sign in or create an account to sync your bookshelf across devices!");
    openLoginModal();
    return;
  }

  const idx = bookshelf.findIndex(id => String(id) === String(novelId));
  if (idx === -1) {
    bookshelf.push(novelId);
    showToast("Saved & synced to your Lazy Mochi account 🔖");
  } else {
    bookshelf.splice(idx, 1);
    showToast("Removed from bookshelf");
  }

  renderFeatured();
  renderBookshelfWidget();
  renderNovelDetailPage();
  renderNotifications();
  await saveUserProfileToCloud();
}

function renderBookshelfWidget() {
  const countEl = document.getElementById("bookshelfCount");
  const listEl = document.getElementById("bookshelfList");
  if (!countEl || !listEl) return;

  const savedNovels = NOVELS.filter(n => bookshelf.some(id => String(id) === String(n.id)));
  countEl.textContent = savedNovels.length;

  if (!currentUser) {
    listEl.innerHTML = `
      <div class="py-3 text-center space-y-2 text-[#7B6F67] dark:text-[#A39A93]">
        <p>Sign in with your account to sync your bookshelf across phone &amp; laptop.</p>
        <button onclick="openLoginModal()" class="px-3 py-1.5 rounded-full bg-[#FCECE3] dark:bg-[#31262B] text-[#E57A63] text-[11px] font-bold hover:bg-[#E57A63] hover:text-white transition-colors">
          Sign In / Register
        </button>
      </div>
    `;
    return;
  }

  if (savedNovels.length === 0) {
    listEl.innerHTML = `<div class="py-3 text-center text-[#7B6F67] dark:text-[#A39A93]">Your synced bookshelf is empty. Bookmark any series to receive chapter alerts!</div>`;
    return;
  }

  listEl.innerHTML = savedNovels.map(novel => `
    <div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-[#FDF9F3] dark:bg-[#26222B] border border-[#EFE4D8] dark:border-[#342F3B]">
      <a href="${getNovelUrl(novel.id)}" class="text-left font-semibold text-[#2A2320] dark:text-white hover:text-[#E57A63] truncate">${escapeHtml(novel.title)}</a>
      <button onclick="toggleBookshelf(${novel.id})" class="text-[11px] text-[#9B8E85] hover:text-[#E57A63] shrink-0" title="Remove">✕</button>
    </div>
  `).join("");
}

// ==================== 10. DEDICATED PAGES (updates.html, genres.html, rankings.html) ====================
function setUpdatesFilter(status) {
  updatesFilterStatus = status;
  const buttons = {
    all: document.getElementById("updFilterAll"),
    ongoing: document.getElementById("updFilterOngoing"),
    completed: document.getElementById("updFilterCompleted")
  };
  Object.keys(buttons).forEach(key => {
    const btn = buttons[key];
    if (!btn) return;
    btn.className =
      key === status
        ? "px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#E57A63] text-white"
        : "px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38]";
  });
  renderLatestUpdatesPage();
}

function renderLatestUpdatesPage() {
  const feedEl = document.getElementById("latestUpdatesFeed");
  if (!feedEl) return;

  const entries = [];
  NOVELS.forEach(novel => {
    const statusMatch =
      updatesFilterStatus === "all" ||
      (updatesFilterStatus === "ongoing" && (novel.status || "Ongoing") === "Ongoing") ||
      (updatesFilterStatus === "completed" && novel.status === "Completed");

    if (!statusMatch) return;

    const chapters = novel.chapters || [];
    chapters.forEach((chap, idx) => {
      entries.push({ novel, chap, chapterIndex: idx });
    });
  });

  if (entries.length === 0) {
    feedEl.innerHTML = `
      <div class="rounded-3xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] p-10 text-center space-y-2">
        <div class="flex justify-center">${getMochiCatSvg("w-14 h-11")}</div>
        <h3 class="text-sm font-bold text-[#2A2320] dark:text-white">No chapter releases found</h3>
        <p class="text-xs text-[#7B6F67] dark:text-[#A39A93]">New chapters published from Admin Studio will appear here automatically.</p>
      </div>
    `;
    return;
  }

  entries.reverse();

  feedEl.innerHTML = entries.map(({ novel, chap, chapterIndex }) => `
    <div class="rounded-2xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] p-4 flex items-center gap-4 hover:border-[#E57A63] transition-colors">
      <a href="${getNovelUrl(novel.id)}" class="w-12 h-16 rounded-xl overflow-hidden shrink-0 shadow-2xs">
        ${renderCoverVisual(novel)}
      </a>
      <div class="flex-1 min-w-0">
        <a href="${getNovelUrl(novel.id)}" class="text-xs font-extrabold text-[#E57A63] hover:underline truncate block">
          ${escapeHtml(novel.title)}
        </a>
        <a href="${getReaderUrl(novel.id, chapterIndex, chap.num)}" class="text-sm font-bold text-[#2A2320] dark:text-white hover:text-[#E57A63] truncate block mt-0.5">
          ${escapeHtml(chap.title || `Chapter ${chap.num}`)}
        </a>
        <div class="text-[11px] text-[#8C7F77] dark:text-[#A39A93] mt-1">
          Translator: ${escapeHtml(chap.translator || "Lazy Mochi")} • ${escapeHtml(chap.time || "Just now")}
        </div>
      </div>
      <a href="${getReaderUrl(novel.id, chapterIndex, chap.num)}" class="px-3.5 py-2 rounded-xl bg-[#FCECE3] dark:bg-[#31262B] text-[#E57A63] hover:bg-[#E57A63] hover:text-white text-xs font-bold shrink-0 transition-colors">
        Read →
      </a>
    </div>
  `).join("");
}

function selectGenresDirectoryTag(tag) {
  genresPageActiveTag = tag;
  renderGenresDirectory();
}

function resetGenresDirectory() {
  genresPageActiveTag = "All";
  const searchInput = document.getElementById("genrePageSearchInput");
  if (searchInput) searchInput.value = "";
  const sortSelect = document.getElementById("genrePageSortSelect");
  if (sortSelect) sortSelect.value = "latest";
  renderGenresDirectory();
}

function renderGenresDirectory() {
  const pillsEl = document.getElementById("genresDirectoryPills") || document.getElementById("dirGenreList");
  const gridEl = document.getElementById("genresDirectoryGrid");
  const countEl = document.getElementById("genresDirectoryCount");
  if (!pillsEl && !gridEl) return;

  const discoveredTags = new Set(["All", ...SITE_GENRES]);
  NOVELS.forEach(n => {
    if (n.primaryCategory) discoveredTags.add(n.primaryCategory);
    (n.tags || []).forEach(t => discoveredTags.add(t));
  });
  discoveredTags.add("Completed");

  const allTags = Array.from(discoveredTags);
  if (!allTags.includes(genresPageActiveTag)) {
    genresPageActiveTag = "All";
  }

  if (pillsEl) {
    pillsEl.innerHTML = allTags.map(tag => {
      const isActive = genresPageActiveTag === tag;
      const jsSafe = tag.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
      return `
        <button onclick="selectGenresDirectoryTag('${jsSafe}')" class="px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
          isActive
            ? "bg-[#E57A63] text-white"
            : "bg-[#FDF9F3] dark:bg-[#26222B] text-[#6E625B] dark:text-[#C5BDB6] border border-[#EFE4D8] dark:border-[#342F3B] hover:border-[#E57A63]"
        }">${escapeHtml(tag)}</button>
      `;
    }).join("");
  }

  if (!gridEl) return;

  const queryVal = ((document.getElementById("genrePageSearchInput") || {}).value || "").trim().toLowerCase();
  const sortVal = (document.getElementById("genrePageSortSelect") || {}).value || "latest";

  const filtered = NOVELS.filter(novel => {
    const matchesTag =
      genresPageActiveTag === "All" ||
      (genresPageActiveTag === "Completed" && novel.status === "Completed") ||
      novel.primaryCategory === genresPageActiveTag ||
      (novel.tags || []).some(t => t.toLowerCase() === genresPageActiveTag.toLowerCase());

    const matchesQuery =
      !queryVal ||
      novel.title.toLowerCase().includes(queryVal) ||
      (novel.author || "").toLowerCase().includes(queryVal) ||
      (novel.tags || []).some(t => t.toLowerCase().includes(queryVal));

    return matchesTag && matchesQuery;
  });

  filtered.sort((a, b) => {
    if (sortVal === "rating") return getNovelMetrics(b).avgRating - getNovelMetrics(a).avgRating;
    if (sortVal === "views") return getNovelMetrics(b).views - getNovelMetrics(a).views;
    if (sortVal === "title") return a.title.localeCompare(b.title);
    return Number(b.id || 0) - Number(a.id || 0);
  });

  if (countEl) {
    countEl.textContent = `${filtered.length} novel${filtered.length === 1 ? "" : "s"} found`;
  }

  if (filtered.length === 0) {
    gridEl.innerHTML = `
      <div class="col-span-full rounded-3xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] p-10 text-center space-y-2">
        <div class="flex justify-center">${getMochiCatSvg("w-14 h-11")}</div>
        <h3 class="text-sm font-bold text-[#2A2320] dark:text-white">No novels match this filter</h3>
        <p class="text-xs text-[#7B6F67] dark:text-[#A39A93]">Try selecting another genre tag or resetting your search.</p>
      </div>
    `;
    return;
  }

  gridEl.innerHTML = filtered.map(novel => {
    const metrics = getNovelMetrics(novel);
    return `
      <a href="${getNovelUrl(novel.id)}" class="rounded-2xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] p-4 flex gap-3.5 hover:border-[#E57A63] transition-colors group">
        <div class="w-20 h-28 rounded-xl overflow-hidden shrink-0">
          ${renderCoverVisual(novel)}
        </div>
        <div class="flex-1 min-w-0 flex flex-col justify-between">
          <div>
            <h3 class="text-sm font-extrabold text-[#2A2320] dark:text-white group-hover:text-[#E57A63] line-clamp-2 transition-colors">${escapeHtml(novel.title)}</h3>
            <div class="text-[11px] text-[#8C7F77] dark:text-[#A39A93] mt-0.5">${escapeHtml(novel.author || "Unknown")}</div>
            <div class="flex flex-wrap gap-1 mt-2">
              ${(novel.tags || []).slice(0, 3).map(t => `<span class="px-2 py-0.5 rounded-full text-[10px] bg-[#FDF9F3] dark:bg-[#26222B] text-[#6E625B] dark:text-[#C5BDB6]">${escapeHtml(t)}</span>`).join("")}
            </div>
          </div>
          <div class="flex items-center justify-between text-[11px] font-bold text-[#2A2320] dark:text-white mt-2">
            <span>★ ${metrics.avgRating.toFixed(1)}</span>
            <span class="font-normal text-[#8C7F77]">${(novel.chapters || []).length} ch. • 👁 ${formatViews(metrics.views)}</span>
          </div>
        </div>
      </a>
    `;
  }).join("");
}

function setRankingTab(tab) {
  rankingsPageTab = tab;
  const tabs = {
    views: document.getElementById("rankTabViews"),
    rating: document.getElementById("rankTabRating"),
    chapters: document.getElementById("rankTabChapters")
  };
  Object.keys(tabs).forEach(key => {
    const btn = tabs[key];
    if (!btn) return;
    btn.className =
      key === tab
        ? "px-3.5 py-1.5 rounded-full text-xs font-bold bg-[#E57A63] text-white"
        : "px-3.5 py-1.5 rounded-full text-xs font-semibold bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38]";
  });
  renderRankingsPage();
}

function renderRankingsPage() {
  const listEl = document.getElementById("rankingsLeaderboardList");
  if (!listEl) return;

  if (NOVELS.length === 0) {
    listEl.innerHTML = `
      <div class="rounded-3xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] p-10 text-center space-y-2">
        <div class="flex justify-center">${getMochiCatSvg("w-14 h-11")}</div>
        <h3 class="text-sm font-bold text-[#2A2320] dark:text-white">No ranked series yet</h3>
        <p class="text-xs text-[#7B6F67] dark:text-[#A39A93]">Leaderboard rankings will populate once webnovels are published.</p>
      </div>
    `;
    return;
  }

  const sorted = [...NOVELS].sort((a, b) => {
    if (rankingsPageTab === "rating") return getNovelMetrics(b).avgRating - getNovelMetrics(a).avgRating;
    if (rankingsPageTab === "chapters") return (b.chapters || []).length - (a.chapters || []).length;
    return getNovelMetrics(b).views - getNovelMetrics(a).views;
  });

  listEl.innerHTML = sorted.map((novel, idx) => {
    const rank = idx + 1;
    const metrics = getNovelMetrics(novel);
    const badgeColor =
      rank === 1
        ? "bg-[#E57A63] text-white"
        : rank === 2
        ? "bg-[#E89B4C] text-white"
        : rank === 3
        ? "bg-[#D9B15F] text-white"
        : "bg-[#FDF9F3] dark:bg-[#26222B] text-[#7B6F67]";

    return `
      <a href="${getNovelUrl(novel.id)}" class="rounded-2xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] p-4 flex items-center gap-4 hover:border-[#E57A63] transition-colors group">
        <span class="w-8 h-8 rounded-xl ${badgeColor} flex items-center justify-center text-xs font-extrabold shrink-0">#${rank}</span>
        <div class="w-14 h-20 rounded-xl overflow-hidden shrink-0">
          ${renderCoverVisual(novel)}
        </div>
        <div class="flex-1 min-w-0">
          <h3 class="text-sm sm:text-base font-extrabold text-[#2A2320] dark:text-white group-hover:text-[#E57A63] truncate transition-colors">${escapeHtml(novel.title)}</h3>
          <div class="text-xs text-[#8C7F77] dark:text-[#A39A93] mt-0.5">${escapeHtml(novel.author || "Unknown")}</div>
          <div class="flex flex-wrap items-center gap-3 text-xs font-bold text-[#2A2320] dark:text-white mt-2">
            <span>★ ${metrics.avgRating.toFixed(1)}</span>
            <span class="font-medium text-[#8C7F77]">👁 ${metrics.views.toLocaleString()} views</span>
            <span class="font-medium text-[#8C7F77]">📚 ${(novel.chapters || []).length} chapters</span>
          </div>
        </div>
      </a>
    `;
  }).join("");
}

// ==================== 11. NOVEL DETAILS PAGE (novel.html) ====================
function renderNovelDetailPage() {
  const container = document.getElementById("novelDetailContainer");
  if (!container) return;

  const params = getQueryParams();
  const novelIdParam = params.get("id");
  const novel = NOVELS.find(n => String(n.id) === String(novelIdParam));

  if (!novel) {
    container.innerHTML = `
      <div class="py-12 text-center space-y-3">
        <div class="flex justify-center">${getMochiCatSvg("w-16 h-12")}</div>
        <h1 class="text-lg font-extrabold text-[#2A2320] dark:text-white">Series Not Found</h1>
        <p class="text-xs text-[#7B6F67] dark:text-[#A39A93]">This webnovel hasn't been published yet or is still loading from the cloud.</p>
        <a href="index.html" class="inline-block mt-2 px-4 py-2 rounded-xl bg-[#E57A63] text-white text-xs font-bold hover:bg-[#D6674F]">Back to Home</a>
      </div>
    `;
    return;
  }

  document.title = `${novel.title} — Lazy Mochi`;
  const inShelf = bookshelf.some(id => String(id) === String(novel.id));
  const chapters = novel.chapters || [];
  const metrics = getNovelMetrics(novel);

  container.innerHTML = `
    <div class="flex flex-col sm:flex-row gap-6">
      <div class="w-40 h-56 rounded-2xl overflow-hidden shrink-0 mx-auto sm:mx-0 shadow-md">
        ${renderCoverVisual(novel)}
      </div>
      <div class="flex-1">
        <div class="flex flex-wrap items-center gap-2.5 mb-2">
          <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-[#FCECE3] dark:bg-[#33262B] text-[#E57A63]">${escapeHtml(novel.status || "Ongoing")}</span>
          <span class="text-xs font-bold text-[#2A2320] dark:text-white">★ ${metrics.avgRating.toFixed(1)} ${metrics.ratingCount > 0 ? `(${metrics.ratingCount} votes)` : ""}</span>
          <span class="text-xs text-[#7B6F67] dark:text-[#A39A93]">👁 ${metrics.views.toLocaleString()} views</span>
        </div>

        <h1 class="text-2xl sm:text-3xl font-extrabold text-[#2A2320] dark:text-white leading-tight">${escapeHtml(novel.title)}</h1>
        <div class="text-xs text-[#7B6F67] dark:text-[#A39A93] mt-1.5">
          Author: <span class="font-semibold text-[#3A302C] dark:text-[#E5DFD9]">${escapeHtml(novel.author || "Unknown")}</span>
        </div>

        <div class="flex flex-wrap gap-1.5 mt-3">
          ${(novel.tags || []).map(t => `
            <span class="px-2.5 py-0.5 rounded-full text-[11px] bg-[#FDF9F3] dark:bg-[#2A2630] border border-[#EFE4D8] dark:border-[#3A3442] text-[#6E625B] dark:text-[#C5BDB6]">${escapeHtml(t)}</span>
          `).join("")}
        </div>

        <div class="mt-4 flex flex-wrap items-center gap-2">
          <span class="text-[11px] font-semibold text-[#7B6F67] dark:text-[#A39A93]">Rate this series:</span>
          <div class="flex items-center gap-1">
            ${[1, 2, 3, 4, 5].map(star => `
              <button
                onclick="rateNovel(${novel.id}, ${star})"
                title="Rate ${star} star${star > 1 ? "s" : ""}"
                class="text-lg transition-transform hover:scale-125 ${star <= metrics.userRating ? "text-[#F5A623]" : "text-[#D6C9BE] dark:text-[#4A4252] hover:text-[#F5A623]"}"
              >★</button>
            `).join("")}
          </div>
          ${metrics.userRating > 0 ? `<span class="text-[11px] text-[#E57A63] font-semibold">You rated ${metrics.userRating}★</span>` : ""}
        </div>

        <div class="flex flex-wrap gap-3 mt-5">
          ${chapters.length > 0 ? `
            <a href="${getReaderUrl(novel.id, 0, chapters[0].num)}" class="px-5 py-2.5 rounded-xl bg-[#E57A63] hover:bg-[#D6674F] text-white text-xs font-bold transition-colors">
              ▶ Read First Chapter
            </a>
          ` : `
            <span class="px-5 py-2.5 rounded-xl bg-[#E57A63]/40 text-white text-xs font-bold cursor-not-allowed">No Chapters Yet</span>
          `}
          <button onclick="toggleBookshelf(${novel.id})" class="px-4 py-2.5 rounded-xl border border-[#EFE4D8] dark:border-[#3A3442] text-xs font-semibold hover:border-[#E57A63]">
            ${inShelf ? "✓ Saved in Bookshelf" : "🔖 Add to Bookshelf"}
          </button>
        </div>
      </div>
    </div>

    <div class="mt-8 pt-6 border-t border-[#EFE4D8] dark:border-[#322C38]">
      <h2 class="text-xs font-extrabold uppercase tracking-wider text-[#7B6F67] dark:text-[#A39A93] mb-2.5">Synopsis</h2>
      <p class="text-xs sm:text-sm text-[#4A413C] dark:text-[#D5CEC8] leading-relaxed whitespace-pre-line">
        ${escapeHtml(novel.fullSynopsis || novel.synopsis || "No synopsis available yet.")}
      </p>
    </div>

    <div class="mt-8 pt-6 border-t border-[#EFE4D8] dark:border-[#322C38]">
      <h2 class="text-xs font-extrabold uppercase tracking-wider text-[#7B6F67] dark:text-[#A39A93] mb-3.5">
        Translated Chapters (${chapters.length})
      </h2>
      ${chapters.length === 0 ? `
        <p class="text-xs text-[#7B6F67] dark:text-[#A39A93]">No chapters released yet.</p>
      ` : `
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          ${chapters.map((chap, idx) => `
            <a href="${getReaderUrl(novel.id, idx, chap.num)}" class="flex items-center justify-between p-3 rounded-xl bg-[#FDF9F3] dark:bg-[#26222B] hover:border-[#E57A63] border border-[#EFE4D8] dark:border-[#342F3B] transition-colors">
              <span class="text-xs font-semibold text-[#2A2320] dark:text-white truncate">${escapeHtml(chap.title)}</span>
              <span class="text-[10.5px] text-[#9B8E85] shrink-0 ml-2">${escapeHtml(chap.time || "")}</span>
            </a>
          `).join("")}
        </div>
      `}
    </div>
  `;
}

// ==================== 12. CHAPTER READER PAGE (reader.html) ====================
const GLOSSARY_TERMS = {
  "Qi": "Spiritual energy cultivated by martial artists and immortals.",
  "Dantian": "The energy center located just below the navel where Qi is stored.",
  "Senior Brother": "Respectful title (Shixiong) used for an older male fellow disciple.",
  "Junior Sister": "Affectionate title (Shimei) used for a younger female fellow disciple.",
  "Spirit Stones": "Crystalline stones infused with Qi used as currency and cultivation fuel."
};

function formatChapterParagraphs(paragraphs) {
  return (paragraphs || []).map(p => {
    let html = escapeHtml(p);
    if (readerState.showGlossary) {
      Object.keys(GLOSSARY_TERMS).forEach(term => {
        const regex = new RegExp(`\\b(${term})\\b`, "g");
        html = html.replace(regex, `<span class="glossary-term" title="${GLOSSARY_TERMS[term]}">$1</span>`);
      });
    }
    return `<p>${html}</p>`;
  }).join("");
}

function initReaderPage() {
  const contentEl = document.getElementById("readerContent");
  if (!contentEl) return;

  const params = getQueryParams();
  const novelIdParam = params.get("novel") || params.get("id");
  const chIdxParam = Number(params.get("ch") || 0);
  const chNumParam = params.get("num");
  const novel = NOVELS.find(n => String(n.id) === String(novelIdParam));

  if (!novel || !novel.chapters || novel.chapters.length === 0) {
    const novelTitleEl = document.getElementById("readerNovelTitle");
    const chapTitleEl = document.getElementById("readerChapterTitle");
    if (novelTitleEl) novelTitleEl.textContent = "Lazy Mochi Reader";
    if (chapTitleEl) chapTitleEl.textContent = "Chapter Not Available";
    contentEl.innerHTML = `<p class="text-center font-sans text-xs text-[#8C7F77]">This chapter has not been published yet. Return to <a href="index.html" class="text-[#E57A63] underline">Home</a>.</p>`;
    return;
  }

  readerState.novelId = novel.id;
  if (chNumParam !== null) {
    const byNumIdx = novel.chapters.findIndex(c => Number(c.num) === Number(chNumParam));
    readerState.chapterIndex =
      byNumIdx !== -1
        ? byNumIdx
        : Math.max(0, Math.min(chIdxParam, novel.chapters.length - 1));
  } else {
    readerState.chapterIndex = Math.max(0, Math.min(chIdxParam, novel.chapters.length - 1));
  }

  const novelUrl = getNovelUrl(novel.id);
  const backLink = document.getElementById("backToNovelLink");
  const titleLink = document.getElementById("readerNovelTitle");
  const bottomLink = document.getElementById("bottomNovelIndexLink");
  if (backLink) backLink.href = novelUrl;
  if (titleLink) titleLink.href = novelUrl;
  if (bottomLink) bottomLink.href = novelUrl;

  renderReaderChapter();
}

function renderReaderChapter() {
  const novel = NOVELS.find(n => n.id === readerState.novelId);
  if (!novel) return;

  const chapters = novel.chapters;
  const chap = chapters[readerState.chapterIndex];
  const metrics = getNovelMetrics(novel);

  document.title = `${chap.title} — ${novel.title} | Lazy Mochi`;
  document.getElementById("readerNovelTitle").textContent = novel.title;
  document.getElementById("readerChapterTitle").textContent = chap.title;
  document.getElementById("readerMeta").textContent = `Translated by ${chap.translator || "Lazy Mochi"} • ${chap.time || "Recently published"} • 👁 ${metrics.views.toLocaleString()} series views`;

  const selectEl = document.getElementById("chapterSelect");
  selectEl.innerHTML = chapters.map((c, idx) => `
    <option value="${idx}" ${idx === readerState.chapterIndex ? "selected" : ""}>${escapeHtml(c.title)}</option>
  `).join("");

  const contentEl = document.getElementById("readerContent");
  contentEl.style.fontSize = `${readerState.fontSize}px`;
  contentEl.style.lineHeight = String(readerState.lineHeight);
  contentEl.innerHTML = formatChapterParagraphs(chap.content);

  document.getElementById("readerTranslatorNote").textContent =
    chap.note || "Thank you for reading on Lazy Mochi! Grab a warm cup of tea and enjoy the story.";

  const isFirst = readerState.chapterIndex === 0;
  const isLast = readerState.chapterIndex === chapters.length - 1;
  document.getElementById("prevChapTop").disabled = isFirst;
  document.getElementById("prevChapBottom").disabled = isFirst;
  document.getElementById("nextChapTop").disabled = isLast;
  document.getElementById("nextChapBottom").disabled = isLast;

  const newUrl = getReaderUrl(novel.id, readerState.chapterIndex, chap.num);
  window.history.replaceState({}, "", newUrl);

  subscribeToChapterComments(novel.id, chap.num);
}

function navigateChapter(delta) {
  const novel = NOVELS.find(n => n.id === readerState.novelId);
  if (!novel) return;
  const nextIdx = readerState.chapterIndex + delta;
  if (nextIdx >= 0 && nextIdx < novel.chapters.length) {
    readerState.chapterIndex = nextIdx;
    renderReaderChapter();
    incrementNovelView(novel.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
}

function selectChapterFromDropdown(val) {
  readerState.chapterIndex = Number(val);
  renderReaderChapter();
  if (readerState.novelId) incrementNovelView(readerState.novelId);
}

function changeReaderFontSize(delta) {
  readerState.fontSize = Math.max(14, Math.min(26, readerState.fontSize + delta));
  const contentEl = document.getElementById("readerContent");
  if (contentEl) contentEl.style.fontSize = `${readerState.fontSize}px`;
}

function changeReaderLineHeight(delta) {
  readerState.lineHeight = Math.max(1.4, Math.min(2.4, Number((readerState.lineHeight + delta).toFixed(1))));
  const contentEl = document.getElementById("readerContent");
  if (contentEl) contentEl.style.lineHeight = String(readerState.lineHeight);
}

function toggleGlossary() {
  readerState.showGlossary = !readerState.showGlossary;
  const btn = document.getElementById("glossaryToggleBtn");
  if (btn) btn.textContent = `Glossary Notes: ${readerState.showGlossary ? "ON" : "OFF"}`;
  renderReaderChapter();
}

// ==================== 13. LIVE CHAPTER COMMENTS ====================
function subscribeToChapterComments(novelId, chapterNum) {
  if (unsubscribeComments) {
    unsubscribeComments();
    unsubscribeComments = null;
  }
  liveChapterComments = [];
  renderChapterComments();

  if (!db || !activeAuthUser) return;

  const commentsCol = collection(db, "artifacts", appId, "public", "data", "chapterComments");
  unsubscribeComments = onSnapshot(
    commentsCol,
    snapshot => {
      const allDocs = [];
      snapshot.forEach(docSnap => allDocs.push({ id: docSnap.id, ...docSnap.data() }));
      liveChapterComments = allDocs
        .filter(c => String(c.novelId) === String(novelId) && Number(c.chapterNum) === Number(chapterNum))
        .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      renderChapterComments();
    },
    err => console.error("Live comments listener error:", err)
  );
}

function renderChapterComments() {
  const listEl = document.getElementById("chapterCommentsList");
  const countEl = document.getElementById("chapterCommentCount");
  const hintEl = document.getElementById("commentAuthorHint");

  if (countEl) countEl.textContent = liveChapterComments.length;
  if (hintEl) {
    hintEl.textContent = currentUser
      ? `Commenting as ${currentUser.name}`
      : "Sign in with a reader account to post comments";
  }
  if (!listEl) return;

  if (liveChapterComments.length === 0) {
    listEl.innerHTML = `
      <div class="rounded-2xl bg-white/70 dark:bg-[#1E1B22]/70 border border-[#EFE4D8] dark:border-[#322C38] p-6 text-center text-xs text-[#8C7F77] dark:text-[#A39A93]">
        No comments on this chapter yet. Be the first reader to leave your thoughts!
      </div>
    `;
    return;
  }

  listEl.innerHTML = liveChapterComments.map(c => {
    const isOwner = activeAuthUser && c.userId === activeAuthUser.uid;
    const dateStr = c.createdAt
      ? new Date(c.createdAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
      : "Just now";
    const safeAuthor = escapeHtml(c.authorName || "Mochi Reader");
    const safeText = escapeHtml(c.text || "");
    return `
      <div class="rounded-2xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] p-4 space-y-1.5">
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="w-6 h-6 rounded-full bg-[#FCECE3] dark:bg-[#31262B] text-[#E57A63] text-[11px] font-bold flex items-center justify-center">${safeAuthor.charAt(0).toUpperCase()}</span>
            <span class="text-xs font-bold text-[#2A2320] dark:text-white">${safeAuthor}</span>
            <span class="text-[10.5px] text-[#9B8E85]">• ${dateStr}</span>
          </div>
          ${isOwner ? `<button onclick="deleteChapterComment('${c.id}')" class="text-[11px] text-[#9B8E85] hover:text-[#E57A63]">Delete</button>` : ""}
        </div>
        <p class="text-xs text-[#4A413C] dark:text-[#D5CEC8] leading-relaxed whitespace-pre-line pl-8">${safeText}</p>
      </div>
    `;
  }).join("");
}

async function submitChapterComment(e) {
  e.preventDefault();
  if (!db || !activeAuthUser) {
    showToast("Connecting to live comments, please try again...");
    return;
  }
  if (!currentUser || activeAuthUser.isAnonymous) {
    showToast("Please sign in or create an account to post comments!");
    openLoginModal();
    return;
  }

  const input = document.getElementById("chapterCommentInput");
  const text = (input && input.value.trim()) || "";
  if (!text) return;

  const novel = NOVELS.find(n => n.id === readerState.novelId);
  if (!novel) return;
  const chap = novel.chapters[readerState.chapterIndex];

  try {
    const commentId = `cmt_${novel.id}_${chap.num}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const commentRef = doc(db, "artifacts", appId, "public", "data", "chapterComments", commentId);
    await setDoc(commentRef, {
      novelId: String(novel.id),
      chapterNum: Number(chap.num),
      userId: activeAuthUser.uid,
      authorName: currentUser.name,
      text,
      createdAt: Date.now()
    });
    input.value = "";
    showToast("Comment posted 💬");
  } catch (err) {
    console.error("Failed to post comment:", err);
    showToast("Could not post comment right now.");
  }
}

async function deleteChapterComment(commentId) {
  if (!db || !activeAuthUser) return;
  try {
    const commentRef = doc(db, "artifacts", appId, "public", "data", "chapterComments", commentId);
    await deleteDoc(commentRef);
    showToast("Comment deleted");
  } catch (err) {
    console.error("Failed to delete comment:", err);
  }
}

// ==================== 14. THEME, DROPDOWN TOGGLE & READER AUTH ====================
function applyTheme(mode) {
  themeMode = mode === "dark" ? "dark" : "light";
  const isDark = themeMode === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  try {
    localStorage.setItem("lazy_mochi_theme", themeMode);
  } catch (e) {}
  const icon = document.getElementById("themeIcon");
  if (icon) icon.textContent = isDark ? "🌙" : "☀️";
}

async function toggleTheme() {
  const nextTheme = themeMode === "dark" ? "light" : "dark";
  applyTheme(nextTheme);
  await saveUserProfileToCloud();
}

function toggleNotifications() {
  ensureNavbarNotificationBell();
  const dd = document.getElementById("notifDropdown");
  if (dd) {
    dd.classList.toggle("hidden");
    if (!dd.classList.contains("hidden")) {
      renderNotifications();
    }
  }
}

function toggleMobileMenu() {
  const mm = document.getElementById("mobileMenu");
  if (mm) mm.classList.toggle("hidden");
}

function switchAuthTab(mode) {
  authModalMode = mode;
  openLoginModal();
}

function openLoginModal() {
  const modalBody = document.getElementById("utilityModalBody");
  if (!modalBody) return;

  if (currentUser) {
    const adminStatus = isCurrentUserAdmin();
    modalBody.innerHTML = `
      <div class="space-y-4 text-center py-2">
        <div class="flex justify-center">${getMochiCatSvg("w-14 h-11")}</div>
        <div>
          <h3 class="text-lg font-extrabold text-[#2A2320] dark:text-white">${escapeHtml(currentUser.name)}</h3>
          <p class="text-[11px] text-[#8C7F77] dark:text-[#A39A93] mt-0.5">${escapeHtml(currentUser.email || "")}</p>
          ${adminStatus ? `<span class="inline-block mt-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-[#FCECE3] dark:bg-[#31262B] text-[#E57A63]">✍️ Admin &amp; Translator Account</span>` : ""}
        </div>
        <div class="rounded-2xl bg-[#FDF9F3] dark:bg-[#26222B] border border-[#EFE4D8] dark:border-[#342F3B] p-3 text-xs space-y-1">
          <div class="font-bold text-[#2A2320] dark:text-white">Cross-Device Sync Active ✓</div>
          <div class="text-[#7B6F67] dark:text-[#A39A93]">${bookshelf.length} saved series synced across your devices</div>
        </div>
        ${adminStatus ? `
          <a href="admin.html" class="block w-full py-2.5 rounded-xl bg-[#E57A63] hover:bg-[#D6674F] text-white text-xs font-bold transition-colors">
            Open Admin Studio →
          </a>
        ` : ""}
        <button onclick="logoutUser()" class="w-full py-2.5 rounded-xl border border-[#EFE4D8] dark:border-[#342F3B] text-xs font-semibold hover:text-[#E57A63] transition-colors">
          Sign Out
        </button>
      </div>
    `;
  } else {
    const isRegister = authModalMode === "register";
    modalBody.innerHTML = `
      <div class="space-y-4">
        <div class="text-center space-y-1">
          <div class="flex justify-center">${getMochiCatSvg("w-14 h-11")}</div>
          <h3 class="text-lg font-extrabold text-[#2A2320] dark:text-white">${isRegister ? "Create Reader Account" : "Reader Sign In"}</h3>
          <p class="text-xs text-[#7B6F67] dark:text-[#A39A93]">Sync your bookshelf across phone &amp; laptop, get release alerts, and rate series.</p>
        </div>

        <div class="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#FDF9F3] dark:bg-[#26222B] border border-[#EFE4D8] dark:border-[#342F3B] text-xs font-semibold">
          <button type="button" onclick="switchAuthTab('login')" class="py-1.5 rounded-lg transition-colors ${!isRegister ? "bg-white dark:bg-[#1E1B22] text-[#E57A63] shadow-2xs" : "text-[#7B6F67] dark:text-[#A39A93]"}">Sign In</button>
          <button type="button" onclick="switchAuthTab('register')" class="py-1.5 rounded-lg transition-colors ${isRegister ? "bg-white dark:bg-[#1E1B22] text-[#E57A63] shadow-2xs" : "text-[#7B6F67] dark:text-[#A39A93]"}">Create Account</button>
        </div>

        <form onsubmit="submitAuthForm(event)" class="space-y-3">
          ${isRegister ? `
            <div>
              <label class="block text-[11px] font-semibold text-[#5A4F49] dark:text-[#C5BDB6] mb-1">Reader Nickname</label>
              <input id="authNicknameInput" type="text" required placeholder="e.g. MochiLover" class="w-full px-3.5 py-2 rounded-xl bg-[#FDF9F3] dark:bg-[#26222B] border border-[#EFE4D8] dark:border-[#342F3B] text-xs focus:outline-none focus:border-[#E57A63]" />
            </div>
          ` : ""}
          <div>
            <label class="block text-[11px] font-semibold text-[#5A4F49] dark:text-[#C5BDB6] mb-1">Email Address</label>
            <input id="authEmailInput" type="email" required placeholder="reader@example.com" class="w-full px-3.5 py-2 rounded-xl bg-[#FDF9F3] dark:bg-[#26222B] border border-[#EFE4D8] dark:border-[#342F3B] text-xs focus:outline-none focus:border-[#E57A63]" />
          </div>
          <div>
            <label class="block text-[11px] font-semibold text-[#5A4F49] dark:text-[#C5BDB6] mb-1">Password</label>
            <input id="authPasswordInput" type="password" minlength="6" required placeholder="Minimum 6 characters" class="w-full px-3.5 py-2 rounded-xl bg-[#FDF9F3] dark:bg-[#26222B] border border-[#EFE4D8] dark:border-[#342F3B] text-xs focus:outline-none focus:border-[#E57A63]" />
          </div>
          <div id="authErrorBox" class="hidden text-[11px] text-[#D94E4E] bg-[#FCECE3]/70 dark:bg-[#332226] px-3 py-2 rounded-xl"></div>
          <button id="authSubmitBtn" type="submit" class="w-full py-2.5 rounded-xl bg-[#E57A63] hover:bg-[#D6674F] text-white text-xs font-bold transition-colors">
            ${isRegister ? "Create Account & Sync" : "Sign In"}
          </button>
        </form>
      </div>
    `;
  }
  document.getElementById("utilityModal").classList.remove("hidden");
}

async function submitAuthForm(e) {
  e.preventDefault();
  if (!auth) {
    showToast("Account service is unavailable in offline preview.");
    return;
  }

  const email = document.getElementById("authEmailInput").value.trim();
  const password = document.getElementById("authPasswordInput").value;
  const errorBox = document.getElementById("authErrorBox");
  const submitBtn = document.getElementById("authSubmitBtn");

  errorBox.classList.add("hidden");
  submitBtn.disabled = true;
  submitBtn.textContent = authModalMode === "register" ? "Creating account..." : "Signing in...";

  isSigningIn = true;
  try {
    await setPersistence(auth, browserLocalPersistence);
    if (authModalMode === "register") {
      const nickname = document.getElementById("authNicknameInput").value.trim() || email.split("@")[0];
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(cred.user, { displayName: nickname });
      activeAuthUser = cred.user;
      currentUser = { uid: cred.user.uid, name: nickname, email };
      saveAuthCache(currentUser);
      await saveUserProfileToCloud();
      showToast(`Account created! Welcome to Lazy Mochi, ${nickname}`);
    } else {
      const cred = await signInWithEmailAndPassword(auth, email, password);
      activeAuthUser = cred.user;
      const displayName = cred.user.displayName || email.split("@")[0];
      currentUser = { uid: cred.user.uid, name: displayName, email };
      saveAuthCache(currentUser);
      showToast(`Welcome back, ${displayName}!`);
    }
    updateLoginUI();
    refreshAllViews();
    closeUtilityModal();
  } catch (err) {
    let friendly = "Authentication failed. Please check your details and try again.";
    if (err.code === "auth/email-already-in-use") {
      friendly = "This email already has an account. Try signing in instead.";
    } else if (
      err.code === "auth/invalid-credential" ||
      err.code === "auth/wrong-password" ||
      err.code === "auth/user-not-found"
    ) {
      friendly = "Incorrect email or password.";
    } else if (err.code === "auth/weak-password") {
      friendly = "Please choose a password with at least 6 characters.";
    }
    errorBox.textContent = friendly;
    errorBox.classList.remove("hidden");
  } finally {
    isSigningIn = false;
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.textContent = authModalMode === "register" ? "Create Account & Sync" : "Sign In";
    }
  }
}

async function logoutUser() {
  if (!auth) return;
  isSigningIn = true;
  try {
    await signOut(auth);
    saveAuthCache(null);
    bookshelf = [];
    currentUser = null;
    updateLoginUI();
    refreshAllViews();
    renderChapterComments();
    closeUtilityModal();
    await signInAnonymously(auth);
    showToast("Signed out");
  } catch (err) {
    console.error("Sign out error:", err);
  } finally {
    isSigningIn = false;
  }
}

function updateLoginUI() {
  const label = document.getElementById("loginLabel");
  if (label) label.textContent = currentUser ? currentUser.name : "Log In";

  ensureNavbarNotificationBell();

  const adminStatus = isCurrentUserAdmin();
  const loginBtn = document.getElementById("loginBtn");
  let adminNavBtn = document.getElementById("adminNavBtn");

  if (adminStatus && loginBtn && loginBtn.parentElement && !window.location.pathname.endsWith("admin.html")) {
    if (!adminNavBtn) {
      adminNavBtn = document.createElement("a");
      adminNavBtn.id = "adminNavBtn";
      adminNavBtn.href = "admin.html";
      adminNavBtn.className =
        "flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#E57A63] hover:bg-[#D6674F] text-white text-xs font-bold shadow-xs transition-colors shrink-0";
      adminNavBtn.innerHTML = `<span>✍️</span><span class="hidden sm:inline">Admin Studio</span>`;
      loginBtn.parentElement.insertBefore(adminNavBtn, loginBtn);
    }
  } else if (adminNavBtn) {
    adminNavBtn.remove();
  }
}

function closeUtilityModal() {
  const modal = document.getElementById("utilityModal");
  if (modal) modal.classList.add("hidden");
}

// ==================== 15. DYNAMIC SITE GENRES & CATALOG SYNC ====================
function broadcastGenresUpdated() {
  window.SITE_GENRES = [...SITE_GENRES];
  renderGenreFilters();
  renderGenresDirectory();
  renderAdminStudio();
  window.dispatchEvent(
    new CustomEvent("lazyMochiGenresUpdated", { detail: { genres: [...SITE_GENRES] } })
  );
}

function loadLocalGenresFallback() {
  try {
    const raw = localStorage.getItem("lazy_mochi_site_genres");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        SITE_GENRES = parsed.map(g => String(g).trim()).filter(Boolean);
        window.SITE_GENRES = [...SITE_GENRES];
      }
    }
  } catch (e) {}
}

async function saveSiteGenres(genresList) {
  const cleaned = [];
  const seen = new Set();
  for (const item of genresList || []) {
    const trimmed = String(item || "").trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      cleaned.push(trimmed);
    }
  }

  SITE_GENRES = cleaned.length > 0 ? cleaned : [...DEFAULT_SITE_GENRES];
  try {
    localStorage.setItem("lazy_mochi_site_genres", JSON.stringify(SITE_GENRES));
  } catch (e) {}

  broadcastGenresUpdated();

  if (db && activeAuthUser) {
    try {
      const genresRef = doc(db, "artifacts", appId, "public", "data", "siteSettings", "genres");
      await setDoc(
        genresRef,
        {
          list: SITE_GENRES,
          updatedAt: Date.now()
        },
        { merge: true }
      );
    } catch (err) {
      console.error("Failed to save site genres to Firestore:", err);
      throw err;
    }
  }
  return [...SITE_GENRES];
}

function startSiteGenresListener() {
  if (!db || !activeAuthUser) return;
  if (unsubscribeGenres) unsubscribeGenres();

  const genresRef = doc(db, "artifacts", appId, "public", "data", "siteSettings", "genres");
  unsubscribeGenres = onSnapshot(
    genresRef,
    docSnap => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        if (Array.isArray(data.list) && data.list.length > 0) {
          SITE_GENRES = data.list.map(g => String(g).trim()).filter(Boolean);
          try {
            localStorage.setItem("lazy_mochi_site_genres", JSON.stringify(SITE_GENRES));
          } catch (e) {}
          broadcastGenresUpdated();
        }
      }
    },
    err => console.error("Site genres listener error:", err)
  );
}

function saveLocalCatalogCache() {
  const customOnly = NOVELS.filter(n => !STATIC_NOVELS.some(s => s.id === n.id));
  const serialized = JSON.stringify(customOnly);
  try {
    localStorage.setItem("lazy_mochi_novels_catalog", serialized);
    localStorage.setItem("lazy_mochi_custom_novels", serialized);
  } catch (e) {
    console.warn("Local storage quota reached:", e);
  }
}

function loadLocalCatalogFallback() {
  try {
    const raw =
      localStorage.getItem("lazy_mochi_novels_catalog") ||
      localStorage.getItem("lazy_mochi_custom_novels");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        NOVELS = [...STATIC_NOVELS, ...parsed];
      }
    }
  } catch (e) {}
}

function startCatalogListener() {
  if (!db || !activeAuthUser) return;
  if (unsubscribeCatalog) unsubscribeCatalog();

  const catalogCol = collection(db, "artifacts", appId, "public", "data", "novelsCatalog");
  unsubscribeCatalog = onSnapshot(
    catalogCol,
    snapshot => {
      const cloudNovels = [];
      snapshot.forEach(docSnap => {
        cloudNovels.push(docSnap.data());
      });
      cloudNovels.sort((a, b) => Number(a.id || 0) - Number(b.id || 0));

      const localRaw = localStorage.getItem("lazy_mochi_novels_catalog");
      let localList = [];
      try {
        localList = localRaw ? JSON.parse(localRaw) : [];
      } catch (e) {}

      const cloudIds = new Set(cloudNovels.map(n => String(n.id)));
      const localOnly = Array.isArray(localList)
        ? localList.filter(n => !cloudIds.has(String(n.id)))
        : [];

      NOVELS = [...STATIC_NOVELS, ...cloudNovels, ...localOnly];
      saveLocalCatalogCache();
      refreshAllViews();

      if (readerState.novelId && document.getElementById("readerContent")) {
        renderReaderChapter();
      }
    },
    err => console.error("Catalog listener error:", err)
  );
}

function startPublicStatsListener() {
  if (!db || !activeAuthUser) return;
  if (unsubscribeStats) unsubscribeStats();

  const statsCol = collection(db, "artifacts", appId, "public", "data", "novelStats");
  unsubscribeStats = onSnapshot(
    statsCol,
    snapshot => {
      const nextStats = {};
      snapshot.forEach(docSnap => {
        nextStats[docSnap.id] = docSnap.data();
      });
      liveNovelStats = nextStats;
      renderFeatured();
      renderNovelsGrid();
      renderTrending();
      renderNovelDetailPage();
      renderLatestUpdatesPage();
      renderGenresDirectory();
      renderRankingsPage();
      if (readerState.novelId) {
        const novel = NOVELS.find(n => n.id === readerState.novelId);
        const chap = novel && novel.chapters[readerState.chapterIndex];
        const metaEl = document.getElementById("readerMeta");
        if (novel && chap && metaEl) {
          const metrics = getNovelMetrics(novel);
          metaEl.textContent = `Translated by ${chap.translator || "Lazy Mochi"} • ${chap.time || "Recently published"} • 👁 ${metrics.views.toLocaleString()} series views`;
        }
      }
    },
    err => console.error("Live stats listener error:", err)
  );
}

function startUserProfileSync(user) {
  if (unsubscribeUserDoc) {
    unsubscribeUserDoc();
    unsubscribeUserDoc = null;
  }

  if (!db || !user || user.isAnonymous) {
    currentUser = null;
    bookshelf = [];
    saveAuthCache(null);
    updateLoginUI();
    refreshAllViews();
    renderChapterComments();
    return;
  }

  currentUser = {
    uid: user.uid,
    name: user.displayName || (user.email ? user.email.split("@")[0] : "Mochi Reader"),
    email: user.email || ""
  };
  saveAuthCache(currentUser);
  updateLoginUI();
  refreshAllViews();
  renderChapterComments();

  const profileRef = doc(db, "artifacts", appId, "users", user.uid, "profile", "settings");
  unsubscribeUserDoc = onSnapshot(
    profileRef,
    docSnap => {
      if (docSnap.exists()) {
        const data = docSnap.data();
        bookshelf = Array.isArray(data.bookshelf) ? data.bookshelf : [];
        if (Array.isArray(data.readNotifIds)) {
          data.readNotifIds.forEach(id => readNotifIds.add(String(id)));
          saveLocalReadNotifs();
        }
        if (data.theme) applyTheme(data.theme);
        if (data.displayName) {
          currentUser.name = data.displayName;
          saveAuthCache(currentUser);
          updateLoginUI();
        }
      } else {
        bookshelf = [];
      }
      renderFeatured();
      renderBookshelfWidget();
      renderNovelDetailPage();
      renderNotifications();
    },
    err => console.error("Profile sync listener error:", err)
  );
}

async function initCloudServices() {
  if (!auth || !db) return;

  if (window.location.protocol === "file:") {
    showToast(
      "⚠️ Dibuka via file:// — sesi login akan ter-reset tiap pindah halaman. Gunakan Live Server (http://127.0.0.1:5500) atau hosting web."
    );
  }

  try {
    await setPersistence(auth, browserLocalPersistence);
  } catch (persistErr) {
    console.warn("Persistence setup warning:", persistErr);
  }

  // Subscribe to auth state changes FIRST so persisted sessions are captured cleanly
  onAuthStateChanged(auth, user => {
    activeAuthUser = user;
    if (user) {
      startSiteGenresListener();
      startCatalogListener();
      startPublicStatsListener();
      startReleaseFeedListener();
      startUserProfileSync(user);
      if (readerState.novelId) {
        const novel = NOVELS.find(n => n.id === readerState.novelId);
        const chap = novel && novel.chapters[readerState.chapterIndex];
        if (chap) subscribeToChapterComments(novel.id, chap.num);
        if (!hasRecordedPageView) {
          hasRecordedPageView = true;
          incrementNovelView(novel.id);
        }
      }
    } else if (!isSigningIn) {
      currentUser = null;
      bookshelf = [];
      saveAuthCache(null);
      updateLoginUI();
      refreshAllViews();
    }
  });

  // Wait for Firebase Auth to restore any existing browserLocalPersistence session
  // BEFORE deciding whether to fall back to signInAnonymously
  try {
    if (typeof auth.authStateReady === "function") {
      await auth.authStateReady();
    }
    if (!auth.currentUser && !isSigningIn) {
      await signInAnonymously(auth);
    }
  } catch (err) {
    console.error("Initial auth restoration error:", err);
  }
}

function refreshAllViews() {
  renderNotifications();
  renderFeatured();
  renderGenreFilters();
  renderNovelsGrid();
  renderTrending();
  renderBookshelfWidget();
  renderNovelDetailPage();
  renderLatestUpdatesPage();
  renderGenresDirectory();
  renderRankingsPage();
  renderAdminStudio();
}

// ==================== 16. TRANSLATOR & ADMIN STUDIO (admin.html) ====================
async function persistNovelRecord(novelObj) {
  saveLocalCatalogCache();

  if (db && activeAuthUser) {
    const docRef = doc(
      db,
      "artifacts",
      appId,
      "public",
      "data",
      "novelsCatalog",
      String(novelObj.id)
    );
    await setDoc(docRef, novelObj, { merge: true });
    return { cloudSynced: true };
  }
  return { cloudSynced: false };
}

async function handleAdminCreateNovel(event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }

  if (!isCurrentUserAdmin()) {
    if (!currentUser || !currentUser.email) {
      showToast("Please sign in with your Admin email account first.");
      openLoginModal();
    } else {
      showToast(
        `Access denied: "${currentUser.email}" is not listed in ADMIN_EMAILS inside app.js.`
      );
    }
    return;
  }

  const titleEl = document.getElementById("admNovelTitle");
  const title = (titleEl?.value || "").trim();
  if (!title) {
    showToast("Please enter the English title of the series.");
    return;
  }

  const author = (document.getElementById("admNovelAuthor")?.value || "").trim() || "Unknown Author";
  const status = document.getElementById("admNovelStatus")?.value || "Ongoing";
  const primaryCategory = document.getElementById("admNovelCategory")?.value || SITE_GENRES[0] || "Xianxia/Wuxia";
  const themeKey = document.getElementById("admNovelCoverTheme")?.value || "peach";
  const rawTags = (document.getElementById("admNovelTags")?.value || "").trim();
  const synopsis = (document.getElementById("admNovelSynopsis")?.value || "").trim();
  const featured = Boolean(document.getElementById("admNovelFeatured")?.checked);

  const uploadedDataUrl = String(window.uploadedNewCoverDataUrl || "").trim();
  const inputUrl = String(document.getElementById("admNovelCoverUrl")?.value || "").trim();
  const resolvedCoverImage = uploadedDataUrl || inputUrl;

  const isValidCover =
    resolvedCoverImage.startsWith("data:image/") ||
    resolvedCoverImage.startsWith("https://") ||
    resolvedCoverImage.startsWith("http://");

  const baseCover = COVER_PRESETS[themeKey] || COVER_PRESETS.peach;
  const coverStyle = isValidCover
    ? { ...baseCover, coverImage: resolvedCoverImage }
    : { ...baseCover };

  const tags = rawTags
    ? rawTags.split(",").map(t => t.trim()).filter(Boolean)
    : [primaryCategory];

  const newNovel = {
    id: Date.now(),
    title,
    author,
    status,
    rating: 5.0,
    featured,
    primaryCategory,
    tags,
    synopsis,
    fullSynopsis: synopsis,
    coverStyle,
    chapters: []
  };

  NOVELS.push(newNovel);
  saveLocalCatalogCache();
  refreshAllViews();

  if (event && event.target && typeof event.target.reset === "function") {
    event.target.reset();
  }
  const featuredCheckbox = document.getElementById("admNovelFeatured");
  if (featuredCheckbox) featuredCheckbox.checked = true;

  window.uploadedNewCoverDataUrl = "";
  if (typeof window.clearNewCoverSelection === "function") {
    window.clearNewCoverSelection();
  }
  if (typeof window.renderQuickGenrePills === "function") {
    window.renderQuickGenrePills();
  }

  try {
    const res = await persistNovelRecord(newNovel);
    if (res.cloudSynced) {
      showToast("Series created & synced to cloud! 🚀");
    } else {
      showToast("Series created locally (offline mode).");
    }
  } catch (err) {
    console.error("Firestore save error when creating series:", err);
    if (err && (err.code === "permission-denied" || String(err.message).includes("permission"))) {
      showToast(
        "Saved locally! To sync to cloud, allow write access in Firebase Console → Firestore Rules."
      );
    } else {
      showToast("Series saved locally, but cloud sync encountered an error.");
    }
  }
}

async function handleAdminPublishChapter(event) {
  if (event && typeof event.preventDefault === "function") {
    event.preventDefault();
  }

  if (!isCurrentUserAdmin()) {
    showToast("Please sign in with your Admin email account to publish chapters.");
    return;
  }

  const novelId = Number(document.getElementById("admChapNovelSelect")?.value || 0);
  const novel = NOVELS.find(n => Number(n.id) === novelId);
  if (!novel) {
    showToast("Please create or select a series first.");
    return;
  }

  const num = Number(document.getElementById("admChapNum")?.value || 1);
  const title = (document.getElementById("admChapTitle")?.value || "").trim() || `Chapter ${num}`;
  const translator =
    (document.getElementById("admChapTranslator")?.value || "").trim() ||
    (currentUser ? currentUser.name : "Lazy Mochi");
  const rawBody = document.getElementById("admChapBody")?.value || "";
  const note = (document.getElementById("admChapNote")?.value || "").trim();

  const paragraphs = rawBody
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0);

  if (paragraphs.length === 0) {
    showToast("Please paste at least one paragraph of translated text.");
    return;
  }

  const newChapter = {
    num,
    title,
    time: "Just now",
    translator,
    note,
    content: paragraphs
  };

  novel.chapters = Array.isArray(novel.chapters) ? novel.chapters : [];
  const existingIdx = novel.chapters.findIndex(c => Number(c.num) === num);
  if (existingIdx !== -1) {
    novel.chapters[existingIdx] = newChapter;
  } else {
    novel.chapters.push(newChapter);
  }
  novel.chapters.sort((a, b) => Number(a.num) - Number(b.num));

  try {
    await persistNovelRecord(novel);
    await recordChapterReleaseEvent({
      novel,
      chapterNum: num,
      chapterTitle: title,
      batchCount: 1
    });
    refreshAllViews();
    showToast(`Published "${title}" (${paragraphs.length} paragraphs) 🚀`);
  } catch (err) {
    console.error("Chapter publish Firestore error:", err);
    refreshAllViews();
    showToast("Published locally! Check Firestore Rules to enable cloud sync.");
  }

  const titleInput = document.getElementById("admChapTitle");
  const bodyInput = document.getElementById("admChapBody");
  const noteInput = document.getElementById("admChapNote");
  if (titleInput) titleInput.value = "";
  if (bodyInput) bodyInput.value = "";
  if (noteInput) noteInput.value = "";
  updateAdminParagraphCount();
  prefillNextChapterNumber();
}

async function saveBulkChaptersToCatalog(novelId, chaptersList, options = {}) {
  if (!isCurrentUserAdmin()) {
    throw new Error("Admin sign-in required.");
  }

  const novel = NOVELS.find(n => Number(n.id) === Number(novelId));
  if (!novel) {
    throw new Error("Target series not found.");
  }

  const conflictMode = options.conflictMode || "overwrite";
  novel.chapters = Array.isArray(novel.chapters) ? [...novel.chapters] : [];

  let publishedCount = 0;
  let skippedCount = 0;
  let latestPublishedChap = null;

  for (const incoming of chaptersList || []) {
    const num = Number(incoming.num);
    const existingIdx = novel.chapters.findIndex(c => Number(c.num) === num);

    if (existingIdx !== -1) {
      if (conflictMode === "skip") {
        skippedCount++;
        continue;
      }
      novel.chapters[existingIdx] = {
        ...novel.chapters[existingIdx],
        ...incoming,
        num
      };
      publishedCount++;
      latestPublishedChap = novel.chapters[existingIdx];
    } else {
      const created = {
        ...incoming,
        num
      };
      novel.chapters.push(created);
      publishedCount++;
      latestPublishedChap = created;
    }
  }

  novel.chapters.sort((a, b) => Number(a.num) - Number(b.num));

  try {
    await persistNovelRecord(novel);
    if (publishedCount > 0 && latestPublishedChap) {
      await recordChapterReleaseEvent({
        novel,
        chapterNum: latestPublishedChap.num,
        chapterTitle: latestPublishedChap.title,
        batchCount: publishedCount
      });
    }
  } catch (err) {
    console.error("Bulk save Firestore error:", err);
    if (err && (err.code === "permission-denied" || String(err.message).includes("permission"))) {
      showToast("Saved locally! Update Firestore Rules to enable cloud sync.");
    }
  }

  refreshAllViews();
  return { publishedCount, skippedCount };
}

function prefillNextChapterNumber() {
  const selectEl = document.getElementById("admChapNovelSelect");
  const numInput = document.getElementById("admChapNum");
  if (!selectEl || !numInput) return;

  const novel = NOVELS.find(n => String(n.id) === String(selectEl.value));
  const nextNum = novel && Array.isArray(novel.chapters) ? novel.chapters.length + 1 : 1;
  numInput.value = nextNum;
}

function updateAdminParagraphCount() {
  const bodyEl = document.getElementById("admChapBody");
  const countEl = document.getElementById("admParagraphCounter");
  if (!bodyEl || !countEl) return;
  const count = bodyEl.value.split(/\r?\n/).map(l => l.trim()).filter(Boolean).length;
  countEl.textContent = `${count} paragraph${count === 1 ? "" : "s"}`;
}

async function deleteAdminNovel(novelId) {
  if (!isCurrentUserAdmin()) {
    showToast("Admin sign-in required.");
    return;
  }

  const idx = NOVELS.findIndex(n => Number(n.id) === Number(novelId));
  if (idx === -1) return;
  const removed = NOVELS.splice(idx, 1)[0];

  saveLocalCatalogCache();

  if (db && activeAuthUser) {
    try {
      await deleteDoc(
        doc(db, "artifacts", appId, "public", "data", "novelsCatalog", String(removed.id))
      );
    } catch (e) {
      console.error("Delete from Firestore warning:", e);
    }
  }

  refreshAllViews();
  showToast(`Deleted "${removed.title}"`);
}

async function deleteAdminChapter(novelId, chapterNum) {
  if (!isCurrentUserAdmin()) {
    showToast("Admin sign-in required.");
    return;
  }

  const novel = NOVELS.find(n => Number(n.id) === Number(novelId));
  if (!novel || !Array.isArray(novel.chapters)) return;

  novel.chapters = novel.chapters.filter(c => Number(c.num) !== Number(chapterNum));

  try {
    await persistNovelRecord(novel);
    refreshAllViews();
    showToast(`Deleted Chapter ${chapterNum} from "${novel.title}"`);
  } catch (err) {
    console.error("Delete chapter error:", err);
    refreshAllViews();
    showToast("Chapter removed locally.");
  }
}

function copyCatalogCode() {
  const codeBlock = `const STATIC_NOVELS = ${JSON.stringify(NOVELS, null, 2)};`;
  const temp = document.createElement("textarea");
  temp.value = codeBlock;
  document.body.appendChild(temp);
  temp.select();
  try {
    document.execCommand("copy");
    showToast("Copied NOVELS code backup to clipboard 📋");
  } catch (e) {
    showToast("Could not copy automatically.");
  }
  document.body.removeChild(temp);
}

function renderAdminStudio() {
  const selectEl = document.getElementById("admChapNovelSelect");
  const listEl = document.getElementById("adminCatalogList");
  const badgeEl = document.getElementById("admSeriesTotalBadge");
  const storageBadge = document.getElementById("adminStorageBadge");
  const catSelectEl = document.getElementById("admNovelCategory");
  if (!selectEl || !listEl) return;

  if (catSelectEl && SITE_GENRES.length > 0) {
    const prevCat = catSelectEl.value;
    catSelectEl.innerHTML = SITE_GENRES.map(g => {
      const safe = escapeHtml(g);
      return `<option value="${safe}" ${g === prevCat ? "selected" : ""}>${safe}</option>`;
    }).join("");
  }

  if (!isCurrentUserAdmin()) {
    const mainEl = document.querySelector("main");
    if (mainEl) {
      mainEl.innerHTML = `
        <div class="max-w-md mx-auto my-12 rounded-3xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] p-8 text-center space-y-4 shadow-xs">
          <div class="flex justify-center">${getMochiCatSvg("w-16 h-12")}</div>
          <h1 class="text-xl font-extrabold text-[#2A2320] dark:text-white">Admin Access Only</h1>
          <p class="text-xs text-[#7B6F67] dark:text-[#A39A93] leading-relaxed">
            ${currentUser
              ? `Akun <strong>${escapeHtml(currentUser.email)}</strong> tidak terdaftar di <code>ADMIN_EMAILS</code> pada <code>app.js</code>.`
              : "Silakan masuk menggunakan akun Admin / Translator untuk mengelola novel dan chapter."}
          </p>
          <button onclick="openLoginModal()" class="w-full py-2.5 rounded-xl bg-[#E57A63] hover:bg-[#D6674F] text-white text-xs font-bold transition-colors">
            ${currentUser ? "Ganti Akun" : "Log In sebagai Admin"}
          </button>
        </div>
      `;
    }
    return;
  }

  if (storageBadge) {
    storageBadge.textContent =
      db && activeAuthUser ? "☁️ Live Cloud Sync Active" : "💾 Local Browser Storage";
  }
  if (badgeEl) badgeEl.textContent = `${NOVELS.length} Series`;

  const prevVal = selectEl.value;
  if (NOVELS.length === 0) {
    selectEl.innerHTML = `<option value="">-- Create a series on the left first --</option>`;
  } else {
    selectEl.innerHTML = NOVELS.map(n => `
      <option value="${n.id}" ${String(n.id) === String(prevVal) ? "selected" : ""}>${escapeHtml(n.title)} (${(n.chapters || []).length} ch.)</option>
    `).join("");
    prefillNextChapterNumber();
  }

  if (NOVELS.length === 0) {
    listEl.innerHTML = `
      <div class="rounded-2xl bg-[#FDF9F3] dark:bg-[#26222B] border border-dashed border-[#E2C9BC] dark:border-[#3D3442] p-8 text-center text-xs text-[#7B6F67] dark:text-[#A39A93]">
        No series published yet. Use the <strong>Add New Series</strong> form above to launch your first webnovel!
      </div>
    `;
    return;
  }

  listEl.innerHTML = NOVELS.map(novel => {
    const chaps = novel.chapters || [];
    return `
      <div class="rounded-2xl bg-[#FDF9F3] dark:bg-[#26222B] border border-[#EFE4D8] dark:border-[#342F3B] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div class="w-11 h-14 rounded-xl overflow-hidden shrink-0 border border-[#EFE4D8] dark:border-[#342F3B]">
            ${renderCoverVisual(novel)}
          </div>
          <div class="min-w-0 space-y-1">
            <div class="flex items-center gap-2">
              <a href="${getNovelUrl(novel.id)}" class="text-sm font-extrabold text-[#2A2320] dark:text-white hover:text-[#E57A63] truncate">${escapeHtml(novel.title)}</a>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#FCECE3] dark:bg-[#31262B] text-[#E57A63] shrink-0">${escapeHtml(novel.status || "Ongoing")}</span>
            </div>
            <div class="text-[11px] text-[#8C7F77] dark:text-[#A39A93] truncate">
              Author: ${escapeHtml(novel.author || "Unknown")} • ${chaps.length} Chapters • Category: ${escapeHtml(novel.primaryCategory || "General")}
            </div>
          </div>
        </div>
        <div class="flex items-center gap-2 shrink-0">
          <a href="${getNovelUrl(novel.id)}" class="px-3 py-1.5 rounded-xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] text-xs font-semibold hover:border-[#E57A63]">Open Page</a>
          <button onclick="deleteAdminNovel(${novel.id})" class="px-3 py-1.5 rounded-xl bg-white dark:bg-[#1E1B22] border border-[#EFE4D8] dark:border-[#322C38] text-xs font-semibold text-[#D94E4E] hover:bg-[#FCECE3]">Delete</button>
        </div>
      </div>
    `;
  }).join("");
}

// ==================== 17. GLOBAL EXPORTS & BOOTSTRAP ====================
window.ADMIN_EMAILS = ADMIN_EMAILS;
window.isCurrentUserAdmin = isCurrentUserAdmin;
window.SITE_GENRES = SITE_GENRES;
window.DEFAULT_SITE_GENRES = [...DEFAULT_SITE_GENRES];
window.saveSiteGenres = saveSiteGenres;
window.getAdminNovelsList = () => NOVELS;

window.toggleTheme = toggleTheme;
window.toggleNotifications = toggleNotifications;
window.markNotifsRead = markNotifsRead;
window.setNotifFilterTab = setNotifFilterTab;
window.openNotificationRelease = openNotificationRelease;
window.requestBrowserNotificationPermission = requestBrowserNotificationPermission;

window.toggleMobileMenu = toggleMobileMenu;
window.openLoginModal = openLoginModal;
window.switchAuthTab = switchAuthTab;
window.submitAuthForm = submitAuthForm;
window.logoutUser = logoutUser;
window.closeUtilityModal = closeUtilityModal;
window.showToast = showToast;

window.handleSearch = handleSearch;
window.clearSearch = clearSearch;
window.resetAllFilters = resetAllFilters;
window.selectGenre = selectGenre;
window.prevFeatured = prevFeatured;
window.nextFeatured = nextFeatured;
window.setFeaturedIndex = setFeaturedIndex;

window.toggleBookshelf = toggleBookshelf;
window.rateNovel = rateNovel;
window.navigateChapter = navigateChapter;
window.selectChapterFromDropdown = selectChapterFromDropdown;
window.changeReaderFontSize = changeReaderFontSize;
window.changeReaderLineHeight = changeReaderLineHeight;
window.toggleGlossary = toggleGlossary;
window.submitChapterComment = submitChapterComment;
window.deleteChapterComment = deleteChapterComment;

window.setUpdatesFilter = setUpdatesFilter;
window.selectGenresDirectoryTag = selectGenresDirectoryTag;
window.renderGenresDirectory = renderGenresDirectory;
window.resetGenresDirectory = resetGenresDirectory;
window.setRankingTab = setRankingTab;

window.handleAdminCreateNovel = handleAdminCreateNovel;
window.handleAdminPublishChapter = handleAdminPublishChapter;
window.saveBulkChaptersToCatalog = saveBulkChaptersToCatalog;
window.prefillNextChapterNumber = prefillNextChapterNumber;
window.updateAdminParagraphCount = updateAdminParagraphCount;
window.deleteAdminNovel = deleteAdminNovel;
window.deleteAdminChapter = deleteAdminChapter;
window.copyCatalogCode = copyCatalogCode;

window.addEventListener("DOMContentLoaded", () => {
  try {
    const savedTheme = localStorage.getItem("lazy_mochi_theme");
    if (savedTheme) applyTheme(savedTheme);
  } catch (e) {}

  hydrateAuthFromCache();
  loadLocalReleaseFeed();
  loadLocalGenresFallback();
  loadLocalCatalogFallback();
  ensureNavbarNotificationBell();
  updateLoginUI();
  refreshAllViews();
  initReaderPage();
  initCloudServices();
});

// ==================== KO-FI FLOATING WIDGET (STICKY DI LAPTOP & HP) ====================
const KOFI_URL = 'https://ko-fi.com/diniatk';

function initKofiWidget({ autoPopupOnce = false, autoPopupDelayMs = 6000 } = {}) {
  // Sembunyikan di Admin Studio (atau halaman dengan <body data-hide-kofi="true">)
  const isAdminPage = /(?:^|\/)admin\.html$/i.test(window.location.pathname);
  if (isAdminPage || document.body?.dataset?.hideKofi === 'true') return;

  // Sinkronkan link inline yang pakai data-kofi-link
  document.querySelectorAll('[data-kofi-link]').forEach((el) => {
    el.setAttribute('href', KOFI_URL);
    el.setAttribute('target', '_blank');
    el.setAttribute('rel', 'noopener noreferrer');
  });

  if (document.getElementById('kofiWidgetRoot')) return;

  // CSS langsung (tanpa tergantung scan Tailwind CDN) supaya 100% nempel di HP & laptop
  if (!document.getElementById('kofiWidgetStyles')) {
    const style = document.createElement('style');
    style.id = 'kofiWidgetStyles';
    style.textContent = `
      @keyframes kofiPopIn {
        0% { opacity: 0; transform: translateY(10px) scale(0.94); }
        100% { opacity: 1; transform: translateY(0) scale(1); }
      }

      #kofiToggleBtn {
        position: fixed;
        right: calc(1rem + env(safe-area-inset-right, 0px));
        bottom: calc(1rem + env(safe-area-inset-bottom, 0px));
        z-index: 45; /* Di atas header (40), di bawah modal Login & toast (50) */
        box-sizing: border-box;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.45rem;
        padding: 0.65rem 0.95rem;
        border-radius: 9999px;
        background: #E57A63;
        color: #FFFFFF;
        font-family: 'Poppins', sans-serif;
        font-size: 0.75rem;
        font-weight: 700;
        line-height: 1;
        border: 1px solid rgba(255, 255, 255, 0.25);
        box-shadow: 0 10px 25px -5px rgba(229, 122, 99, 0.45), 0 4px 10px rgba(0, 0, 0, 0.14);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        touch-action: manipulation;
        animation: kofiPopIn 0.3s ease-out;
        transition: background-color 0.2s ease, box-shadow 0.2s ease;
      }

      #kofiToggleBtn:hover {
        background: #D6674F;
      }

      #kofiPopupCard {
        position: fixed;
        right: calc(1rem + env(safe-area-inset-right, 0px));
        bottom: calc(4.35rem + env(safe-area-inset-bottom, 0px));
        z-index: 45;
        box-sizing: border-box;
        width: min(300px, calc(100vw - 2rem));
        max-height: calc(100vh - 6.5rem);
        max-height: calc(100dvh - 6.5rem);
        overflow-y: auto;
        border-radius: 1.5rem;
        background: #FFFFFF;
        border: 1px solid #EFE4D8;
        box-shadow: 0 20px 45px rgba(0, 0, 0, 0.18);
        font-family: 'Poppins', sans-serif;
        transform-origin: bottom right;
        visibility: hidden;
        opacity: 0;
        transform: translateY(8px) scale(0.95);
        pointer-events: none;
        transition: opacity 0.2s ease, transform 0.2s ease, visibility 0.2s ease;
      }

      #kofiPopupCard.is-open {
        visibility: visible;
        opacity: 1;
        transform: translateY(0) scale(1);
        pointer-events: auto;
      }

      .kofi-popup-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.5rem;
        padding: 0.85rem 1.2rem;
        background: #FCECE3;
        border-bottom: 1px solid #F5DACE;
      }

      .kofi-popup-eyebrow {
        font-size: 0.68rem;
        font-weight: 800;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: #E57A63;
      }

      #kofiCloseBtn {
        width: 1.75rem;
        height: 1.75rem;
        border-radius: 9999px;
        border: 1px solid #F5DACE;
        background: rgba(255, 255, 255, 0.85);
        color: #7B6F67;
        font-size: 0.75rem;
        font-weight: 700;
        display: flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        transition: color 0.15s ease;
      }

      #kofiCloseBtn:hover {
        color: #E57A63;
      }

      .kofi-popup-body {
        padding: 1.15rem 1.2rem;
        display: flex;
        flex-direction: column;
        gap: 0.85rem;
      }

      .kofi-popup-title {
        font-family: 'Cormorant Garamond', Georgia, serif;
        font-size: 1.45rem;
        font-weight: 700;
        line-height: 1.15;
        color: #2A2320;
      }

      .kofi-popup-text {
        margin-top: 0.25rem;
        font-size: 0.75rem;
        line-height: 1.6;
        color: #6E625B;
      }

      .kofi-cta-link {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 0.5rem;
        width: 100%;
        padding: 0.65rem 1rem;
        border-radius: 0.75rem;
        background: #E57A63;
        color: #FFFFFF;
        text-decoration: none;
        font-size: 0.75rem;
        font-weight: 700;
        box-sizing: border-box;
        transition: background-color 0.2s ease;
      }

      .kofi-cta-link:hover {
        background: #D6674F;
      }

      .kofi-popup-foot {
        text-align: center;
        font-size: 0.65rem;
        color: #8C7F77;
      }

      /* Dark mode mengikuti class .dark di <html> */
      html.dark #kofiPopupCard {
        background: #1E1B22;
        border-color: #322C38;
        box-shadow: 0 20px 45px rgba(0, 0, 0, 0.45);
      }
      html.dark .kofi-popup-header {
        background: #261F25;
        border-bottom-color: #3A2D36;
      }
      html.dark #kofiCloseBtn {
        background: #1E1B22;
        border-color: #3A2D36;
        color: #B5ADA6;
      }
      html.dark .kofi-popup-title {
        color: #FFFFFF;
      }
      html.dark .kofi-popup-text {
        color: #B5ADA6;
      }
      html.dark .kofi-popup-foot {
        color: #A39A93;
      }

      @media (min-width: 640px) {
        #kofiToggleBtn {
          right: 1.25rem;
          bottom: 1.25rem;
          padding: 0.72rem 1rem;
        }
        #kofiPopupCard {
          right: 1.25rem;
          bottom: 4.65rem;
        }
      }
    `;
    document.head.appendChild(style);
  }

  // Geser toast ke atas supaya tidak ketiban tombol Ko-fi
  const toastContainer = document.getElementById('toastContainer');
  if (toastContainer) {
    toastContainer.classList.remove('bottom-5');
    toastContainer.style.bottom = 'calc(4.75rem + env(safe-area-inset-bottom, 0px))';
  }

  const cupSvg = `
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex-shrink:0">
      <path d="M4 7h12v7a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V7Z" />
      <path d="M16 9h2a3 3 0 0 1 0 6h-2" />
      <path d="M10 14.5s-2.5-1.5-2.5-3.2a1.4 1.4 0 0 1 2.5-.9 1.4 1.4 0 0 1 2.5.9c0 1.7-2.5 3.2-2.5 3.2Z" fill="currentColor" stroke="none" />
    </svg>
  `;

  const root = document.createElement('div');
  root.id = 'kofiWidgetRoot';
  root.innerHTML = `
    <div id="kofiPopupCard" role="dialog" aria-label="Support Lazy Mochi on Ko-fi" aria-hidden="true">
      <div class="kofi-popup-header">
        <span class="kofi-popup-eyebrow">Support Lazy Mochi</span>
        <button id="kofiCloseBtn" type="button" aria-label="Close support popup">✕</button>
      </div>
      <div class="kofi-popup-body">
        <div>
          <div class="kofi-popup-title">Enjoying the stories?</div>
          <p class="kofi-popup-text">
            Chapters stay free for everyone. If you'd like to keep the cozy shelf running (and fuel late-night translating), a small tip on Ko-fi means a lot!
          </p>
        </div>
        <a href="${KOFI_URL}" target="_blank" rel="noopener noreferrer" class="kofi-cta-link">
          ${cupSvg}
          <span>Buy Me a Coffee on Ko-fi</span>
        </a>
        <div class="kofi-popup-foot">ko-fi.com/diniatk • 100% optional</div>
      </div>
    </div>

    <button
      id="kofiToggleBtn"
      type="button"
      aria-expanded="false"
      aria-controls="kofiPopupCard"
      aria-label="Support Lazy Mochi on Ko-fi"
    >
      ${cupSvg}
      <span>Support</span>
    </button>
  `;

  document.body.appendChild(root);

  const card = document.getElementById('kofiPopupCard');
  const toggleBtn = document.getElementById('kofiToggleBtn');
  const closeBtn = document.getElementById('kofiCloseBtn');
  let isOpen = false;

  const setOpen = (open) => {
    isOpen = open;
    toggleBtn.setAttribute('aria-expanded', String(open));
    card.setAttribute('aria-hidden', String(!open));
    card.classList.toggle('is-open', open);
  };

  toggleBtn.addEventListener('click', () => setOpen(!isOpen));
  closeBtn.addEventListener('click', () => setOpen(false));
  document.addEventListener('click', (e) => {
    if (isOpen && !root.contains(e.target)) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) setOpen(false);
  });

  if (autoPopupOnce && !sessionStorage.getItem('lazy_mochi_kofi_shown')) {
    setTimeout(() => {
      if (!isOpen) {
        setOpen(true);
        sessionStorage.setItem('lazy_mochi_kofi_shown', '1');
      }
    }, autoPopupDelayMs);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => initKofiWidget());
} else {
  initKofiWidget();
}

// ==================== HAMBURGER MENU & SEARCH OVERLAY ====================
const SEARCH_TARGET_PAGE = 'index.html'; // Ganti ke 'novels.html' jika halaman daftar novelmu terpisah

window.syncMobileThemeLabel = function () {
  const isDark = document.documentElement.classList.contains('dark');
  const icon = document.getElementById('themeIconMobile');
  const label = document.getElementById('themeLabelMobile');
  if (icon) icon.textContent = isDark ? '🌙' : '☀️';
  if (label) label.textContent = isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode';
};

window.toggleMobileMenu = function (open) {
  const drawer = document.getElementById('mobileNavDrawer');
  const backdrop = document.getElementById('mobileNavBackdrop');
  const btn = document.getElementById('mobileMenuBtn');
  if (!drawer || !backdrop) return;
  backdrop.classList.toggle('hidden', !open);
  drawer.classList.toggle('translate-x-full', !open);
  if (btn) btn.setAttribute('aria-expanded', String(open));
  if (open) syncMobileThemeLabel();
};

window.openSearchOverlay = function () {
  const overlay = document.getElementById('searchOverlay');
  const input = document.getElementById('headerSearchInput');
  if (!overlay) return;
  toggleMobileMenu(false);
  overlay.classList.remove('hidden');
  setTimeout(() => input?.focus(), 40);
};

window.closeSearchOverlay = function () {
  const overlay = document.getElementById('searchOverlay');
  if (overlay) overlay.classList.add('hidden');
};

window.handleHeaderSearch = function (event) {
  event.preventDefault();
  const input = document.getElementById('headerSearchInput');
  const query = (input?.value || '').trim();
  if (!query) return;
  window.location.href = `${SEARCH_TARGET_PAGE}?q=${encodeURIComponent(query)}`;
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    toggleMobileMenu(false);
    closeSearchOverlay();
  }
});

document.addEventListener('DOMContentLoaded', () => syncMobileThemeLabel());