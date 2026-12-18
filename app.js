/**
 * ============================================================================
 * RADICAL BINGO — GitHub Pages Client (Zero-Cookie Fetch API + Controllers)
 * ============================================================================
 * Talks to Google Apps Script using fetch(..., { credentials: 'omit' }),
 * eliminating the Google multi-account (/u/0/ vs /u/1/) and iframe cookie bugs!
 * ============================================================================
 */

const RB = {
  getApiUrl: function() {
    const cfg = window.RADICAL_BINGO_CONFIG || {};
    const url = String(cfg.API_URL || '').trim();
    if (!url || url.indexOf('PASTE_YOUR_APPS_SCRIPT') !== -1 || url.indexOf('https://script.google.com/') !== 0) {
      return '';
    }
    return url;
  },

  checkConfigBanner: function() {
    const banner = document.getElementById('configWarningBanner');
    if (!banner) return;
    banner.classList.toggle('hidden', Boolean(RB.getApiUrl()));
  },

  /**
   * Sends a POST JSON request to Apps Script as text/plain (avoids CORS preflight)
   * with credentials: 'omit' (sends ZERO Google cookies -> immune to multi-account errors!).
   */
  apiPost: async function(action, payload) {
    const apiUrl = RB.getApiUrl();
    if (!apiUrl) {
      throw new Error('API_URL is not configured yet. Paste your Apps Script /exec URL into config.js.');
    }

    const body = Object.assign({ action: action }, payload || {});
    const res = await fetch(apiUrl, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body)
    });

    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error('Unexpected response from Google Apps Script. Make sure Web App access is set to "Anyone".');
    }
  },

  /**
   * Lightweight GET request for fast student polling (CacheService-backed).
   */
  apiGet: async function(params) {
    const apiUrl = RB.getApiUrl();
    if (!apiUrl) {
      throw new Error('API_URL is not configured in config.js.');
    }
    const qs = new URLSearchParams(params || {}).toString();
    const sep = apiUrl.indexOf('?') === -1 ? '?' : '&';
    const res = await fetch(apiUrl + sep + qs, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow'
    });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch (e) {
      throw new Error('Unexpected response from server.');
    }
  },

  renderMath: function(el, latex, displayMode) {
    if (!el) return;
    const str = String(latex || '').trim();
    if (!str) {
      el.textContent = '';
      return;
    }
    if (window.katex && typeof window.katex.render === 'function') {
      try {
        window.katex.render(str, el, {
          displayMode: Boolean(displayMode),
          throwOnError: false,
          strict: false
        });
        return;
      } catch (err) {}
    }
    el.textContent = str;
  },

  toastTimer: null,
  showToast: function(message, durationMs) {
    const el = document.getElementById('rbToast');
    if (!el) return;
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(RB.toastTimer);
    RB.toastTimer = setTimeout(function() {
      el.classList.remove('show');
    }, durationMs || 2800);
  },

  fireSquareConfetti: function() {
    if (typeof window.confetti !== 'function') return;
    window.confetti({
      particleCount: 75,
      spread: 68,
      origin: { y: 0.62 },
      colors: ['#2563eb', '#7c3aed', '#16a34a', '#f59e0b', '#ec4899']
    });
  },

  fireBingoConfetti: function() {
    if (typeof window.confetti !== 'function') return;
    const end = Date.now() + 2400;
    (function frame() {
      window.confetti({ particleCount: 6, angle: 60, spread: 55, origin: { x: 0, y: 0.65 } });
      window.confetti({ particleCount: 6, angle: 120, spread: 55, origin: { x: 1, y: 0.65 } });
      if (Date.now() < end) requestAnimationFrame(frame);
    })();
  },

  playWinChime: function() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [523.25, 659.25, 783.99, 1046.5].forEach(function(freq, idx) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.08, ctx.currentTime + idx * 0.1);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.1 + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + idx * 0.1);
        osc.stop(ctx.currentTime + idx * 0.1 + 0.32);
      });
    } catch (e) {}
  },

  escapeHtml: function(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  },

  copyText: function(text, successMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function() {
        RB.showToast(successMsg || 'Copied!');
      }).catch(function() {
        RB.fallbackCopy(text, successMsg);
      });
    } else {
      RB.fallbackCopy(text, successMsg);
    }
  },

  fallbackCopy: function(text, successMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try {
      document.execCommand('copy');
      RB.showToast(successMsg || 'Copied!');
    } catch (e) {
      RB.showToast('Copy manually: ' + text, 4000);
    }
    document.body.removeChild(ta);
  }
};

// ============================================================================
// VISUAL MATH INPUT CONTROLLER (MathLive Primary + Automatic Fallback)
// ============================================================================
const MathInputController = {
  useMathLive: false,
  mf: null,
  fallbackInput: null,
  fallbackPreview: null,
  onSubmitCallback: null,

  init: function(onSubmitCallback) {
    this.onSubmitCallback = onSubmitCallback;
    this.mf = document.getElementById('mathField');
    this.fallbackInput = document.getElementById('fallbackMathInput');
    this.fallbackPreview = document.getElementById('fallbackMathPreview');
    const self = this;

    const tryBindMathLive = function() {
      if (self.mf && window.customElements && window.customElements.get('math-field')) {
        self.useMathLive = true;
        document.getElementById('mathLiveContainer').classList.remove('hidden');
        document.getElementById('fallbackContainer').classList.add('hidden');
        try {
          self.mf.smartFence = true;
          self.mf.mathVirtualKeyboardPolicy = 'manual';
        } catch (e) {}

        self.mf.addEventListener('keydown', function(ev) {
          if (ev.key === 'Enter') {
            ev.preventDefault();
            if (self.onSubmitCallback) self.onSubmitCallback();
          }
        });
        return true;
      }
      return false;
    };

    if (!tryBindMathLive()) {
      setTimeout(function() {
        if (!tryBindMathLive()) self.activateFallback();
      }, 1200);
    }

    if (this.fallbackInput) {
      this.fallbackInput.addEventListener('input', function() { self.updateFallbackPreview(); });
      this.fallbackInput.addEventListener('keydown', function(ev) {
        if (ev.key === 'Enter') {
          ev.preventDefault();
          if (self.onSubmitCallback) self.onSubmitCallback();
        }
      });
    }
  },

  activateFallback: function() {
    this.useMathLive = false;
    document.getElementById('mathLiveContainer').classList.add('hidden');
    document.getElementById('fallbackContainer').classList.remove('hidden');
    this.updateFallbackPreview();
  },

  focus: function() {
    if (this.useMathLive && this.mf) this.mf.focus();
    else if (this.fallbackInput) this.fallbackInput.focus();
  },

  getValue: function() {
    if (this.useMathLive && this.mf) return String(this.mf.value || '').trim();
    return this.fallbackInput ? String(this.fallbackInput.value || '').trim() : '';
  },

  clear: function() {
    if (this.useMathLive && this.mf) {
      this.mf.value = '';
      this.mf.focus();
    } else if (this.fallbackInput) {
      this.fallbackInput.value = '';
      this.updateFallbackPreview();
      this.fallbackInput.focus();
    }
  },

  setDisabled: function(disabled) {
    if (this.mf) {
      this.mf.readOnly = Boolean(disabled);
      this.mf.style.opacity = disabled ? '0.55' : '1';
    }
    if (this.fallbackInput) this.fallbackInput.disabled = Boolean(disabled);
    document.querySelectorAll('.math-control-btn').forEach(function(b) {
      b.disabled = Boolean(disabled);
    });
  },

  insertRadical: function() {
    if (this.useMathLive && this.mf) {
      this.mf.focus();
      this.mf.executeCommand(['insert', '\\sqrt{#0}']);
    } else if (this.fallbackInput) {
      this.insertIntoFallback('\\sqrt{', '}');
    }
  },

  insertFraction: function() {
    if (this.useMathLive && this.mf) {
      this.mf.focus();
      const current = String(this.mf.value || '').trim();
      if (!current) {
        this.mf.executeCommand(['insert', '\\frac{#0}{#?}']);
      } else if (current.indexOf('\\frac') === -1) {
        this.mf.value = '';
        this.mf.executeCommand(['insert', '\\frac{' + current + '}{#0}']);
      } else {
        this.mf.executeCommand(['insert', '\\frac{#@}{#?}']);
      }
    } else if (this.fallbackInput) {
      const current = this.fallbackInput.value.trim();
      if (current && current.indexOf('\\frac') === -1 && current.indexOf('/') === -1) {
        this.fallbackInput.value = '\\frac{' + current + '}{}';
        const pos = this.fallbackInput.value.length - 1;
        this.fallbackInput.setSelectionRange(pos, pos);
        this.fallbackInput.focus();
        this.updateFallbackPreview();
      } else {
        this.insertIntoFallback('\\frac{', '}{}');
      }
    }
  },

  moveNext: function() {
    if (this.useMathLive && this.mf) {
      this.mf.focus();
      try { this.mf.executeCommand('moveToNextChar'); } catch (e) {}
    } else if (this.fallbackInput) {
      const inp = this.fallbackInput;
      const pos = inp.selectionEnd || 0;
      const nextBrace = inp.value.indexOf('}', pos);
      const target = nextBrace !== -1 ? nextBrace + 1 : inp.value.length;
      inp.setSelectionRange(target, target);
      inp.focus();
    }
  },

  backspace: function() {
    if (this.useMathLive && this.mf) {
      this.mf.focus();
      this.mf.executeCommand('deleteBackward');
    } else if (this.fallbackInput) {
      const inp = this.fallbackInput;
      const start = inp.selectionStart || 0;
      const end = inp.selectionEnd || 0;
      if (start !== end) {
        inp.value = inp.value.slice(0, start) + inp.value.slice(end);
        inp.setSelectionRange(start, start);
      } else if (start > 0) {
        inp.value = inp.value.slice(0, start - 1) + inp.value.slice(start);
        inp.setSelectionRange(start - 1, start - 1);
      }
      inp.focus();
      this.updateFallbackPreview();
    }
  },

  insertIntoFallback: function(before, after) {
    const inp = this.fallbackInput;
    const start = inp.selectionStart || inp.value.length;
    const end = inp.selectionEnd || inp.value.length;
    const selected = inp.value.slice(start, end);
    inp.value = inp.value.slice(0, start) + before + selected + after + inp.value.slice(end);
    const cursor = start + before.length + selected.length;
    inp.setSelectionRange(cursor, cursor);
    inp.focus();
    this.updateFallbackPreview();
  },

  updateFallbackPreview: function() {
    if (!this.fallbackPreview || !this.fallbackInput) return;
    let raw = this.fallbackInput.value.trim();
    if (!raw) {
      this.fallbackPreview.innerHTML = '<span style="color:#94a3b8;font-size:0.95rem;">Math preview appears here...</span>';
      return;
    }
    let previewLatex = raw.replace(/sqrt\(([^)]+)\)/gi, '\\sqrt{$1}');
    if (previewLatex.indexOf('/') !== -1 && previewLatex.indexOf('\\frac') === -1) {
      const parts = previewLatex.split('/');
      if (parts.length === 2) {
        previewLatex = '\\frac{' + parts[0] + '}{' + parts[1] + '}';
      }
    }
    RB.renderMath(this.fallbackPreview, previewLatex, false);
  }
};

// ============================================================================
// STUDENT APPLICATION CONTROLLER
// ============================================================================
const StudentApp = {
  POLL_INTERVAL_MS: 3500,
  state: {
    sessionId: '',
    studentName: '',
    status: 'JOIN',
    currentQuestionIndex: 0,
    totalQuestions: 24,
    currentQuestion: null,
    version: '',
    card: null,
    marked: null,
    hasBingo: false,
    winningLine: null,
    attemptsUsed: 0,
    solved: false,
    lockedOut: false,
    cardUnlocked: false,
    alreadyMarkedThisQuestion: false,
    unlockedCanonical: null,
    unlockedAnswerLaTeX: null,
    wrongClickedMap: {},
    totalCorrect: 0,
    scorePercent: 0,
    submitting: false,
    marking: false,
    pollInFlight: false,
    pollTimer: null,
    mobileTab: 'question',
    desktopFocus: 'split'
  },

  init: function() {
    RB.checkConfigBanner();
    const self = this;
    MathInputController.init(function() { self.submitAnswer(); });

    RB.renderMath(document.getElementById('btnRadicalIcon'), '\\sqrt{\\square}', false);
    RB.renderMath(document.getElementById('btnFractionIcon'), '\\frac{a}{b}', false);

    const joinForm = document.getElementById('joinForm');
    if (joinForm) {
      joinForm.addEventListener('submit', function(ev) {
        ev.preventDefault();
        self.join(false);
      });
    }

    const params = new URLSearchParams(window.location.search);
    const urlSession = params.get('session');
    const savedSession = sessionStorage.getItem('rb_student_session');
    const savedName = sessionStorage.getItem('rb_student_name');

    if (urlSession) document.getElementById('joinSessionId').value = urlSession.toUpperCase();
    else if (savedSession) document.getElementById('joinSessionId').value = savedSession;

    if (savedName) document.getElementById('joinStudentName').value = savedName;

    if (savedSession && savedName && !urlSession && RB.getApiUrl()) {
      self.join(true);
    }
  },

  join: async function(isAutoReconnect) {
    const sessionId = document.getElementById('joinSessionId').value.trim().toUpperCase();
    const studentName = document.getElementById('joinStudentName').value.trim();
    const errBox = document.getElementById('joinError');
    const joinBtn = document.getElementById('joinSubmitBtn');

    errBox.classList.add('hidden');
    if (!sessionId || !studentName) {
      if (!isAutoReconnect) {
        errBox.textContent = 'Please enter both the Session ID and your Name.';
        errBox.classList.remove('hidden');
      }
      return;
    }

    joinBtn.disabled = true;
    joinBtn.textContent = isAutoReconnect ? 'Reconnecting...' : 'Joining...';

    try {
      const res = await RB.apiPost('joinSession', { sessionId: sessionId, studentName: studentName });
      joinBtn.disabled = false;
      joinBtn.textContent = 'Join Game';

      if (!res || !res.ok) {
        if (!isAutoReconnect) {
          errBox.textContent = (res && res.error) ? res.error : 'Could not join session.';
          errBox.classList.remove('hidden');
        } else {
          sessionStorage.removeItem('rb_student_session');
        }
        return;
      }

      sessionStorage.setItem('rb_student_session', res.sessionId);
      sessionStorage.setItem('rb_student_name', res.studentName);

      const st = this.state;
      st.sessionId = res.sessionId;
      st.studentName = res.studentName;
      st.status = res.status;
      st.currentQuestionIndex = res.currentQuestionIndex;
      st.totalQuestions = res.totalQuestions || 24;
      st.currentQuestion = res.currentQuestion;
      st.version = res.version;
      st.card = res.card;
      st.marked = res.marked;
      st.hasBingo = Boolean(res.hasBingo);
      st.winningLine = res.winningLine || null;
      st.wrongClickedMap = {};

      const rs = res.roundState || {};
      st.attemptsUsed = rs.attemptsUsed || 0;
      st.solved = Boolean(rs.solved);
      st.lockedOut = Boolean(rs.lockedOut);
      st.cardUnlocked = Boolean(rs.cardUnlocked);
      st.alreadyMarkedThisQuestion = Boolean(rs.alreadyMarkedThisQuestion);
      st.unlockedCanonical = rs.unlockedCanonical || null;
      st.unlockedAnswerLaTeX = rs.unlockedAnswerLaTeX || null;
      st.totalCorrect = rs.totalCorrect || 0;
      st.scorePercent = rs.scorePercent || 0;

      document.getElementById('joinScreen').classList.add('hidden');
      document.getElementById('gameScreen').classList.remove('hidden');
      document.getElementById('topbarStudentMeta').classList.remove('hidden');
      document.getElementById('topSessionCode').textContent = st.sessionId;
      document.getElementById('topStudentName').textContent = st.studentName;

      this.renderCard();
      this.renderGameState();
      this.startPolling();
    } catch (err) {
      joinBtn.disabled = false;
      joinBtn.textContent = 'Join Game';
      if (!isAutoReconnect) {
        errBox.textContent = err.message || 'Connection error. Please try again.';
        errBox.classList.remove('hidden');
      }
    }
  },

  leaveSession: function() {
    this.stopPolling();
    sessionStorage.removeItem('rb_student_session');
    sessionStorage.removeItem('rb_student_name');
    document.getElementById('gameScreen').classList.add('hidden');
    document.getElementById('topbarStudentMeta').classList.add('hidden');
    document.getElementById('joinScreen').classList.remove('hidden');
    document.getElementById('bingoModal').classList.add('hidden');
  },

  startPolling: function() {
    this.stopPolling();
    const self = this;
    this.state.pollTimer = setInterval(function() { self.pollOnce(); }, this.POLL_INTERVAL_MS);
  },

  stopPolling: function() {
    if (this.state.pollTimer) {
      clearInterval(this.state.pollTimer);
      this.state.pollTimer = null;
    }
  },

  pollOnce: async function() {
    const st = this.state;
    if (st.pollInFlight || !st.sessionId || st.status === 'ENDED') return;
    st.pollInFlight = true;

    try {
      const res = await RB.apiGet({ action: 'poll', sessionId: st.sessionId });
      st.pollInFlight = false;
      if (!res || !res.ok) return;

      if (res.version !== st.version) {
        const questionChanged = (res.currentQuestionIndex !== st.currentQuestionIndex);
        st.status = res.status;
        st.currentQuestionIndex = res.currentQuestionIndex;
        st.totalQuestions = res.totalQuestions || 24;
        st.currentQuestion = res.currentQuestion;
        st.version = res.version;

        if (questionChanged) {
          st.attemptsUsed = 0;
          st.solved = false;
          st.lockedOut = false;
          st.cardUnlocked = false;
          st.alreadyMarkedThisQuestion = false;
          st.unlockedCanonical = null;
          st.unlockedAnswerLaTeX = null;
          st.wrongClickedMap = {};
          MathInputController.clear();
          this.setMobileTab('question');
          if (st.status === 'ACTIVE' && st.currentQuestion) {
            RB.showToast('Question ' + st.currentQuestion.number + ' is live!', 2200);
          }
        }

        if (st.status === 'ENDED') {
          this.stopPolling();
          this.fetchFinalSummary();
        }

        this.renderCard();
        this.renderGameState();
      }
    } catch (e) {
      st.pollInFlight = false;
    }
  },

  fetchFinalSummary: async function() {
    const st = this.state;
    try {
      const res = await RB.apiPost('getStudentSummary', {
        sessionId: st.sessionId,
        studentName: st.studentName
      });
      if (res && res.ok) {
        st.totalCorrect = res.totalCorrect;
        st.scorePercent = res.scorePercent;
        st.hasBingo = res.hasBingo || st.hasBingo;
        this.renderGameState();
      }
    } catch (e) {}
  },

  submitAnswer: async function() {
    const st = this.state;
    if (st.submitting || st.status !== 'ACTIVE' || st.solved || st.lockedOut) return;

    const rawValue = MathInputController.getValue();
    if (!rawValue) {
      RB.showToast('Enter your simplified radical answer first!');
      MathInputController.focus();
      return;
    }

    st.submitting = true;
    const submitBtn = document.getElementById('submitAnswerBtn');
    submitBtn.disabled = true;
    submitBtn.textContent = 'Checking...';
    MathInputController.setDisabled(true);

    try {
      const res = await RB.apiPost('submitAnswer', {
        sessionId: st.sessionId,
        studentName: st.studentName,
        questionIndex: st.currentQuestionIndex,
        submittedRaw: rawValue
      });

      st.submitting = false;
      submitBtn.textContent = 'Submit Answer';

      if (!res || !res.ok) {
        MathInputController.setDisabled(false);
        submitBtn.disabled = false;
        this.showFeedback('danger', (res && res.error) ? res.error : 'Could not check answer. Try again.');
        return;
      }

      st.attemptsUsed = res.attemptsUsed || st.attemptsUsed;
      if (typeof res.totalCorrect === 'number') st.totalCorrect = res.totalCorrect;
      if (typeof res.scorePercent === 'number') st.scorePercent = res.scorePercent;

      if (res.correct) {
        st.solved = true;
        st.lockedOut = false;
        st.unlockedCanonical = res.unlockedCanonical;
        st.unlockedAnswerLaTeX = res.unlockedAnswerLaTeX;
        st.cardUnlocked = !st.alreadyMarkedThisQuestion;
        this.showFeedback('success', res.message || 'Correct! Find and click your answer on your Bingo card!');
        RB.showToast('Card unlocked! Find and click your answer!', 3000);
      } else if (res.attemptsRemaining > 0) {
        this.showFeedback('warning', res.message || 'Not quite — you have 1 more try!');
        MathInputController.setDisabled(false);
        submitBtn.disabled = false;
        MathInputController.focus();
      } else {
        st.lockedOut = true;
        st.cardUnlocked = false;
        this.showFeedback('danger', res.message || 'Out of tries for this question. Wait for the next question.');
      }

      this.renderGameState();
      this.updateCardClasses();
    } catch (err) {
      st.submitting = false;
      submitBtn.textContent = 'Submit Answer';
      submitBtn.disabled = false;
      MathInputController.setDisabled(false);
      this.showFeedback('danger', 'Network error — please click Submit again.');
    }
  },

  handleSquareClick: async function(r, c) {
    const st = this.state;
    if (r === 2 && c === 2) return;
    if (st.marked && st.marked[r][c]) return;

    if (!st.cardUnlocked) {
      if (st.alreadyMarkedThisQuestion) {
        RB.showToast('You already marked your square for this question — wait for the next one!');
      } else if (st.lockedOut) {
        RB.showToast('Your card is locked for this question. Wait for your teacher to push the next one.');
      } else {
        RB.showToast('Answer the current question correctly to mark your card.');
      }
      return;
    }

    if (st.marking) return;

    const cell = st.card[r][c];
    const key = r + ',' + c;

    if (cell.answerCanonical !== st.unlockedCanonical) {
      if (st.wrongClickedMap[key]) delete st.wrongClickedMap[key];
      else st.wrongClickedMap[key] = true;
      this.updateCardClasses();
      return;
    }

    st.marking = true;
    st.wrongClickedMap = {};
    st.marked[r][c] = true;
    st.cardUnlocked = false;
    st.alreadyMarkedThisQuestion = true;

    this.updateCardClasses();
    this.renderGameState();
    RB.fireSquareConfetti();

    try {
      const res = await RB.apiPost('markCardSquare', {
        sessionId: st.sessionId,
        studentName: st.studentName,
        questionIndex: st.currentQuestionIndex,
        row: r,
        col: c
      });

      st.marking = false;
      if (!res || !res.ok) {
        st.marked[r][c] = false;
        st.cardUnlocked = true;
        st.alreadyMarkedThisQuestion = false;
        this.updateCardClasses();
        this.renderGameState();
        RB.showToast((res && res.error) ? res.error : 'Could not save mark. Please click again.');
        return;
      }

      st.marked = res.marked;
      st.hasBingo = Boolean(res.hasBingo);
      st.winningLine = res.winningLine || st.winningLine;
      this.updateCardClasses();
      this.renderGameState();

      if (res.gotBingoNow) {
        RB.fireBingoConfetti();
        RB.playWinChime();
        document.getElementById('bingoModal').classList.remove('hidden');
      } else {
        RB.showToast('Stamped! Wait for your teacher to push the next question.', 2600);
      }
    } catch (err) {
      st.marking = false;
      st.marked[r][c] = false;
      st.cardUnlocked = true;
      st.alreadyMarkedThisQuestion = false;
      this.updateCardClasses();
      this.renderGameState();
      RB.showToast('Connection hiccup — please tap that square again to save.');
    }
  },

  renderCard: function() {
    const st = this.state;
    const gridEl = document.getElementById('bingoGrid');
    if (!gridEl || !st.card) return;

    gridEl.innerHTML = '';
    const self = this;

    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const cellData = st.card[r][c];
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'bingo-cell';
        btn.id = 'cell_' + r + '_' + c;

        const inner = document.createElement('div');
        inner.className = 'bingo-cell-content';

        if (cellData.isFree) {
          btn.classList.add('is-free');
          inner.innerHTML = 'FREE<br>SPACE';
        } else {
          RB.renderMath(inner, cellData.answerLaTeX, false);
        }

        btn.appendChild(inner);
        (function(rowIdx, colIdx) {
          btn.addEventListener('click', function() { self.handleSquareClick(rowIdx, colIdx); });
        })(r, c);

        gridEl.appendChild(btn);
      }
    }
    this.updateCardClasses();
  },

  updateCardClasses: function() {
    const st = this.state;
    const gridEl = document.getElementById('bingoGrid');
    const panelCard = document.getElementById('bingoPanelCard');
    const statusBar = document.getElementById('bingoStatusBar');
    const mobileBadge = document.getElementById('mobileUnlockBadge');
    const desktopBadge = document.getElementById('desktopUnlockBadge');

    if (!gridEl || !st.marked) return;

    gridEl.classList.toggle('is-unlocked', Boolean(st.cardUnlocked));
    gridEl.classList.toggle('is-locked', !st.cardUnlocked);
    panelCard.classList.toggle('card-unlocked', Boolean(st.cardUnlocked));

    if (mobileBadge) mobileBadge.classList.toggle('hidden', !st.cardUnlocked);
    if (desktopBadge) desktopBadge.classList.toggle('hidden', !st.cardUnlocked);

    if (st.cardUnlocked) {
      statusBar.className = 'bingo-status-bar bingo-status-unlocked';
      statusBar.innerHTML = '<span>🔓 Card Unlocked! Click your matching answer below.</span>';
    } else if (st.alreadyMarkedThisQuestion && st.status === 'ACTIVE') {
      statusBar.className = 'bingo-status-bar bingo-status-locked';
      statusBar.innerHTML = '<span>✅ Square marked! Locked until the next question.</span>';
    } else if (st.status === 'LOBBY') {
      statusBar.className = 'bingo-status-bar bingo-status-locked';
      statusBar.innerHTML = '<span>🔒 Card preview — waiting for Question 1.</span>';
    } else if (st.status === 'ENDED') {
      statusBar.className = 'bingo-status-bar bingo-status-locked';
      statusBar.innerHTML = st.hasBingo
        ? '<span>🏆 Final Card — BINGO Winner!</span>'
        : '<span>🏁 Session Ended — Final Card</span>';
    } else {
      statusBar.className = 'bingo-status-bar bingo-status-locked';
      statusBar.innerHTML = '<span>🔒 Answer the current question correctly to mark your card.</span>';
    }

    const winSet = {};
    if (st.winningLine) {
      st.winningLine.forEach(function(pair) { winSet[pair[0] + ',' + pair[1]] = true; });
    }

    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 5; c++) {
        const el = document.getElementById('cell_' + r + '_' + c);
        if (!el) continue;
        const key = r + ',' + c;
        const isMarked = Boolean(st.marked[r][c]);
        const isWrong = Boolean(st.wrongClickedMap[key]) && !isMarked;
        el.classList.toggle('is-marked', isMarked);
        el.classList.toggle('is-wrong', isWrong);
        el.classList.toggle('is-winning', Boolean(winSet[key]));
        el.title = isMarked
          ? 'Marked'
          : (st.cardUnlocked
              ? (isWrong ? 'Wrong square — click again to clear' : 'Click to mark this square')
              : 'Answer the current question correctly to mark your card');
      }
    }
  },

  renderGameState: function() {
    const st = this.state;
    const lobbyBox = document.getElementById('studentLobbyBox');
    const activeBox = document.getElementById('studentActiveBox');
    const endedBox = document.getElementById('studentEndedBox');
    const statusPill = document.getElementById('topStatusPill');
    const bingoPill = document.getElementById('topBingoPill');

    statusPill.textContent = st.status;
    statusPill.className = 'pill ' + (
      st.status === 'ACTIVE' ? 'pill-status-active' :
      st.status === 'ENDED' ? 'pill-status-ended' : 'pill-status-lobby'
    );
    bingoPill.classList.toggle('hidden', !st.hasBingo);

    lobbyBox.classList.toggle('hidden', st.status !== 'LOBBY');
    activeBox.classList.toggle('hidden', st.status !== 'ACTIVE');
    endedBox.classList.toggle('hidden', st.status !== 'ENDED');

    if (st.status === 'ACTIVE' && st.currentQuestion) {
      document.getElementById('qNumberBadge').textContent =
        'Question ' + st.currentQuestion.number + ' of ' + st.totalQuestions;
      document.getElementById('qCategoryBadge').textContent = st.currentQuestion.category;
      RB.renderMath(document.getElementById('qPromptRender'), st.currentQuestion.promptLaTeX, true);

      const pip1 = document.getElementById('pip1');
      const pip2 = document.getElementById('pip2');
      const label = document.getElementById('attemptsLabel');
      pip1.className = 'pip';
      pip2.className = 'pip';

      if (st.solved) {
        if (st.attemptsUsed === 1) {
          pip1.classList.add('correct');
          label.textContent = 'Solved on 1st try!';
        } else {
          pip1.classList.add('wrong');
          pip2.classList.add('correct');
          label.textContent = 'Solved on 2nd try!';
        }
      } else if (st.lockedOut) {
        pip1.classList.add('wrong');
        pip2.classList.add('wrong');
        label.textContent = '0 tries left';
      } else if (st.attemptsUsed === 1) {
        pip1.classList.add('wrong');
        pip2.classList.add('available');
        label.textContent = '1 try remaining';
      } else {
        pip1.classList.add('available');
        pip2.classList.add('available');
        label.textContent = '2 tries remaining';
      }

      const inputLocked = st.solved || st.lockedOut || st.submitting;
      MathInputController.setDisabled(inputLocked);
      document.getElementById('submitAnswerBtn').disabled = inputLocked;

      if (st.attemptsUsed === 0 && !st.solved && !st.lockedOut) {
        document.getElementById('answerFeedback').classList.add('hidden');
      } else if (st.solved) {
        const msg = st.alreadyMarkedThisQuestion
          ? 'Nice job! Square stamped — waiting for your teacher to push the next question.'
          : 'Correct! Your Bingo card is unlocked — find and click your answer!';
        this.showFeedback('success', msg);
      } else if (st.lockedOut) {
        this.showFeedback('danger', 'Out of tries for this question. Wait for your teacher to push the next question.');
      } else if (st.attemptsUsed === 1) {
        const fb = document.getElementById('answerFeedback');
        if (fb.classList.contains('hidden')) {
          this.showFeedback('warning', 'Not quite — you have 1 more try!');
        }
      }
    }

    if (st.status === 'ENDED') {
      document.getElementById('endedScoreText').textContent =
        st.totalCorrect + ' correct (' + st.scorePercent + '%)';
      document.getElementById('endedBingoBadge').classList.toggle('hidden', !st.hasBingo);
    }

    this.updateCardClasses();
  },

  showFeedback: function(type, text) {
    const box = document.getElementById('answerFeedback');
    if (!box) return;
    box.className = 'alert alert-' + type;
    box.textContent = text;
    box.classList.remove('hidden');
  },

  setMobileTab: function(tab) {
    this.state.mobileTab = tab;
    const grid = document.getElementById('studentGrid');
    const tabQ = document.getElementById('tabQuestionBtn');
    const tabC = document.getElementById('tabCardBtn');
    if (!grid) return;

    grid.classList.toggle('mobile-show-question', tab === 'question');
    grid.classList.toggle('mobile-show-card', tab === 'card');
    tabQ.classList.toggle('active', tab === 'question');
    tabC.classList.toggle('active', tab === 'card');
  },

  setDesktopLayout: function(mode) {
    this.state.desktopFocus = mode;
    const grid = document.getElementById('studentGrid');
    grid.classList.remove('focus-question', 'focus-card');
    if (mode === 'question') grid.classList.add('focus-question');
    if (mode === 'card') grid.classList.add('focus-card');

    ['split', 'question', 'card'].forEach(function(m) {
      const b = document.getElementById('layoutBtn_' + m);
      if (b) b.classList.toggle('active', m === mode);
    });
  },

  closeBingoModal: function() {
    document.getElementById('bingoModal').classList.add('hidden');
  }
};

// ============================================================================
// TEACHER CONTROL PANEL CONTROLLER
// ============================================================================
const TeacherApp = {
  POLL_INTERVAL_MS: 3500,
  state: {
    passcode: '',
    sessionId: '',
    status: '',
    currentQuestionIndex: 0,
    totalQuestions: 24,
    hideAnswer: false,
    knownWinnerCount: 0,
    pollInFlight: false,
    pollTimer: null
  },

  init: function() {
    RB.checkConfigBanner();
    const self = this;

    const loginForm = document.getElementById('teacherLoginForm');
    if (loginForm) {
      loginForm.addEventListener('submit', function(ev) {
        ev.preventDefault();
        self.login(false);
      });
    }

    const savedPass = sessionStorage.getItem('rb_teacher_passcode');
    if (savedPass && RB.getApiUrl()) {
      document.getElementById('teacherPasscodeInput').value = savedPass;
      this.login(true);
    }
  },

  getStudentBaseUrl: function() {
    // Points directly to index.html on the SAME GitHub Pages site!
    return new URL('./', window.location.href).href;
  },

  testConnection: async function() {
    const statusEl = document.getElementById('connectionTestResult');
    if (statusEl) {
      statusEl.className = 'alert alert-info';
      statusEl.textContent = 'Testing connection to Google Sheet...';
      statusEl.classList.remove('hidden');
    }
    try {
      const res = await RB.apiGet({ action: 'ping' });
      if (res && res.ok) {
        const msg = res.spreadsheetReady
          ? '✅ Connected to Google Apps Script & Questions sheet is ready!'
          : '⚠️ Connected to Apps Script, but run setupSpreadsheet() in your Google Sheet first!';
        if (statusEl) {
          statusEl.className = res.spreadsheetReady ? 'alert alert-success' : 'alert alert-warning';
          statusEl.textContent = msg;
        }
        RB.showToast(msg, 3500);
      } else {
        throw new Error((res && res.error) || 'Connection failed.');
      }
    } catch (err) {
      if (statusEl) {
        statusEl.className = 'alert alert-danger';
        statusEl.textContent = '❌ ' + (err.message || err);
      }
      RB.showToast('Connection failed — check config.js and Web App deployment.', 4000);
    }
  },

  login: async function(isSilent) {
    const passcode = document.getElementById('teacherPasscodeInput').value.trim();
    const errBox = document.getElementById('teacherLoginError');
    const btn = document.getElementById('teacherLoginBtn');

    errBox.classList.add('hidden');
    if (!passcode) {
      if (!isSilent) {
        errBox.textContent = 'Please enter the teacher passcode.';
        errBox.classList.remove('hidden');
      }
      return;
    }

    btn.disabled = true;
    btn.textContent = 'Verifying...';

    try {
      const res = await RB.apiPost('teacherLogin', { passcode: passcode });
      btn.disabled = false;
      btn.textContent = 'Unlock Teacher Panel';

      if (!res || !res.ok) {
        sessionStorage.removeItem('rb_teacher_passcode');
        if (!isSilent) {
          errBox.textContent = (res && res.error) ? res.error : 'Invalid passcode.';
          errBox.classList.remove('hidden');
        }
        return;
      }

      this.state.passcode = passcode;
      sessionStorage.setItem('rb_teacher_passcode', passcode);

      document.getElementById('teacherLoginScreen').classList.add('hidden');
      document.getElementById('teacherDashboard').classList.remove('hidden');
      document.getElementById('teacherTopActions').classList.remove('hidden');

      if (res.activeSessionId) {
        this.state.sessionId = res.activeSessionId;
        this.refreshDashboard();
        this.startPolling();
      }
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Unlock Teacher Panel';
      if (!isSilent) {
        errBox.textContent = err.message || 'Connection error.';
        errBox.classList.remove('hidden');
      }
    }
  },

  logout: function() {
    this.stopPolling();
    sessionStorage.removeItem('rb_teacher_passcode');
    this.state.passcode = '';
    this.state.sessionId = '';
    document.getElementById('teacherDashboard').classList.add('hidden');
    document.getElementById('teacherTopActions').classList.add('hidden');
    document.getElementById('teacherLoginScreen').classList.remove('hidden');
  },

  createSession: async function() {
    const shuffle = document.getElementById('orderSelect').value === 'shuffled';
    const btn = document.getElementById('createSessionBtn');
    btn.disabled = true;
    btn.textContent = 'Creating & Generating 25 Cards...';

    try {
      const res = await RB.apiPost('createSession', {
        passcode: this.state.passcode,
        shuffleQuestions: shuffle
      });
      btn.disabled = false;
      btn.textContent = '+ Create New Session';

      if (!res || !res.ok) {
        RB.showToast('Error: ' + ((res && res.error) || 'Failed to create session'), 4000);
        return;
      }

      this.state.sessionId = res.sessionId;
      this.state.knownWinnerCount = 0;
      RB.showToast('Session ' + res.sessionId + ' created! Share the code with students.', 3200);
      this.refreshDashboard();
      this.startPolling();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = '+ Create New Session';
      RB.showToast('Error: ' + (err.message || err), 4000);
    }
  },

  pushNextQuestion: async function() {
    const st = this.state;
    if (!st.sessionId) return;
    const btn = document.getElementById('pushNextBtn');
    btn.disabled = true;
    const oldText = btn.textContent;
    btn.textContent = 'Pushing Question...';

    try {
      const res = await RB.apiPost('pushNextQuestion', {
        passcode: st.passcode,
        sessionId: st.sessionId
      });
      btn.disabled = false;
      if (!res || !res.ok) {
        btn.textContent = oldText;
        RB.showToast((res && res.error) || 'Could not advance question.', 3500);
        return;
      }
      RB.showToast('Pushed Question ' + res.currentQuestionIndex + ' of ' + res.totalQuestions + '!', 2400);
      this.refreshDashboard();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = oldText;
      RB.showToast('Error: ' + (err.message || err), 3500);
    }
  },

  endSession: async function() {
    const st = this.state;
    if (!st.sessionId) return;
    if (!confirm('End Session ' + st.sessionId + '? All student scores will remain saved in the Gradebook tab.')) {
      return;
    }

    const btn = document.getElementById('endSessionBtn');
    btn.disabled = true;
    btn.textContent = 'Ending...';

    try {
      const res = await RB.apiPost('endSession', {
        passcode: st.passcode,
        sessionId: st.sessionId
      });
      btn.disabled = false;
      btn.textContent = 'End Session';
      if (!res || !res.ok) {
        RB.showToast((res && res.error) || 'Could not end session.');
        return;
      }
      this.stopPolling();
      RB.showToast('Session ended! Results saved to Gradebook.', 3200);
      this.refreshDashboard();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'End Session';
      RB.showToast('Error: ' + (err.message || err));
    }
  },

  printBackupCards: async function() {
    RB.showToast('Generating 4 printable backup cards...', 2000);
    try {
      const res = await RB.apiPost('getPrintableBackupCards', {
        passcode: this.state.passcode,
        count: 4
      });
      if (!res || !res.ok || !res.cards) {
        RB.showToast((res && res.error) || 'Could not generate backup cards.');
        return;
      }

      const container = document.getElementById('printCardsGrid');
      container.innerHTML = '';

      res.cards.forEach(function(card, idx) {
        const box = document.createElement('div');
        box.className = 'print-card-box';
        box.innerHTML =
          '<div class="print-card-title"><span>Radical Bingo — Backup Card #' + (idx + 1) + '</span><span>Name: ______________</span></div>' +
          '<div class="bingo-header-row" style="gap:2px;margin-bottom:4px;">' +
            '<div style="text-align:center;font-weight:900;">B</div>' +
            '<div style="text-align:center;font-weight:900;">I</div>' +
            '<div style="text-align:center;font-weight:900;">N</div>' +
            '<div style="text-align:center;font-weight:900;">G</div>' +
            '<div style="text-align:center;font-weight:900;">O</div>' +
          '</div>';

        const grid = document.createElement('div');
        grid.className = 'print-bingo-grid';
        for (let r = 0; r < 5; r++) {
          for (let c = 0; c < 5; c++) {
            const cell = document.createElement('div');
            cell.className = 'print-bingo-cell';
            if (card[r][c].isFree) {
              cell.innerHTML = '<strong>FREE</strong>';
            } else {
              RB.renderMath(cell, card[r][c].answerLaTeX, false);
            }
            grid.appendChild(cell);
          }
        }
        box.appendChild(grid);
        container.appendChild(box);
      });

      setTimeout(function() { window.print(); }, 250);
    } catch (err) {
      RB.showToast('Error generating cards: ' + (err.message || err));
    }
  },

  toggleAnswerVisibility: function() {
    this.state.hideAnswer = !this.state.hideAnswer;
    const ansEl = document.getElementById('teacherAnswerRender');
    const toggleBtn = document.getElementById('toggleAnswerBtn');
    if (ansEl) ansEl.classList.toggle('answer-blurred', this.state.hideAnswer);
    if (toggleBtn) toggleBtn.textContent = this.state.hideAnswer ? 'Show Answer' : 'Hide Answer';
  },

  copySessionCode: function() {
    if (!this.state.sessionId) return;
    RB.copyText(this.state.sessionId, 'Session ID copied!');
  },

  copyStudentLink: function() {
    const base = this.getStudentBaseUrl();
    const link = this.state.sessionId ? (base + '?session=' + this.state.sessionId) : base;
    RB.copyText(link, 'Clean Student link copied!');
  },

  startPolling: function() {
    this.stopPolling();
    const self = this;
    this.state.pollTimer = setInterval(function() { self.refreshDashboard(); }, this.POLL_INTERVAL_MS);
  },

  stopPolling: function() {
    if (this.state.pollTimer) {
      clearInterval(this.state.pollTimer);
      this.state.pollTimer = null;
    }
  },

  refreshDashboard: async function() {
    const st = this.state;
    if (st.pollInFlight || !st.passcode || !st.sessionId) return;
    st.pollInFlight = true;

    try {
      const res = await RB.apiPost('getTeacherDashboardState', {
        passcode: st.passcode,
        sessionId: st.sessionId
      });
      st.pollInFlight = false;
      if (!res || !res.ok || !res.hasSession) return;
      this.renderDashboard(res);
    } catch (e) {
      st.pollInFlight = false;
    }
  },

  renderDashboard: function(data) {
    const st = this.state;
    st.sessionId = data.sessionId;
    st.status = data.status;
    st.currentQuestionIndex = data.currentQuestionIndex;
    st.totalQuestions = data.totalQuestions;

    document.getElementById('noSessionPlaceholder').classList.add('hidden');
    document.getElementById('activeSessionPanel').classList.remove('hidden');

    document.getElementById('teacherSessionCode').textContent = data.sessionId;
    const statusBadge = document.getElementById('teacherStatusPill');
    statusBadge.textContent = data.status;
    statusBadge.className = 'pill ' + (
      data.status === 'ACTIVE' ? 'pill-status-active' :
      data.status === 'ENDED' ? 'pill-status-ended' : 'pill-status-lobby'
    );

    const pushBtn = document.getElementById('pushNextBtn');
    const endBtn = document.getElementById('endSessionBtn');
    if (data.status === 'ENDED') {
      pushBtn.disabled = true;
      pushBtn.textContent = 'Session Ended';
      endBtn.disabled = true;
    } else if (data.currentQuestionIndex === 0) {
      pushBtn.disabled = false;
      pushBtn.textContent = '▶ Start Game (Push Question 1)';
      endBtn.disabled = false;
    } else if (data.currentQuestionIndex < data.totalQuestions) {
      pushBtn.disabled = false;
      pushBtn.textContent = '▶ Push Next Question (Q' + (data.currentQuestionIndex + 1) + ' of ' + data.totalQuestions + ')';
      endBtn.disabled = false;
    } else {
      pushBtn.disabled = true;
      pushBtn.textContent = 'All ' + data.totalQuestions + ' Questions Pushed';
      endBtn.disabled = false;
    }

    const qPreview = document.getElementById('teacherQuestionContent');
    const lobbyNotice = document.getElementById('teacherLobbyNotice');
    if (data.currentQuestion) {
      lobbyNotice.classList.add('hidden');
      qPreview.classList.remove('hidden');
      document.getElementById('teacherQNum').textContent =
        'Question ' + data.currentQuestion.number + ' of ' + data.totalQuestions + ' (' + data.currentQuestion.questionId + ')';
      document.getElementById('teacherQCat').textContent = data.currentQuestion.category;
      RB.renderMath(document.getElementById('teacherPromptRender'), data.currentQuestion.promptLaTeX, true);
      RB.renderMath(document.getElementById('teacherAnswerRender'), data.currentQuestion.answerLaTeX, false);
      document.getElementById('teacherAnswerRender').classList.toggle('answer-blurred', st.hideAnswer);
    } else {
      qPreview.classList.add('hidden');
      lobbyNotice.classList.remove('hidden');
    }

    document.getElementById('kpiJoined').textContent = data.stats.totalStudents;
    document.getElementById('kpiCorrect').textContent = data.stats.correct;
    document.getElementById('kpiWrong').textContent = data.stats.wrong;
    document.getElementById('kpiPending').textContent = data.stats.pending;
    document.getElementById('kpiBingo').textContent = data.stats.bingoCount;

    const winnersBanner = document.getElementById('winnersBanner');
    const winnersList = document.getElementById('winnersList');
    if (data.bingoWinners && data.bingoWinners.length > 0) {
      winnersBanner.classList.remove('hidden');
      winnersList.innerHTML = data.bingoWinners.map(function(w, idx) {
        return '<span class="winner-chip">🏆 #' + (idx + 1) + ' ' +
          RB.escapeHtml(w.studentName) +
          (w.bingoTime ? ' <small style="font-weight:600;opacity:.8;">(' + RB.escapeHtml(w.bingoTime) + ')</small>' : '') +
          '</span>';
      }).join('');

      if (data.bingoWinners.length > st.knownWinnerCount) {
        RB.fireSquareConfetti();
        RB.playWinChime();
        const newest = data.bingoWinners[data.bingoWinners.length - 1];
        RB.showToast('🎉 BINGO! ' + newest.studentName + ' got 5-in-a-row!', 4500);
      }
      st.knownWinnerCount = data.bingoWinners.length;
    } else {
      winnersBanner.classList.add('hidden');
      st.knownWinnerCount = 0;
    }

    const tbody = document.getElementById('rosterTableBody');
    if (!data.students || data.students.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" style="text-align:center;color:#64748b;padding:24px;">Waiting for students to join with code <strong>' +
        RB.escapeHtml(data.sessionId) + '</strong>...</td></tr>';
    } else {
      tbody.innerHTML = data.students.map(function(s) {
        let tagClass = 'tag-pending';
        if (s.qStatus === 'CORRECT') tagClass = 'tag-correct';
        else if (s.qStatus === 'WRONG') tagClass = 'tag-wrong';
        else if (s.qStatus === 'RETRYING') tagClass = 'tag-retrying';

        const statusHtml = data.currentQuestionIndex === 0
          ? '<span class="status-tag tag-pending">In Lobby</span>'
          : '<span class="status-tag ' + tagClass + '">' + RB.escapeHtml(s.qLabel) + '</span>';

        const markHtml = data.currentQuestionIndex === 0
          ? '—'
          : (s.markedCurrent ? '🟣 Marked' : (s.qStatus === 'CORRECT' ? '🔓 Searching...' : '🔒'));

        const bingoHtml = s.hasBingo
          ? '<span class="status-tag tag-bingo">🏆 BINGO!</span>'
          : '<span style="color:#94a3b8;">—</span>';

        return '<tr>' +
          '<td><strong>' + RB.escapeHtml(s.studentName) + '</strong></td>' +
          '<td>' + statusHtml + '</td>' +
          '<td>' + markHtml + '</td>' +
          '<td><strong>' + s.totalCorrect + '</strong> (' + s.scorePercent + '%)</td>' +
          '<td>' + bingoHtml + '</td>' +
          '</tr>';
      }).join('');
    }
  }
};
