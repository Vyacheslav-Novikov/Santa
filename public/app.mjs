import { makeCode, normalizeCode } from './credentials.mjs';

const $ = (id) => document.getElementById(id);
const wishForm = $('wish-form');
const resultForm = $('result-form');
const wishInput = $('wish');
const resultInput = $('result-code');
const tabs = [$('wish-tab'), $('result-tab')];
const demo = window.santaDemo;
const invite = new URLSearchParams(location.hash.slice(1)).get('invite');
let pendingWish;
let lastStatus;

const messages = {
  bad_wish: 'Напиши пожелание длиной до 700 символов.',
  wrong_player: 'Эта ссылка выдана другому участнику. Открой своё приглашение или выбери своё имя.',
  invite_used: 'Пожелание по этой ссылке уже отправлено. Для результата нужен личный код.',
  closed: 'Жеребьёвка уже прошла. Введи личный код, чтобы открыть конверт.',
  bad_code: 'Проверь личный код целиком и попробуй ещё раз.',
  not_drawn: 'Твой код принят. Конверт откроется после жеребьёвки.',
  unavailable: 'Почта временно недоступна. Попробуй ещё раз чуть позже.',
};

async function call(endpoint, payload) {
  if (demo) return demo.call(endpoint, payload);
  if (!window.SANTA_API) throw new Error('unavailable');
  const response = await fetch(new URL('/api/' + endpoint, window.SANTA_API), {
    method: payload ? 'POST' : 'GET',
    headers: payload ? { 'Content-Type': 'application/json' } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'unavailable');
  return data;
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
  if (demo) $('demo-draw').disabled = status.drawn || status.count === 0;
}

async function refreshStatus() {
  try {
    showStatus(await call('status'));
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

function messageForJoin(message) {
  wishForm.hidden = true;
  $('join-message').hidden = false;
  $('invite-message').textContent = message;
}

async function startJoin() {
  if (!demo && !invite) {
    messageForJoin('Открой личную ссылку-приглашение, чтобы отправить пожелание.');
    return;
  }
  try {
    const data = await call('invite', { invite });
    if (data.used) {
      messageForJoin('Пожелание уже отправлено. Введи личный код, чтобы открыть конверт после жеребьёвки.');
      changeToLookup();
      return;
    }
    for (const { id, name } of data.players) $('player').append(new Option(name, id));
    $('join-message').hidden = true;
    wishForm.hidden = false;
  } catch (error) {
    const text = error.message === 'bad_invite' ? 'Проверь, что открыта полная ссылка из приглашения.' : messages.unavailable;
    messageForJoin(text);
  }
}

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
  const player = $('player').value;
  const wish = wishInput.value.trim();
  feedback.textContent = '';
  if (!wish || Array.from(wish).length > 700) {
    feedback.textContent = messages.bad_wish;
    wishInput.focus();
    return;
  }
  if (!pendingWish) pendingWish = { player, code: makeCode(), wish, invite };
  if (pendingWish.player !== player || pendingWish.wish !== wish) {
    feedback.textContent = 'Повтори отправку с прежним именем и текстом, чтобы проверить сохранение письма.';
    return;
  }
  button.disabled = true;
  $('player').disabled = true;
  wishInput.readOnly = true;
  try {
    const status = await call('wish', pendingWish);
    $('personal-code').textContent = pendingWish.code;
    $('join-step').hidden = true;
    $('code-step').hidden = false;
    wishForm.reset();
    $('length').textContent = '0 / 700';
    showStatus(status);
    if (invite && history.replaceState) history.replaceState(null, '', location.pathname + location.search);
    pendingWish = undefined;
    $('code-heading').focus();
  } catch (error) {
    if (['bad_wish', 'wrong_player', 'bad_invite', 'bad_code', 'code_taken', 'invite_used', 'closed'].includes(error.message)) {
      pendingWish = undefined;
    }
    feedback.textContent = explain(error);
  } finally {
    button.disabled = false;
    $('player').disabled = Boolean(pendingWish);
    wishInput.readOnly = Boolean(pendingWish);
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

function addSnow() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const snow = document.querySelector('.snow');
  const count = matchMedia('(max-width: 850px)').matches ? 24 : 42;
  for (let index = 0; index < count; index++) {
    const flake = document.createElement('span');
    flake.className = 'flake';
    const time = 9 + Math.random() * 13;
    flake.style.setProperty('--x', Math.random() * 100 + '%');
    flake.style.setProperty('--size', 1.3 + Math.random() * 3.4 + 'px');
    flake.style.setProperty('--time', time + 's');
    flake.style.setProperty('--delay', -time * Math.random() + 's');
    flake.style.setProperty('--drift', -54 + Math.random() * 108 + 'px');
    flake.style.setProperty('--brightness', .19 + Math.random() * .52);
    snow.append(flake);
  }
}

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
addSnow();
void startJoin();
void refreshStatus();
window.addEventListener('focus', refreshStatus);
setInterval(() => {
  if (document.visibilityState === 'visible' && !lastStatus?.drawn) void refreshStatus();
}, 20_000);
