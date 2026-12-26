/* ==========================================================================
   ESL Spoken Practice Web App (690 Topics · 13,800 B1-B2 Audio Q&As)
   Zero-dependency static app for GitHub Pages + Web Speech API TTS
   ========================================================================== */

const STORAGE_KEYS = {
  PRACTICED: "esl_practiced_topics_v1",
  STARRED_TOPICS: "esl_starred_topics_v1",
  SAVED_CARDS: "esl_saved_cards_v1",
  VOICE: "esl_voice_uri_v1",
  RATE: "esl_speech_rate_v1",
  THEME: "esl_theme_v1",
  TIP_DISMISSED: "esl_tip_dismissed_v1",
};

const state = {
  index: null,
  catCache: new Map(),
  selectedCategory: "ALL",
  searchQuery: "",
  viewMode: "topic", // "topic" | "saved"
  currentTopicId: 1,
  currentTopicData: null,
  sectionFilter: "all", // "all" | "a" | "b"
  selfTestMode: false,

  practiced: new Set(),
  starredTopics: new Set(),
  savedCards: {}, // key: `${topicId}_${sec}_${idx}` -> { topicId, topicTitle, sec, idx, q, a, p }

  // TTS state
  voices: [],
  selectedVoiceURI: "",
  rate: 1.0,
  isPlaying: false,
  isAutoPlaying: false,
  playToken: 0,
  activeCardKey: null,
  activePart: null, // "q" | "a" | "p"
  loopCardKey: null,
};

const els = {};

// ---------------- Initialization ----------------
document.addEventListener("DOMContentLoaded", async () => {
  cacheElements();
  loadPreferences();
  applyTheme();
  bindEvents();
  initSpeechSynthesis();
  await loadIndex();
});

function cacheElements() {
  const ids = [
    "sidebar", "mobileOverlay", "openSidebarBtn", "closeSidebarBtn",
    "globalStats", "progressText", "progressFill",
    "searchInput", "randomBtn", "savedCardsBtn", "savedCardCount",
    "categoryBar", "topicListCount", "clearFiltersBtn", "topicList",
    "playAllBtn", "playAllIcon", "playAllText", "stopAudioBtn", "playModeSelect",
    "voiceSelect", "rateSelect", "selfTestBtn", "selfTestIcon", "themeBtn",
    "voiceTipBanner", "dismissTipBtn", "contentMain",
    "nowPlayingBar", "nowPlayingText", "miniStopBtn"
  ];
  ids.forEach((id) => {
    els[id] = document.getElementById(id);
  });
}

function loadPreferences() {
  try {
    state.practiced = new Set(JSON.parse(localStorage.getItem(STORAGE_KEYS.PRACTICED) || "[]"));
    state.starredTopics = new Set(JSON.parse(localStorage.getItem(STORAGE_KEYS.STARRED_TOPICS) || "[]"));
    state.savedCards = JSON.parse(localStorage.getItem(STORAGE_KEYS.SAVED_CARDS) || "{}");
    state.selectedVoiceURI = localStorage.getItem(STORAGE_KEYS.VOICE) || "";
    const savedRate = parseFloat(localStorage.getItem(STORAGE_KEYS.RATE) || "1");
    state.rate = Number.isFinite(savedRate) ? savedRate : 1.0;
    els.rateSelect.value = String(state.rate);
  } catch (e) {
    console.warn("Failed to restore preferences:", e);
  }
  updateSavedCount();
}

function saveSet(key, setObj) {
  try {
    localStorage.setItem(key, JSON.stringify([...setObj]));
  } catch (_) {}
}

function saveObject(key, obj) {
  try {
    localStorage.setItem(key, JSON.stringify(obj));
  } catch (_) {}
}

function applyTheme() {
  const saved = localStorage.getItem(STORAGE_KEYS.THEME);
  const prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = saved || (prefersDark ? "dark" : "light");
  document.documentElement.setAttribute("data-theme", theme);
  els.themeBtn.textContent = theme === "dark" ? "☀️" : "🌙";
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute("data-theme");
  const next = cur === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem(STORAGE_KEYS.THEME, next);
  els.themeBtn.textContent = next === "dark" ? "☀️" : "🌙";
}

function bindEvents() {
  els.openSidebarBtn.addEventListener("click", () => toggleSidebar(true));
  els.closeSidebarBtn.addEventListener("click", () => toggleSidebar(false));
  els.mobileOverlay.addEventListener("click", () => toggleSidebar(false));

  els.searchInput.addEventListener("input", (e) => {
    state.searchQuery = e.target.value.trim().toLowerCase();
    renderTopicList();
  });

  els.clearFiltersBtn.addEventListener("click", () => {
    state.selectedCategory = "ALL";
    state.searchQuery = "";
    els.searchInput.value = "";
    renderCategories();
    renderTopicList();
  });

  els.randomBtn.addEventListener("click", () => {
    if (!state.index) return;
    const pool = getFilteredTopics();
    const list = pool.length ? pool : state.index.topics;
    const pick = list[Math.floor(Math.random() * list.length)];
    openTopic(pick.id);
    toggleSidebar(false);
  });

  els.savedCardsBtn.addEventListener("click", () => {
    stopSpeech();
    state.viewMode = state.viewMode === "saved" ? "topic" : "saved";
    els.savedCardsBtn.classList.toggle("active", state.viewMode === "saved");
    if (state.viewMode === "saved") {
      renderSavedCardsView();
    } else {
      openTopic(state.currentTopicId);
    }
    toggleSidebar(false);
  });

  els.playAllBtn.addEventListener("click", () => {
    if (state.isAutoPlaying) {
      stopSpeech();
    } else {
      startAutoPlay();
    }
  });

  els.stopAudioBtn.addEventListener("click", stopSpeech);
  els.miniStopBtn.addEventListener("click", stopSpeech);

  els.voiceSelect.addEventListener("change", (e) => {
    state.selectedVoiceURI = e.target.value;
    localStorage.setItem(STORAGE_KEYS.VOICE, state.selectedVoiceURI);
  });

  els.rateSelect.addEventListener("change", (e) => {
    state.rate = parseFloat(e.target.value) || 1.0;
    localStorage.setItem(STORAGE_KEYS.RATE, String(state.rate));
  });

  els.selfTestBtn.addEventListener("click", () => {
    state.selfTestMode = !state.selfTestMode;
    els.selfTestBtn.classList.toggle("active", state.selfTestMode);
    els.selfTestIcon.textContent = state.selfTestMode ? "👁️" : "🙈";
    if (state.viewMode === "topic" && state.currentTopicData) {
      renderCurrentTopic();
    } else if (state.viewMode === "saved") {
      renderSavedCardsView();
    }
  });

  els.themeBtn.addEventListener("click", toggleTheme);

  els.dismissTipBtn.addEventListener("click", () => {
    els.voiceTipBanner.classList.add("hidden");
    localStorage.setItem(STORAGE_KEYS.TIP_DISMISSED, "1");
  });

  window.addEventListener("hashchange", () => {
    const id = parseTopicIdFromHash();
    if (id && id !== state.currentTopicId) {
      openTopic(id, false);
    }
  });

  window.addEventListener("beforeunload", () => {
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
  });
}

function toggleSidebar(open) {
  els.sidebar.classList.toggle("open", open);
  els.mobileOverlay.classList.toggle("open", open);
}

// ---------------- Data Loading ----------------
async function loadIndex() {
  try {
    const res = await fetch("data/index.json");
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    state.index = await res.json();
    els.globalStats.textContent = `${state.index.totalTopics} Topics · ${state.index.totalQuestions.toLocaleString()} Q&As`;
    updateProgressUI();
    renderCategories();
    renderTopicList();

    const hashId = parseTopicIdFromHash();
    const initialId = (hashId && state.index.topics.some((t) => t.id === hashId)) ? hashId : 1;
    await openTopic(initialId, false);
  } catch (err) {
    els.contentMain.innerHTML = `
      <div class="empty-state">
        <h3>无法加载题库数据</h3>
        <p>请通过本地服务器（如 <code>python -m http.server</code>）或 GitHub Pages 打开本页面，避免直接双击 HTML 导致浏览器拦截 fetch 请求。</p>
        <p style="margin-top:8px;font-size:12px;">错误详情：${escapeHtml(err.message)}</p>
      </div>`;
  }
}

function parseTopicIdFromHash() {
  const m = window.location.hash.match(/topic=(\d+)/);
  return m ? parseInt(m[1], 10) : null;
}

async function fetchCategory(cat) {
  if (state.catCache.has(cat)) return state.catCache.get(cat);
  const res = await fetch(`data/cat_${encodeURIComponent(cat)}.json`);
  if (!res.ok) throw new Error(`Failed to load category ${cat}`);
  const data = await res.json();
  state.catCache.set(cat, data);
  return data;
}

async function openTopic(topicId, updateHash = true) {
  if (!state.index) return;
  const meta = state.index.topics.find((t) => t.id === topicId);
  if (!meta) return;

  stopSpeech();
  state.viewMode = "topic";
  els.savedCardsBtn.classList.remove("active");
  state.currentTopicId = topicId;
  state.sectionFilter = "all";

  if (updateHash) {
    history.replaceState(null, "", `#topic=${topicId}`);
  }

  // Highlight active item in sidebar
  document.querySelectorAll(".topic-item.active").forEach((el) => el.classList.remove("active"));
  const activeBtn = els.topicList.querySelector(`.topic-item[data-id="${topicId}"]`);
  if (activeBtn) {
    activeBtn.classList.add("active");
    activeBtn.scrollIntoView({ block: "nearest" });
  }

  els.contentMain.innerHTML = `<div class="empty-state"><div class="spinner"></div><p>Loading ${escapeHtml(meta.t)}...</p></div>`;

  try {
    const catData = await fetchCategory(meta.c);
    state.currentTopicData = catData[String(topicId)];
    renderCurrentTopic();
    els.contentMain.scrollTop = 0;
  } catch (err) {
    els.contentMain.innerHTML = `<div class="empty-state"><h3>加载失败</h3><p>${escapeHtml(err.message)}</p></div>`;
  }
}

// ---------------- Sidebar Rendering ----------------
function renderCategories() {
  const frag = document.createDocumentFragment();
  const makePill = (val, label) => {
    const btn = document.createElement("button");
    btn.className = "cat-pill" + (state.selectedCategory === val ? " active" : "");
    btn.textContent = label;
    btn.setAttribute("role", "tab");
    btn.addEventListener("click", () => {
      state.selectedCategory = val;
      renderCategories();
      renderTopicList();
    });
    return btn;
  };

  frag.appendChild(makePill("ALL", "All"));
  frag.appendChild(makePill("STARRED", "★ 收藏"));
  state.index.categories.forEach((cat) => {
    const label = cat.name.length === 1 ? cat.name : cat.name[0] + cat.name.slice(1).toLowerCase();
    frag.appendChild(makePill(cat.name, label));
  });

  els.categoryBar.innerHTML = "";
  els.categoryBar.appendChild(frag);
}

function getFilteredTopics() {
  if (!state.index) return [];
  const q = state.searchQuery;
  return state.index.topics.filter((t) => {
    if (state.selectedCategory === "STARRED") {
      if (!state.starredTopics.has(t.id)) return false;
    } else if (state.selectedCategory !== "ALL") {
      if (t.c !== state.selectedCategory) return false;
    }
    if (q) {
      return t.t.toLowerCase().includes(q) || String(t.id) === q;
    }
    return true;
  });
}

function renderTopicList() {
  const list = getFilteredTopics();
  els.topicListCount.textContent = `${list.length} 个话题`;
  const hasFilter = state.selectedCategory !== "ALL" || state.searchQuery !== "";
  els.clearFiltersBtn.classList.toggle("hidden", !hasFilter);

  const frag = document.createDocumentFragment();
  if (!list.length) {
    const empty = document.createElement("div");
    empty.style.cssText = "padding:24px 12px;text-align:center;color:var(--text-muted);font-size:13px;";
    empty.textContent = state.selectedCategory === "STARRED" ? "还没有收藏的话题，点击话题右上角 ★ 即可收藏。" : "没有匹配的话题。";
    frag.appendChild(empty);
  } else {
    list.forEach((t) => {
      const btn = document.createElement("button");
      btn.className = "topic-item" + (state.viewMode === "topic" && t.id === state.currentTopicId ? " active" : "");
      btn.dataset.id = t.id;
      const doneHtml = state.practiced.has(t.id) ? `<span class="badge-done" title="已练习">✓</span>` : "";
      const starHtml = state.starredTopics.has(t.id) ? `<span class="badge-star" title="已收藏">★</span>` : "";
      btn.innerHTML = `
        <span class="topic-num">#${t.id}</span>
        <span class="topic-name">${escapeHtml(t.t)}</span>
        <span class="topic-badges">${starHtml}${doneHtml}</span>
      `;
      btn.addEventListener("click", () => {
        openTopic(t.id);
        toggleSidebar(false);
      });
      frag.appendChild(btn);
    });
  }

  els.topicList.innerHTML = "";
  els.topicList.appendChild(frag);
}

function updateProgressUI() {
  if (!state.index) return;
  const total = state.index.totalTopics;
  const done = state.practiced.size;
  els.progressText.textContent = `${done} / ${total}`;
  els.progressFill.style.width = `${Math.min(100, (done / total) * 100).toFixed(1)}%`;
}

function updateSavedCount() {
  els.savedCardCount.textContent = Object.keys(state.savedCards).length;
}

// ---------------- Main Topic Rendering ----------------
function renderCurrentTopic() {
  const t = state.currentTopicData;
  if (!t) return;

  const isDone = state.practiced.has(t.id);
  const isStarred = state.starredTopics.has(t.id);
  const totalTopics = state.index.totalTopics;
  const catLabel = t.c.length === 1 ? `Category ${t.c}` : t.c[0] + t.c.slice(1).toLowerCase();

  let html = `<div class="content-inner">`;

  // Hero card
  html += `
    <section class="topic-hero">
      <div class="topic-hero-top">
        <div>
          <div class="topic-meta">
            <span class="cat-tag">${escapeHtml(catLabel)}</span>
            <span class="id-tag">Topic #${t.id} / ${totalTopics}</span>
          </div>
          <h2 class="topic-heading">${escapeHtml(t.t)}</h2>
        </div>
        <div class="topic-actions">
          <button id="markPracticedBtn" class="btn btn-sm ${isDone ? "btn-primary playing" : "btn-outline"}">
            ${isDone ? "✓ 已练习" : "○ 标记已练"}
          </button>
          <button id="starTopicBtn" class="btn btn-sm btn-outline ${isStarred ? "active" : ""}">
            ${isStarred ? "★ 已收藏" : "☆ 收藏话题"}
          </button>
        </div>
      </div>

      <div class="topic-hero-bottom">
        <div class="tab-group" role="tablist">
          <button class="tab-btn ${state.sectionFilter === "all" ? "active" : ""}" data-sec="all">All (20)</button>
          <button class="tab-btn ${state.sectionFilter === "a" ? "active" : ""}" data-sec="a">Student A (10)</button>
          <button class="tab-btn ${state.sectionFilter === "b" ? "active" : ""}" data-sec="b">Student B (10)</button>
        </div>
        <div class="nav-arrows">
          <button id="prevTopicBtn" class="btn btn-sm btn-ghost" ${t.id <= 1 ? "disabled" : ""}>← 上一话题</button>
          <button id="nextTopicBtn" class="btn btn-sm btn-ghost" ${t.id >= totalTopics ? "disabled" : ""}>下一话题 →</button>
        </div>
      </div>
    </section>
  `;

  if (state.sectionFilter === "all" || state.sectionFilter === "a") {
    html += `<div class="section-label">Student A's Questions</div>`;
    t.a.forEach((qa, idx) => {
      html += buildQACardHtml(t.id, t.t, "a", idx, qa);
    });
  }

  if (state.sectionFilter === "all" || state.sectionFilter === "b") {
    html += `<div class="section-label">Student B's Questions</div>`;
    t.b.forEach((qa, idx) => {
      html += buildQACardHtml(t.id, t.t, "b", idx, qa);
    });
  }

  // Bottom quick navigation
  html += `
    <div style="display:flex;justify-content:space-between;margin-top:24px;padding-top:14px;border-top:1px solid var(--border);">
      <button class="btn btn-outline bottom-prev" ${t.id <= 1 ? "disabled" : ""}>← 上一话题</button>
      <button class="btn btn-primary bottom-done">${isDone ? "✓ 已完成本话题" : "✓ 完成练习并去下一话题"}</button>
      <button class="btn btn-outline bottom-next" ${t.id >= totalTopics ? "disabled" : ""}>下一话题 →</button>
    </div>
  `;

  html += `</div>`;
  els.contentMain.innerHTML = html;

  // Bind hero events
  document.getElementById("markPracticedBtn").addEventListener("click", () => togglePracticed(t.id));
  document.getElementById("starTopicBtn").addEventListener("click", () => toggleStarTopic(t.id));
  document.getElementById("prevTopicBtn").addEventListener("click", () => t.id > 1 && openTopic(t.id - 1));
  document.getElementById("nextTopicBtn").addEventListener("click", () => t.id < totalTopics && openTopic(t.id + 1));

  els.contentMain.querySelector(".bottom-prev").addEventListener("click", () => t.id > 1 && openTopic(t.id - 1));
  els.contentMain.querySelector(".bottom-next").addEventListener("click", () => t.id < totalTopics && openTopic(t.id + 1));
  els.contentMain.querySelector(".bottom-done").addEventListener("click", () => {
    if (!state.practiced.has(t.id)) {
      state.practiced.add(t.id);
      saveSet(STORAGE_KEYS.PRACTICED, state.practiced);
      updateProgressUI();
      renderTopicList();
    }
    if (t.id < totalTopics) {
      openTopic(t.id + 1);
    } else {
      renderCurrentTopic();
    }
  });

  els.contentMain.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      stopSpeech();
      state.sectionFilter = btn.dataset.sec;
      renderCurrentTopic();
    });
  });

  bindQACardEvents(els.contentMain);
}

function buildQACardHtml(topicId, topicTitle, sec, idx, qa, showSource = false) {
  const key = `${topicId}_${sec}_${idx}`;
  const qLabel = `${sec.toUpperCase()}${idx + 1}`;
  const isSaved = Boolean(state.savedCards[key]);
  const isBlur = state.selfTestMode;

  const phraseChips = parsePhrases(qa.p).map((item) => {
    if (item.zh) {
      return `
        <button class="phrase-chip" data-speak-phrase="${escapeAttr(item.en)}" title="点击收听短语发音">
          <span>🔊</span>
          <span class="phrase-en">${escapeHtml(item.en)}</span>
          <span class="phrase-zh">${escapeHtml(item.zh)}</span>
        </button>`;
    }
    return `<span class="phrase-chip"><span class="phrase-en">${escapeHtml(item.en)}</span></span>`;
  }).join("");

  const sourceRow = showSource ? `
    <div class="saved-source">
      <span>来自话题：<a data-jump-topic="${topicId}">#${topicId} ${escapeHtml(topicTitle)}</a></span>
    </div>` : "";

  return `
    <article class="qa-card ${isBlur ? "blurred-card" : ""}" data-card-key="${key}" data-q="${escapeAttr(qa.q)}" data-a="${escapeAttr(qa.a)}">
      ${sourceRow}
      <div class="qa-header">
        <button class="qa-question-btn" data-action="speak-q" title="点击收听问题朗读">
          <span class="qa-q-badge">${qLabel}</span>
          <span>${escapeHtml(qa.q)}</span>
        </button>
        <div class="card-tools">
          <button class="speak-pill" data-action="speak-q" title="收听问题">🔊 问</button>
          <button class="star-btn ${isSaved ? "saved" : ""}" data-action="toggle-save"
            data-topic-id="${topicId}" data-topic-title="${escapeAttr(topicTitle)}"
            data-sec="${sec}" data-idx="${idx}" data-p="${escapeAttr(qa.p || "")}"
            title="${isSaved ? "取消收藏此问答" : "收藏此问答与短语"}">${isSaved ? "★" : "☆"}</button>
        </div>
      </div>

      <div class="qa-answer-wrap ${isBlur ? "blurred" : ""}">
        <div class="reveal-overlay" data-action="reveal">
          <span class="reveal-pill">👁️ 点击展开参考回答</span>
        </div>
        <div class="qa-answer-text" data-action="speak-a" title="点击收听回答朗读">${escapeHtml(qa.a)}</div>
        <div class="qa-answer-actions">
          <button class="speak-pill" data-action="speak-a" title="收听示范回答">🔊 听回答</button>
          <button class="speak-pill" data-action="speak-qa" title="先听问题再听回答">▶ 问+答</button>
          <button class="speak-pill" data-action="loop-a" title="循环单句复读，方便跟读模仿">🔁 单句复读</button>
        </div>
      </div>

      ${phraseChips ? `
        <div class="qa-phrases">
          <span class="phrases-label">💡 地道表达：</span>
          ${phraseChips}
        </div>` : ""}
    </article>
  `;
}

function bindQACardEvents(container) {
  container.querySelectorAll(".qa-card").forEach((card) => {
    const key = card.dataset.cardKey;
    const qText = card.dataset.q;
    const aText = card.dataset.a;

    card.querySelectorAll('[data-action="speak-q"]').forEach((btn) => {
      btn.addEventListener("click", () => speakSingle(key, "q", qText, `Question: ${qText}`));
    });

    card.querySelectorAll('[data-action="speak-a"]').forEach((btn) => {
      btn.addEventListener("click", () => speakSingle(key, "a", aText, `Answer: ${aText}`));
    });

    const qaBtn = card.querySelector('[data-action="speak-qa"]');
    if (qaBtn) {
      qaBtn.addEventListener("click", () => speakPair(key, qText, aText));
    }

    const loopBtn = card.querySelector('[data-action="loop-a"]');
    if (loopBtn) {
      loopBtn.addEventListener("click", () => {
        if (state.loopCardKey === key && state.isPlaying) {
          stopSpeech();
        } else {
          startLoopAnswer(key, aText);
        }
      });
    }

    const reveal = card.querySelector('[data-action="reveal"]');
    if (reveal) {
      reveal.addEventListener("click", () => {
        card.classList.remove("blurred-card");
        card.querySelector(".qa-answer-wrap").classList.remove("blurred");
      });
    }

    const saveBtn = card.querySelector('[data-action="toggle-save"]');
    if (saveBtn) {
      saveBtn.addEventListener("click", () => {
        if (state.savedCards[key]) {
          delete state.savedCards[key];
          saveBtn.classList.remove("saved");
          saveBtn.textContent = "☆";
          if (state.viewMode === "saved") {
            renderSavedCardsView();
          }
        } else {
          state.savedCards[key] = {
            topicId: parseInt(saveBtn.dataset.topicId, 10),
            topicTitle: saveBtn.dataset.topicTitle,
            sec: saveBtn.dataset.sec,
            idx: parseInt(saveBtn.dataset.idx, 10),
            q: qText,
            a: aText,
            p: saveBtn.dataset.p,
          };
          saveBtn.classList.add("saved");
          saveBtn.textContent = "★";
        }
        saveObject(STORAGE_KEYS.SAVED_CARDS, state.savedCards);
        updateSavedCount();
      });
    }

    card.querySelectorAll("[data-speak-phrase]").forEach((chip) => {
      chip.addEventListener("click", () => {
        const phrase = chip.dataset.speakPhrase;
        speakSingle(key, "p", phrase, `Phrase: ${phrase}`);
      });
    });

    const jumpLink = card.querySelector("[data-jump-topic]");
    if (jumpLink) {
      jumpLink.addEventListener("click", () => openTopic(parseInt(jumpLink.dataset.jumpTopic, 10)));
    }
  });
}

function renderSavedCardsView() {
  const items = Object.values(state.savedCards);
  let html = `<div class="content-inner">`;
  html += `
    <section class="topic-hero">
      <div class="topic-hero-top">
        <div>
          <div class="topic-meta"><span class="cat-tag">Collection</span></div>
          <h2 class="topic-heading">⭐ 我的收藏夹 (${items.length})</h2>
        </div>
        <div class="topic-actions">
          <button id="backToTopicBtn" class="btn btn-sm btn-outline">← 返回当前话题</button>
        </div>
      </div>
    </section>
  `;

  if (!items.length) {
    html += `
      <div class="empty-state">
        <h3>收藏夹还是空的</h3>
        <p>在任意问答卡片右上角点击 <strong>☆</strong>，即可把喜欢的高分口语回答和地道短语存到这里反复复习与连播。</p>
      </div>`;
  } else {
    items.forEach((item) => {
      html += buildQACardHtml(item.topicId, item.topicTitle, item.sec, item.idx, {
        q: item.q,
        a: item.a,
        p: item.p,
      }, true);
    });
  }
  html += `</div>`;
  els.contentMain.innerHTML = html;

  document.getElementById("backToTopicBtn").addEventListener("click", () => {
    openTopic(state.currentTopicId);
  });
  bindQACardEvents(els.contentMain);
}

function togglePracticed(topicId) {
  if (state.practiced.has(topicId)) {
    state.practiced.delete(topicId);
  } else {
    state.practiced.add(topicId);
  }
  saveSet(STORAGE_KEYS.PRACTICED, state.practiced);
  updateProgressUI();
  renderTopicList();
  renderCurrentTopic();
}

function toggleStarTopic(topicId) {
  if (state.starredTopics.has(topicId)) {
    state.starredTopics.delete(topicId);
  } else {
    state.starredTopics.add(topicId);
  }
  saveSet(STORAGE_KEYS.STARRED_TOPICS, state.starredTopics);
  renderTopicList();
  renderCurrentTopic();
}

// ---------------- Phrase Parser ----------------
function parsePhrases(raw) {
  if (!raw || !raw.trim()) return [];
  return raw.split(/[；;]/).map((part) => part.trim()).filter(Boolean).map((part) => {
    const m = part.match(/^(.+?)\s*[（(]([^）)]+)[）)]\s*$/);
    if (m) {
      return { en: m[1].trim(), zh: m[2].trim() };
    }
    return { en: part, zh: "" };
  });
}

// ---------------- Web Speech API Engine ----------------
function initSpeechSynthesis() {
  if (!("speechSynthesis" in window)) {
    els.voiceSelect.innerHTML = `<option value="">当前浏览器不支持朗读</option>`;
    els.playAllBtn.disabled = true;
    return;
  }

  const populate = () => {
    const all = window.speechSynthesis.getVoices() || [];
    const enVoices = all.filter((v) => /^en([-_]|$)/i.test(v.lang));
    if (!enVoices.length && !all.length) return;

    const pool = enVoices.length ? enVoices : all;
    pool.sort((a, b) => scoreVoice(b) - scoreVoice(a) || a.name.localeCompare(b.name));
    state.voices = pool;

    const hasNatural = pool.some((v) => scoreVoice(v) >= 70);
    if (!hasNatural && !localStorage.getItem(STORAGE_KEYS.TIP_DISMISSED)) {
      els.voiceTipBanner.classList.remove("hidden");
    } else {
      els.voiceTipBanner.classList.add("hidden");
    }

    els.voiceSelect.innerHTML = "";
    pool.forEach((v) => {
      const opt = document.createElement("option");
      opt.value = v.voiceURI;
      const star = scoreVoice(v) >= 85 ? "★ " : "";
      const region = formatLang(v.lang);
      const cleanName = v.name.replace(/Microsoft\s+/i, "").replace(/\s*-\s*English.*$/i, "");
      opt.textContent = `${star}${cleanName} (${region})`;
      els.voiceSelect.appendChild(opt);
    });

    if (state.selectedVoiceURI && pool.some((v) => v.voiceURI === state.selectedVoiceURI)) {
      els.voiceSelect.value = state.selectedVoiceURI;
    } else if (pool.length) {
      state.selectedVoiceURI = pool[0].voiceURI;
      els.voiceSelect.value = state.selectedVoiceURI;
    }
  };

  populate();
  window.speechSynthesis.onvoiceschanged = populate;
  // Retry briefly for browsers that load voices lazily
  setTimeout(populate, 400);
  setTimeout(populate, 1200);
}

function scoreVoice(v) {
  const n = v.name.toLowerCase();
  const l = v.lang.toLowerCase();
  let score = 0;

  // Prefer US / GB English
  if (l === "en-us" || l === "en_us") score += 20;
  else if (l === "en-gb" || l === "en_gb") score += 18;
  else if (l.startsWith("en")) score += 10;

  // Tier 1: Microsoft Edge Natural Online neural voices
  if (n.includes("natural") && n.includes("online")) score += 90;
  else if (n.includes("natural") || n.includes("neural")) score += 75;

  // Preferred specific Microsoft Natural voices
  if (/\b(aria|jenny|guy|sonia|ryan|ava|andrew|emma)\b/.test(n)) score += 15;

  // Tier 2: Apple Enhanced / Premium / Siri / Google voices
  if (n.includes("premium") || n.includes("enhanced") || n.includes("siri")) score += 75;
  if (n.includes("google us english") || n.includes("google uk english")) score += 65;
  if (/\b(samantha|daniel|karen|serena|moira|zoe)\b/.test(n)) score += 45;

  // Slight penalty for legacy robotic Windows voices
  if (/\b(david|zira|mark)\b/.test(n) && !n.includes("natural")) score -= 5;

  return score;
}

function formatLang(lang) {
  const l = lang.replace("_", "-").toUpperCase();
  if (l.startsWith("EN-US")) return "US";
  if (l.startsWith("EN-GB")) return "UK";
  if (l.startsWith("EN-AU")) return "AU";
  if (l.startsWith("EN-CA")) return "CA";
  return l;
}

function getSelectedVoice() {
  return state.voices.find((v) => v.voiceURI === state.selectedVoiceURI) || state.voices[0] || null;
}

function splitSentences(text) {
  // Split into natural sentences to avoid Chrome's ~15s Web Speech cutoff bug
  const parts = text.match(/[^.!?]+[.!?]+["'”’)]*|[^.!?]+$/g);
  return (parts || [text]).map((s) => s.trim()).filter(Boolean);
}

function speakTextPromise(text, token) {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window) || token !== state.playToken) {
      resolve(false);
      return;
    }

    const sentences = splitSentences(text);
    const voice = getSelectedVoice();
    let idx = 0;

    const speakNext = () => {
      if (token !== state.playToken || idx >= sentences.length) {
        resolve(token === state.playToken);
        return;
      }

      const utter = new SpeechSynthesisUtterance(sentences[idx]);
      if (voice) {
        utter.voice = voice;
        utter.lang = voice.lang;
      } else {
        utter.lang = "en-US";
      }
      utter.rate = state.rate;

      utter.onend = () => {
        idx += 1;
        speakNext();
      };
      utter.onerror = () => {
        resolve(false);
      };

      window.speechSynthesis.speak(utter);
    };

    speakNext();
  });
}

function delay(ms, token) {
  return new Promise((resolve) => {
    setTimeout(() => resolve(token === state.playToken), ms);
  });
}

function stopSpeech() {
  state.playToken += 1;
  state.isPlaying = false;
  state.isAutoPlaying = false;
  state.activeCardKey = null;
  state.activePart = null;
  state.loopCardKey = null;

  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }
  syncPlaybackUI();
}

async function speakSingle(cardKey, part, text, label) {
  stopSpeech();
  const token = state.playToken;
  state.isPlaying = true;
  state.activeCardKey = cardKey;
  state.activePart = part;
  syncPlaybackUI(label);

  await speakTextPromise(text, token);
  if (token === state.playToken) {
    stopSpeech();
  }
}

async function speakPair(cardKey, qText, aText) {
  stopSpeech();
  const token = state.playToken;
  state.isPlaying = true;
  state.activeCardKey = cardKey;

  state.activePart = "q";
  syncPlaybackUI(`Q: ${qText}`);
  const ok1 = await speakTextPromise(qText, token);
  if (!ok1 || token !== state.playToken) return;

  await delay(550, token);
  if (token !== state.playToken) return;

  state.activePart = "a";
  syncPlaybackUI(`A: ${aText}`);
  await speakTextPromise(aText, token);

  if (token === state.playToken) {
    stopSpeech();
  }
}

async function startLoopAnswer(cardKey, aText) {
  stopSpeech();
  const token = state.playToken;
  state.isPlaying = true;
  state.loopCardKey = cardKey;
  state.activeCardKey = cardKey;
  state.activePart = "a";

  let count = 1;
  while (token === state.playToken) {
    syncPlaybackUI(`🔁 复读第 ${count} 遍：${aText}`);
    const ok = await speakTextPromise(aText, token);
    if (!ok || token !== state.playToken) break;
    count += 1;
    await delay(1100, token);
  }
}

async function startAutoPlay() {
  const cards = [...els.contentMain.querySelectorAll(".qa-card")];
  if (!cards.length) return;

  stopSpeech();
  const token = state.playToken;
  state.isPlaying = true;
  state.isAutoPlaying = true;
  const mode = els.playModeSelect.value; // "qa" | "a"

  for (let i = 0; i < cards.length; i++) {
    if (token !== state.playToken) break;
    const card = cards[i];
    const key = card.dataset.cardKey;
    const qText = card.dataset.q;
    const aText = card.dataset.a;

    card.scrollIntoView({ behavior: "smooth", block: "center" });

    if (mode === "qa") {
      state.activeCardKey = key;
      state.activePart = "q";
      syncPlaybackUI(`[${i + 1}/${cards.length}] Q: ${qText}`);
      const okQ = await speakTextPromise(qText, token);
      if (!okQ || token !== state.playToken) break;
      await delay(550, token);
      if (token !== state.playToken) break;
    }

    state.activeCardKey = key;
    state.activePart = "a";
    syncPlaybackUI(`[${i + 1}/${cards.length}] A: ${aText}`);
    const okA = await speakTextPromise(aText, token);
    if (!okA || token !== state.playToken) break;

    await delay(850, token);
  }

  if (token === state.playToken) {
    stopSpeech();
  }
}

function syncPlaybackUI(label = "") {
  // Topbar play all state
  els.playAllBtn.classList.toggle("playing", state.isAutoPlaying);
  els.playAllIcon.textContent = state.isAutoPlaying ? "⏹" : "▶";
  els.playAllText.textContent = state.isAutoPlaying ? "停止连播" : "整篇连播";
  els.stopAudioBtn.classList.toggle("hidden", !state.isPlaying || state.isAutoPlaying);

  // Floating bar
  if (state.isPlaying && label) {
    els.nowPlayingText.textContent = label;
    els.nowPlayingBar.classList.remove("hidden");
  } else {
    els.nowPlayingBar.classList.add("hidden");
  }

  // Card highlights
  document.querySelectorAll(".qa-card").forEach((card) => {
    const isThis = card.dataset.cardKey === state.activeCardKey;
    card.classList.toggle("is-playing", isThis);
    const ansWrap = card.querySelector(".qa-answer-wrap");
    if (ansWrap) {
      ansWrap.classList.toggle("speaking-part", isThis && state.activePart === "a");
    }
    const loopBtn = card.querySelector('[data-action="loop-a"]');
    if (loopBtn) {
      const looping = state.loopCardKey === card.dataset.cardKey && state.isPlaying;
      loopBtn.classList.toggle("speaking", looping);
      loopBtn.textContent = looping ? "⏹ 停止复读" : "🔁 单句复读";
    }
  });
}

// ---------------- Helpers ----------------
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/'/g, "&#39;");
}
