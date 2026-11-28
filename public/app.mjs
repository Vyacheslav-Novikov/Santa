import { makeCode, normalizeCode } from './credentials.mjs';
import { startWinter } from './winter.mjs';

const $ = (id) => document.getElementById(id);
const wishForm = $('wish-form');
const resultForm = $('result-form');
const wishInput = $('wish');
const resultInput = $('result-code');
const playerSelect = $('player');
const inviteRetry = $('retry-invite');
const sendLabel = $('wish-submit-label');
const tabs = [$('wish-tab'), $('result-tab')];
const demo = window.santaDemo;
const currentInvite = () => new URLSearchParams(location.hash.slice(1)).get('invite');
const invite = currentInvite();
const pendingCodeKey = !demo && invite ? 'santa-code:' + invite : null;
const REQUEST_TIMEOUT = 15_000;
const SOCKET_TIMEOUT = 5_000;
const SLOW_CONNECTION_DELAY = 4_500;
const RECENT_RESPONSE_WINDOW = 5_000;
let pendingWish;
let lastStatus;
let openingInvite = false;
let statusRequest;
let lastBackendReply = 0;
let requestQueue = Promise.resolve();

const messages = {
  bad_wish: 'Напиши пожелание длиной до 700 символов.',
  wrong_player: 'Эта ссылка выдана другому участнику. Открой своё приглашение или выбери своё имя.',
  invite_used: 'Пожелание по этой ссылке уже отправлено. Для результата нужен личный код.',
  closed: 'Жеребьёвка уже прошла. Введи личный код, чтобы открыть конверт.',
  bad_code: 'Проверь личный код целиком и попробуй ещё раз.',
  not_drawn: 'Твой код принят. Конверт откроется после жеребьёвки.',
  unavailable: 'Почта временно недоступна. Попробуй ещё раз чуть позже.',
};

function readPendingCode() {
  if (!pendingCodeKey) return null;
  try {
    const code = sessionStorage.getItem(pendingCodeKey);
    return normalizeCode(code) ? code : null;
  } catch {
    return null;
  }
}

function savePendingCode(code) {
  if (!pendingCodeKey) return;
  try {
    if (code) sessionStorage.setItem(pendingCodeKey, code);
    else sessionStorage.removeItem(pendingCodeKey);
  } catch {
    // Keep the code in this page when session storage is unavailable.
  }
}

async function call(endpoint, payload) {
  if (demo) return demo.call(endpoint, payload);
  if (!window.SANTA_API) throw new Error('unavailable');
  const socketUrl = new URL('/api/socket', window.SANTA_API);
  if (socketUrl.protocol === 'https:' && typeof WebSocket === 'function') {
    socketUrl.protocol = 'wss:';
    const reply = await sendThroughSocket(socketUrl, endpoint, payload).catch(() => null);
    if (reply && reply.status !== 408 && reply.status !== 429 && reply.status < 500) {
      if (reply.status >= 400) throw new Error(reply.data.error || 'unavailable');
      return reply.data;
    }
  }
  const request = () => sendRequest(endpoint, payload);
  if (navigator.locks) return navigator.locks.request('secret-santa-mail', request);
  const queued = requestQueue.then(request);
  requestQueue = queued.catch(() => {});
  return queued;
}

function sendThroughSocket(url, endpoint, payload) {
  return new Promise((resolve) => {
    const socket = new WebSocket(url);
    let finished = false;
    function finish(reply = null) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      if (socket.readyState < WebSocket.CLOSING) socket.close();
      resolve(reply);
    }
    const timer = setTimeout(finish, SOCKET_TIMEOUT);
    socket.addEventListener('open', () => socket.send(JSON.stringify({ endpoint, payload })));
    socket.addEventListener('message', ({ data }) => {
      try {
        const reply = JSON.parse(data);
        finish(Number.isInteger(reply.status) && reply.status >= 200 && reply.data ? reply : null);
      } catch {
        finish();
      }
    });
    socket.addEventListener('error', () => finish());
    socket.addEventListener('close', () => finish());
  });
}

async function sendRequest(endpoint, payload) {
  // Establish the connection with a GET before sending data on a fresh connection.
  if (payload && Date.now() - lastBackendReply >= RECENT_RESPONSE_WINDOW) await connect();
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
    try {
      const response = await fetch(new URL('/api/' + endpoint, window.SANTA_API), {
        method: payload ? 'POST' : 'GET',
        // A plain-text JSON body avoids a separate browser preflight.
        headers: payload ? { 'Content-Type': 'text/plain;charset=UTF-8' } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      });
      if (response.status === 408 || response.status === 429 || response.status >= 500) throw new Error('unavailable');
      const data = await response.json();
      lastBackendReply = Date.now();
      if (!response.ok) throw new Error(data.error || 'unavailable');
      return data;
    } catch (error) {
      const retryable = controller.signal.aborted || error instanceof TypeError
        || error instanceof SyntaxError || error.message === 'unavailable';
      if (!retryable) throw error;
    } finally {
      clearTimeout(timer);
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 400));
      if (payload) await connect();
    }
  }
  throw new Error('unavailable');
}

function explain(error) {
  return Object.hasOwn(messages, error.message) ? messages[error.message] : messages.unavailable;
}

function showStatus(status) {
  lastStatus = status;
  const label = $('progress');
  const text = status.drawn ? 'Жеребьёвка прошла' : `Пожелания ${status.count} из ${status.total}`;
  if (label.textContent !== text) label.textContent = text;
  label.toggleAttribute('data-drawn', status.drawn);
  $('code-hint').textContent = status.drawn
    ? 'Конверт готов. Сохрани личный код и открой конверт во вкладке «Мой результат».'
    : 'Сохрани личный код. После жеребьёвки он откроет твой конверт.';
  if (demo) $('demo-draw').disabled = status.drawn || status.count === 0;
}

function readStatus() {
  statusRequest ??= call('status').finally(() => { statusRequest = undefined; });
  return statusRequest;
}

async function connect() {
  const status = await sendRequest('status');
  if (!lastStatus) showStatus(status);
}

async function refreshStatus() {
  if (openingInvite || wishForm.hasAttribute('aria-busy')) return;
  const previousStatus = lastStatus;
  try {
    const status = await readStatus();
    if (lastStatus === previousStatus) showStatus(status);
  } catch {
    if (!lastStatus) $('progress').textContent = 'Почта недоступна';
  }
}

function selectTab(index, focus = false) {
  tabs.forEach((tab, tabIndex) => {
    const active = tabIndex === index;
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    $(tab.getAttribute('aria-controls')).hidden = !active;
  });
  if (focus) tabs[index].focus();
}

tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => selectTab(index));
  tab.addEventListener('keydown', (event) => {
    const switches = { ArrowLeft: 1 - index, ArrowRight: 1 - index, Home: 0, End: 1 };
    if (!Object.hasOwn(switches, event.key)) return;
    event.preventDefault();
    selectTab(switches[event.key], true);
  });
});

function changeToLookup() {
  selectTab(1);
  resultInput.focus();
}
$('show-result').addEventListener('click', changeToLookup);

function messageForJoin(message, retry = false) {
  wishForm.hidden = true;
  $('join-message').hidden = false;
  $('invite-message').textContent = message;
  inviteRetry.hidden = !retry;
}

function showPersonalCode(code) {
  $('personal-code').textContent = code;
  $('join-step').hidden = true;
  $('code-step').hidden = false;
  wishForm.reset();
  $('length').textContent = '0 / 700';
  $('code-heading').focus();
}

async function startJoin() {
  if (!demo && !invite) {
    messageForJoin('Открой личную ссылку-приглашение, чтобы отправить пожелание.');
    void refreshStatus();
    return;
  }
  if (openingInvite) return;
  openingInvite = true;
  let refreshProgress = false;
  if (!lastStatus) $('progress').textContent = 'Подключаем почту…';
  messageForJoin('Открываем твоё приглашение…');
  const slow = setTimeout(() => {
    $('invite-message').textContent = 'Связь медленная. Продолжаем открывать твоё приглашение…';
  }, SLOW_CONNECTION_DELAY);
  try {
    const code = readPendingCode();
    const data = await call('invite', { invite, code });
    if (data.status) showStatus(data.status);
    else refreshProgress = true;
    if (data.used) {
      if (data.confirmed && code) showPersonalCode(code);
      else {
        savePendingCode(null);
        messageForJoin('Пожелание уже отправлено. Введи личный код, чтобы открыть конверт после жеребьёвки.');
        changeToLookup();
      }
      return;
    }
    if (demo) {
      for (const { id, name } of data.players) playerSelect.append(new Option(name, id));
    } else {
      const [{ id, name }] = data.players;
      playerSelect.replaceChildren(new Option(name, id, true, true));
      playerSelect.disabled = true;
      playerSelect.parentElement.dataset.assigned = '';
    }
    $('join-message').hidden = true;
    wishForm.hidden = false;
  } catch (error) {
    const badInvite = error.message === 'bad_invite';
    messageForJoin(badInvite ? 'Проверь, что открыта полная ссылка из приглашения.' : messages.unavailable, !badInvite);
    refreshProgress = badInvite;
    if (!badInvite && !lastStatus) $('progress').textContent = 'Почта недоступна';
  } finally {
    clearTimeout(slow);
    openingInvite = false;
    if (refreshProgress) void refreshStatus();
  }
}
inviteRetry.addEventListener('click', startJoin);

wishInput.addEventListener('input', () => {
  const length = Array.from(wishInput.value).length;
  $('length').textContent = length + ' / 700';
  wishInput.setCustomValidity(length > 700 ? messages.bad_wish : '');
});

wishForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = wishForm.querySelector('button[type=submit]');
  if (button.disabled) return;
  const feedback = $('wish-feedback');
  const player = playerSelect.value;
  const wish = wishInput.value.trim();
  feedback.textContent = '';
  if (!wish || Array.from(wish).length > 700) {
    feedback.textContent = messages.bad_wish;
    wishInput.focus();
    return;
  }
  if (!pendingWish) {
    pendingWish = { player, code: readPendingCode() ?? makeCode(), wish, invite };
    savePendingCode(pendingWish.code);
  }
  if (pendingWish.player !== player || pendingWish.wish !== wish) {
    feedback.textContent = 'Повтори отправку с прежним именем и текстом, чтобы проверить сохранение письма.';
    return;
  }
  button.disabled = true;
  playerSelect.disabled = true;
  sendLabel.textContent = 'Отправляем…';
  wishForm.setAttribute('aria-busy', 'true');
  const slow = setTimeout(() => {
    feedback.textContent = 'Связь медленная. Ждём подтверждения отправки…';
  }, SLOW_CONNECTION_DELAY);
  wishInput.readOnly = true;
  try {
    const status = await call('wish', pendingWish);
    showStatus(status);
    showPersonalCode(pendingWish.code);
    pendingWish = undefined;
  } catch (error) {
    if (error.message === 'wish_already_saved') {
      showPersonalCode(pendingWish.code);
      $('copy-feedback').textContent = 'Показываем код к пожеланию, которое было сохранено ранее.';
      pendingWish = undefined;
      return;
    }
    if (['bad_wish', 'wrong_player', 'bad_invite', 'bad_code', 'code_taken', 'invite_used', 'closed'].includes(error.message)) {
      pendingWish = undefined;
      savePendingCode(null);
    }
    feedback.textContent = pendingWish ? 'Ответ задержался. Повтори отправку, чтобы получить тот же код.' : explain(error);
  } finally {
    clearTimeout(slow);
    button.disabled = false;
    playerSelect.disabled = !demo || Boolean(pendingWish);
    wishInput.readOnly = Boolean(pendingWish);
    sendLabel.textContent = pendingWish ? 'Повторить отправку' : 'Отправить пожелание';
    wishForm.removeAttribute('aria-busy');
  }
});

$('copy-code').addEventListener('click', async () => {
  const output = $('personal-code');
  const selection = window.getSelection();
  try {
    await navigator.clipboard.writeText(output.textContent);
    $('copy-feedback').textContent = 'Код скопирован.';
  } catch {
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(output);
      selection.removeAllRanges();
      selection.addRange(range);
    }
    $('copy-feedback').textContent = 'Скопируй выделенный код.';
  }
});

$('hide-code').addEventListener('click', () => {
  savePendingCode(null);
  if (invite && history.replaceState) history.replaceState(null, '', location.pathname + location.search);
  $('personal-code').textContent = '';
  $('copy-feedback').textContent = '';
  $('code-step').hidden = true;
  $('join-step').hidden = false;
  messageForJoin('Пожелание уже отправлено.');
  changeToLookup();
});

resultForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = resultForm.querySelector('button[type=submit]');
  if (button.disabled) return;
  const feedback = $('result-feedback');
  const code = normalizeCode(resultInput.value);
  feedback.textContent = '';
  if (!code) {
    feedback.textContent = messages.bad_code;
    resultInput.focus();
    return;
  }
  button.disabled = true;
  try {
    const answer = await call('result', { code });
    $('recipient').textContent = answer.recipient;
    $('received-wish').textContent = answer.wish;
    $('result-step').hidden = false;
    $('lookup-step').hidden = true;
    resultForm.reset();
    $('result-heading').focus();
    void refreshStatus();
  } catch (error) {
    feedback.textContent = explain(error);
  } finally {
    button.disabled = false;
  }
});

$('hide-result').addEventListener('click', () => {
  $('recipient').textContent = '';
  $('received-wish').textContent = '';
  $('result-step').hidden = true;
  $('lookup-step').hidden = false;
  resultInput.focus();
});

if (demo) {
  $('demo-tools').hidden = false;
  $('demo-draw').addEventListener('click', async () => {
    const button = $('demo-draw');
    button.disabled = true;
    try {
      showStatus(await demo.draw());
      button.textContent = 'Конверты готовы';
      changeToLookup();
    } catch (error) {
      button.textContent = explain(error);
      button.disabled = false;
    }
  });
}
startWinter();
void startJoin();
window.addEventListener('focus', refreshStatus);
window.addEventListener('hashchange', () => {
  if (currentInvite() !== invite) location.reload();
});
setInterval(() => {
  if (document.visibilityState === 'visible' && !lastStatus?.drawn) void refreshStatus();
}, 20_000);
