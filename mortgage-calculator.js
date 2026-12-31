(function (global) {
  'use strict';

  const FIRST_MORTGAGE_SHARE = 2 / 3;
  const MAX_RATE = 15;
  const SCENARIOS = [-1, -0.5, 0, 0.5, 1, 2];
  const TERMS = ['SARON', '2 Jahre', '3 Jahre', '5 Jahre', '7 Jahre', '10 Jahre', '15 Jahre', 'Andere'];

  const positive = value => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.max(0, number) : 0;
  };
  const clampRate = value => Math.min(MAX_RATE, positive(value));

  // Alle Beträge in CHF, alle Zinssätze in Prozent pro Jahr.
  function calculate(input) {
    const price = positive(input.price);
    const mortgage = Math.max(0, price - positive(input.equity));
    const first = Math.min(mortgage, price * FIRST_MORTGAGE_SHARE);
    const second = mortgage - first;
    const interest1 = first * clampRate(input.rate1) / 100;
    const interest2 = second * clampRate(input.rate2) / 100;
    const interest = interest1 + interest2;
    const amortization = second / Math.max(1, positive(input.years));
    const maintenance = price * positive(input.maintenance) / 100;
    const annual = interest + amortization + maintenance;
    return {
      price, mortgage, first, second, interest1, interest2, interest, amortization, maintenance, annual,
      monthly: annual / 12,
      loanToValue: price ? mortgage / price * 100 : 0,
      averageRate: mortgage ? interest / mortgage * 100 : 0
    };
  }

  function scenarios(input) {
    return SCENARIOS.map(shift => {
      const rate1 = clampRate(positive(input.rate1) + shift);
      const rate2 = clampRate(positive(input.rate2) + shift);
      return { shift, rate1, rate2, monthly: calculate({ ...input, rate1, rate2 }).monthly };
    });
  }

  function affordability(input, plan) {
    const income = positive(plan.annualGross);
    const costs = calculate({ ...input, rate1: plan.calcInterest, rate2: plan.calcInterest }).annual;
    const limit = positive(plan.affordabilityShare);
    const share = income ? costs / income * 100 : null;
    return { income, costs, limit, share, ok: share !== null && share <= limit };
  }

  global.BudgetQuestMortgage = Object.freeze({ calculate, scenarios, affordability });

  const storage = global.budgetQuestStorage;
  const keys = global.BudgetQuestStorageKeys;
  const home = global.document?.getElementById('home');
  if (!storage || !keys || !home) return;

  const byId = id => document.getElementById(id);
  const money = value => 'CHF ' + Math.round(Number(value || 0)).toLocaleString('de-CH');
  const percent = (value, digits = 2) => Number(value || 0).toLocaleString('de-CH', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  }) + ' %';
  const objectValue = key => {
    const value = storage.get(key, {});
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  };
  const today = () => {
    const date = new Date();
    return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-');
  };

  function homePlanValues() {
    const saved = objectValue(keys.homePlan);
    return {
      annualGross: positive(saved.annualGross),
      calcInterest: positive(saved.calcInterest ?? 5),
      maintenance: positive(saved.maintenance ?? 1),
      affordabilityShare: positive(saved.affordabilityShare ?? 33),
      equityShare: positive(saved.equityShare ?? 20),
      equity: positive(saved.equity) + (saved.pillar3aMode === 'pledge' ? 0 : positive(saved.pillar3aBalance))
    };
  }

  function loadState() {
    const saved = objectValue(keys.mortgageCalculator);
    return {
      price: positive(saved.price ?? 1000000),
      equity: positive(saved.equity ?? homePlanValues().equity),
      rate1: clampRate(saved.rate1 ?? 1.5),
      rate2: clampRate(saved.rate2 ?? 1.5),
      years: Math.max(1, positive(saved.years ?? 15)),
      banks: (Array.isArray(saved.banks) ? saved.banks : []).filter(bank => bank && typeof bank === 'object').map(bank => ({
        name: String(bank.name || ''),
        term: TERMS.includes(bank.term) ? bank.term : 'Andere',
        // null = noch kein Zinssatz erfasst; 0 % ist ein gültiger Wert.
        rate: bank.rate === null || bank.rate === undefined ? null : clampRate(bank.rate),
        date: /^\d{4}-\d{2}-\d{2}$/.test(bank.date) ? bank.date : ''
      }))
    };
  }

  let state = loadState();
  const save = () => storage.set(keys.mortgageCalculator, state);
  const calculationInput = () => ({ ...state, maintenance: homePlanValues().maintenance });

  const card = document.createElement('div');
  card.id = 'mortgageCalculator';
  card.className = 'card section';
  const rateField = (key, label) => `
    <div class="mortgage-rate">
      <label for="mortgage-${key}">${label}</label>
      <input type="range" data-mortgage-slider="${key}" min="0" max="8" step="0.05" aria-label="${label}, Schieberegler">
      <div class="mortgage-rate-value"><input id="mortgage-${key}" data-mortgage="${key}" type="number" inputmode="decimal" min="0" max="${MAX_RATE}" step="any"><span>%</span></div>
    </div>`;
  card.innerHTML = `
    <h3>Hypothekenrechner</h3>
    <div class="home-input-grid">
      <label>Kaufpreis (CHF)<input data-mortgage="price" type="number" inputmode="numeric" min="0" step="any"></label>
      <label>Eigenmittel (CHF)<input data-mortgage="equity" type="number" inputmode="numeric" min="0" step="any"></label>
      <label>Amortisation 2. Hypothek (Jahre)<input data-mortgage="years" type="number" inputmode="numeric" min="1" step="1"></label>
    </div>
    <button class="text-btn mortgage-plan-btn" id="mortgageUsePlan" type="button">Eigenmittel aus «Eure Angaben» übernehmen</button>
    ${rateField('rate1', 'Zinssatz 1. Hypothek')}
    ${rateField('rate2', 'Zinssatz 2. Hypothek')}
    <div class="mortgage-result" aria-live="polite"><span>Kosten pro Monat</span><strong id="mortgageMonthly"></strong><small id="mortgageMonthlyNote"></small></div>
    <div id="mortgageBreakdown"></div>
    <div id="mortgageHints"></div>
    <h3 class="section">Wenn sich die Zinsen ändern</h3>
    <div class="mortgage-table-wrap"><table class="mortgage-table"><thead><tr><th>Änderung</th><th>1. / 2. Hypothek</th><th>Pro Monat</th><th>Differenz</th></tr></thead><tbody id="mortgageScenarios"></tbody></table></div>
    <details class="mortgage-banks" id="mortgageBanks">
      <summary>Zinssätze der Banken <span class="tiny" id="mortgageBankCount"></span></summary>
      <p class="tiny">Trage hier Angebote ein und vergleiche sie. Die Zinssätze werden nicht automatisch aktualisiert.</p>
      <div id="mortgageBankList"></div>
      <button class="btn secondary" id="mortgageAddBank" type="button">+ Bank hinzufügen</button>
    </details>
    <p class="tiny">Orientierungsrechnung für das erste Jahr, ohne Steuern und Gebühren. Die 1. Hypothek reicht bis zu zwei Dritteln des Kaufpreises, der Rest ist die 2. Hypothek.</p>`;

  const style = document.createElement('style');
  style.textContent = `
    #mortgageCalculator h3.section{margin-top:22px}
    #mortgageBreakdown .limit-row b{white-space:nowrap}
    .mortgage-plan-btn{padding:10px 0;font-size:12px;text-align:left}
    .mortgage-rate{display:grid;grid-template-columns:1fr 112px;gap:4px 14px;align-items:center;margin-top:12px}
    .mortgage-rate>label{grid-column:1/-1}
    .mortgage-rate input[type=range]{width:100%;height:36px;margin:0;accent-color:var(--gold);touch-action:pan-y}
    .mortgage-rate-value{display:flex;align-items:center;gap:6px;color:var(--muted)}
    .mortgage-rate-value input,.mortgage-bank input,.mortgage-bank select{width:100%;min-width:0;border:1px solid #31425f;border-radius:13px;padding:12px;background:#0d1728;color:white}
    .mortgage-result{display:grid;gap:3px;margin-top:18px;padding:16px;border-radius:16px;background:#0d1728;border:1px solid var(--line)}
    .mortgage-result span,.mortgage-result small{color:var(--muted);font-size:13px}
    .mortgage-result strong{font-size:32px;font-variant-numeric:tabular-nums}
    .mortgage-table-wrap{overflow-x:auto}
    .mortgage-table{width:100%;border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums}
    .mortgage-table th{color:var(--muted);font-weight:500;font-size:12px}
    .mortgage-table th,.mortgage-table td{padding:10px 5px;border-bottom:1px solid var(--line);text-align:right}
    .mortgage-table th:first-child,.mortgage-table td:first-child{text-align:left}
    .mortgage-table tr.current{background:#f5c40018;font-weight:800}
    .mortgage-banks{margin-top:18px;padding:14px;border:1px solid var(--line);border-radius:16px}
    .mortgage-banks summary{cursor:pointer;font-weight:800;padding:4px 0}
    .mortgage-bank{padding:14px 0;border-top:1px solid var(--line)}
    .mortgage-bank-fields{display:grid;grid-template-columns:2fr 1fr 1fr 1.3fr;gap:10px}
    .mortgage-bank-cost{margin-top:10px;font-size:13px;color:var(--muted)}
    .mortgage-bank .btn{padding:10px 12px;font-size:12px}
    @media(max-width:720px){.mortgage-bank-fields{grid-template-columns:1fr 1fr}.mortgage-bank-fields label:first-child{grid-column:1/-1}}
    @media(max-width:420px){.mortgage-table{font-size:12px}}`;
  document.head.appendChild(style);
  home.appendChild(card);

  const row = (label, value) => `<div class="limit-row"><span>${label}</span><b>${value}</b></div>`;
  const signed = (value, format) => (value > 0 ? '+' : value < 0 ? '−' : '±') + format(Math.abs(value));

  function fillInputs() {
    card.querySelectorAll('[data-mortgage]').forEach(element => {
      if (element !== document.activeElement) element.value = state[element.dataset.mortgage];
    });
    card.querySelectorAll('[data-mortgage-slider]').forEach(element => {
      element.value = state[element.dataset.mortgageSlider];
    });
  }

  function renderResults() {
    const plan = homePlanValues();
    const input = calculationInput();
    const result = calculate(input);
    byId('mortgageMonthly').textContent = money(result.monthly);
    byId('mortgageMonthlyNote').textContent = `${money(result.annual)} pro Jahr · Durchschnittszins ${percent(result.averageRate)}`;
    byId('mortgageBreakdown').innerHTML =
      row('Hypothek total', `${money(result.mortgage)} (${percent(result.loanToValue, 0)})`)
      + row(`Zins 1. Hypothek auf ${money(result.first)}`, `${money(result.interest1 / 12)} / Mt.`)
      + row(`Zins 2. Hypothek auf ${money(result.second)}`, `${money(result.interest2 / 12)} / Mt.`)
      + row('Amortisation', `${money(result.amortization / 12)} / Mt.`)
      + row(`Unterhalt und Nebenkosten (${percent(plan.maintenance, 1)})`, `${money(result.maintenance / 12)} / Mt.`);

    const check = affordability(input, plan);
    const hints = [];
    if (result.price && result.loanToValue > 100 - plan.equityShare + 0.001) {
      hints.push(`⚠️ Es fehlen ${money(result.price * plan.equityShare / 100 - state.equity)} Eigenmittel bis zum Mindestanteil von ${percent(plan.equityShare, 0)}.`);
    }
    hints.push(check.share === null
      ? 'Für die Tragbarkeit fehlt das Bruttoeinkommen unter «Eure Angaben».'
      : `${check.ok ? '✅ Tragbar' : '⚠️ Nicht tragbar'}: Beim kalkulatorischen Zins von ${percent(plan.calcInterest, 1)} braucht ihr ${percent(check.share, 1)} des Bruttoeinkommens, die Grenze liegt bei ${percent(check.limit, 0)}.`);
    byId('mortgageHints').innerHTML = hints.map(hint => `<div class="info-note">${hint}</div>`).join('');

    byId('mortgageScenarios').innerHTML = scenarios(input).map(item => `
      <tr class="${item.shift ? '' : 'current'}"><td>${item.shift ? signed(item.shift, value => percent(value, 1)) : 'Aktuell'}</td><td>${percent(item.rate1)} / ${percent(item.rate2)}</td><td>${money(item.monthly)}</td><td>${item.shift ? signed(Math.round(item.monthly - result.monthly), money) : '–'}</td></tr>`).join('');
    renderBankCosts(result.mortgage);
  }

  function renderBankCosts(mortgage) {
    const rates = state.banks.map(bank => bank.rate).filter(rate => rate !== null);
    const lowest = Math.min(...rates);
    byId('mortgageBankCount').textContent = state.banks.length ? `(${state.banks.length})` : '(optional)';
    card.querySelectorAll('.mortgage-bank').forEach((element, index) => {
      const { rate } = state.banks[index];
      const best = rates.length > 1 && rate === lowest;
      element.querySelector('.mortgage-bank-cost').textContent = rate === null
        ? 'Noch kein Zinssatz erfasst.'
        : `${money(mortgage * rate / 1200)} Zins pro Monat auf die ganze Hypothek${best ? ' · ✅ tiefster Zinssatz' : ''}`;
      element.querySelectorAll('[data-apply]').forEach(button => { button.disabled = rate === null; });
    });
  }

  function renderBanks() {
    byId('mortgageBankList').innerHTML = state.banks.map((_, index) => `
      <div class="mortgage-bank" data-index="${index}">
        <div class="mortgage-bank-fields">
          <label>Bank<input data-bank="name" type="text" maxlength="60" placeholder="Name der Bank"></label>
          <label>Laufzeit<select data-bank="term">${TERMS.map(term => `<option>${term}</option>`).join('')}</select></label>
          <label>Zinssatz %<input data-bank="rate" type="number" inputmode="decimal" min="0" max="${MAX_RATE}" step="any"></label>
          <label>Stand<input data-bank="date" type="date"></label>
        </div>
        <div class="mortgage-bank-cost"></div>
        <div class="actions">
          <button class="btn secondary" type="button" data-apply="rate1">Für 1. Hypothek verwenden</button>
          <button class="btn secondary" type="button" data-apply="rate2">Für 2. Hypothek verwenden</button>
          <button class="btn danger" type="button" data-remove>Entfernen</button>
        </div>
      </div>`).join('');
    // Werte als Eigenschaft setzen, damit Banknamen nie als HTML gelesen werden.
    card.querySelectorAll('[data-bank]').forEach(element => {
      element.value = state.banks[element.closest('.mortgage-bank').dataset.index][element.dataset.bank] ?? '';
    });
  }

  function refresh() {
    fillInputs();
    renderResults();
  }

  card.addEventListener('input', event => {
    const element = event.target;
    const key = element.dataset.mortgage || element.dataset.mortgageSlider;
    if (key) {
      state[key] = key.startsWith('rate') ? clampRate(element.value) : positive(element.value);
      if (key === 'years') state.years = Math.max(1, state.years);
      refresh();
    } else if (element.dataset.bank) {
      const container = element.closest('.mortgage-bank');
      const bank = state.banks[container.dataset.index];
      if (element.dataset.bank === 'rate') {
        bank.rate = element.value === '' ? null : clampRate(element.value);
        bank.date = today();
        container.querySelector('[data-bank="date"]').value = bank.date;
      } else {
        bank[element.dataset.bank] = element.value;
      }
      renderResults();
    }
  });
  // Erst nach abgeschlossener Eingabe speichern, damit der Regler die Cloud nicht flutet.
  card.addEventListener('change', event => {
    const element = event.target;
    if (element.dataset.mortgage) element.value = state[element.dataset.mortgage];
    if (element.dataset.bank === 'rate') element.value = state.banks[element.closest('.mortgage-bank').dataset.index].rate ?? '';
    save();
  });
  card.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    const index = Number(button.closest('.mortgage-bank')?.dataset.index);
    if (button.id === 'mortgageUsePlan') {
      state.equity = homePlanValues().equity;
    } else if (button.id === 'mortgageAddBank') {
      state.banks.push({ name: '', term: '10 Jahre', rate: null, date: today() });
      renderBanks();
      card.querySelector('.mortgage-bank:last-child [data-bank="name"]').focus();
    } else if (button.dataset.apply) {
      state[button.dataset.apply] = state.banks[index].rate;
    } else if ('remove' in button.dataset) {
      if (!global.confirm(`${state.banks[index].name || 'Diese Bank'} entfernen?`)) return;
      state.banks.splice(index, 1);
      renderBanks();
    } else {
      return;
    }
    save();
    refresh();
  });
  // gesture-lock.js blockiert waagrechtes Wischen und damit sonst auch die Regler.
  card.querySelectorAll('[data-mortgage-slider]').forEach(element => {
    element.addEventListener('touchmove', event => event.stopPropagation(), { passive: true });
  });
  storage.subscribe(change => {
    if (change.key === keys.homePlan) renderResults();
  });

  renderBanks();
  refresh();
})(typeof window === 'undefined' ? globalThis : window);
