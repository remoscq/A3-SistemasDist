import { normalizeVariables, TOTAL_AGE, TOTAL_RACE, selectRecords, previousObservation, formatNumber, formatRaw, recordsToCsv, consultedAt } from './data.js';
import { node, svgNode, setOptions } from './dom.js';
import { renderLineChart } from './chart.js';
import { initGuanambi } from './guanambi.js';

const $ = id => document.getElementById(id);
const elements = Object.fromEntries(['period', 'age', 'race', 'export', 'reset', 'feedback', 'dashboard', 'error-panel', 'empty-panel'].map(id => [id, $(id)]));
let model = null;
let loading = false;
let currentRows = [];
let failedRefresh = false;

function metric(id, value, unit) {
  const target = $(id);
  target.replaceChildren(document.createTextNode(value));
  if (value !== '—') target.append(node('span', 'unit', unit));
}


/** Anos entre o primeiro e o último da série sem valor numérico, ex.: "2020 e 2021". */
function gapYears(records) {
  if (!records.length) return [];
  const withValue = new Set(records.filter(record => record.rate !== null).map(record => Number(record.year)));
  const gaps = [];
  for (let year = Number(records[0].year) + 1; year < Number(records.at(-1).year); year++) {
    if (!withValue.has(year)) gaps.push(String(year));
  }
  return gaps;
}

function renderChart(records) {
  renderLineChart($('chart'), records.map(record => ({ year: record.year, value: record.rate })), {
    max: 100,
    ticks: [0, 25, 50, 75, 100],
    axisFormat: value => `${value}`,
    valueFormat: value => `${formatNumber(value)}%`,
    title: 'Evolução da taxa de escolarização na Bahia',
    scaleDescription: 'Escala de zero a cem por cento.',
    emptyMessage: 'Não há valores numéricos para desenhar o gráfico deste recorte.'
  });
}

function renderBreakdown(year, raceId, ageId) {
  const fragment = document.createDocumentFragment();
  for (const [id, label] of model.ages) {
    if (id === TOTAL_AGE) continue;
    const record = model.records.find(row => row.year === year && row.raceId === raceId && row.ageId === id);
    const button = node('button', 'breakdown-item');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(id === ageId));
    const value = record ? formatRaw(record.rate, record.rateRaw) : '—';
    button.setAttribute('aria-label', `${label}: ${value}${record?.rate !== null && record ? '%' : ''}. Filtrar por este grupo.`);
    button.append(node('span', 'breakdown-label', label));
    const track = node('span', 'bar-track');
    const bar = svgNode('svg', { viewBox: '0 0 100 6', preserveAspectRatio: 'none', class: 'bar-svg', 'aria-hidden': 'true' });
    bar.append(svgNode('rect', { x: 0, y: 0, width: Math.max(0, Math.min(100, record?.rate ?? 0)), height: 6, rx: 3, class: 'bar-fill' }));
    track.append(bar);
    button.append(track, node('span', 'breakdown-value', `${value}${record && record.rate !== null ? '%' : ''}`));
    button.addEventListener('click', () => { elements.age.value = id; render(); });
    fragment.append(button);
  }
  if (!fragment.childNodes.length) fragment.append(node('p', 'chart-placeholder', 'Sem recortes por idade disponíveis.'));
  $('breakdown').replaceChildren(fragment);
}

function renderTable(records, year) {
  const fragment = document.createDocumentFragment();
  for (const record of [...records].reverse()) {
    const tr = node('tr', record.year === year ? 'latest-row' : '');
    const periodCell = node('td');
    const period = node('span', 'table-period', record.year);
    if (record.year === year) period.append(node('span', 'latest-label', 'selecionado'));
    periodCell.append(period);
    tr.append(periodCell, node('td', 'numeric rate-cell', formatRaw(record.rate, record.rateRaw)), node('td', 'numeric', formatRaw(record.cv, record.cvRaw)));
    fragment.append(tr);
  }
  if (!records.length) {
    const row = node('tr');
    const cell = node('td', '', 'Nenhum registro para este recorte.');
    cell.colSpan = 3;
    row.append(cell);
    fragment.append(row);
  }
  $('table-body').replaceChildren(fragment);
  $('row-count').textContent = `${records.length} ${records.length === 1 ? 'ano' : 'anos'}`;
}

function render() {
  if (!model) return;
  const year = elements.period.value, ageId = elements.age.value, raceId = elements.race.value;
  const ageName = model.ages.find(([id]) => id === ageId)?.[1] ?? '';
  const raceName = model.races.find(([id]) => id === raceId)?.[1] ?? '';
  const records = selectRecords(model, ageId, raceId, year);
  currentRows = records;
  const current = records.find(record => record.year === year);
  const previous = previousObservation(records, year);
  metric('rate-value', formatNumber(current?.rate), '%');
  const change = current?.rate !== null && current?.rate !== undefined && previous ? current.rate - previous.rate : null;
  $('rate-change').textContent = change === null ? '' : `${formatNumber(change, true)} p.p. desde ${previous.year}`;
  const ageText = ageId === TOTAL_AGE ? 'Todas as idades' : ageName;
  const raceText = raceId === TOTAL_RACE ? 'todas as cores ou raças' : `cor ou raça ${raceName.toLowerCase()}`;
  $('rate-context').textContent = `${ageText}, ${raceText}, em ${year}.`;
  $('chart-period').textContent = records.length ? `${records[0].year}–${year}` : year;
  $('breakdown-year').textContent = year;
  const gaps = gapYears(records);
  $('chart-gaps').hidden = !gaps.length;
  $('chart-gaps').textContent = gaps.length ? `Sem dados para ${new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(gaps)}.` : '';
  renderChart(records);
  renderBreakdown(year, raceId, ageId);
  renderTable(records, year);
  elements.export.disabled = loading || !records.length;
  elements.feedback.dataset.state = failedRefresh ? 'error' : 'success';
  elements.feedback.textContent = failedRefresh
    ? 'Não foi possível atualizar. Mostrando os dados anteriores.'
    : current?.rate === null || !current ? `O IBGE não publicou valor para esse recorte em ${year}.` : '';
}

async function load() {
  if (loading) return;
  loading = true;
  failedRefresh = false;
  elements.export.disabled = true;
  for (const id of ['period', 'age', 'race', 'reset']) elements[id].disabled = true;
  $('retry').disabled = true;
  $('retry').setAttribute('aria-busy', 'true');
  $('retry').textContent = 'Carregando…';
  elements['error-panel'].hidden = true;
  elements['empty-panel'].hidden = true;
  elements.dashboard.hidden = false;
  elements.dashboard.setAttribute('aria-busy', 'true');
  elements.feedback.dataset.state = 'loading';
  elements.feedback.textContent = 'Carregando dados do IBGE…';
  try {
    const response = await fetch('/api/indicadores', { cache: 'no-cache', signal: AbortSignal.timeout(27000) });
    if (!response.ok) throw new Error('O IBGE não respondeu. Tente novamente em alguns instantes.');
    const payload = await response.json();
    const nextModel = normalizeVariables(payload.variables);
    if (!nextModel.records.length) {
      model = null;
      currentRows = [];
      elements.dashboard.hidden = true;
      elements['empty-panel'].hidden = false;
      elements.feedback.textContent = '';
      elements.feedback.dataset.state = 'success';
      return;
    }
    model = nextModel;
    const latestYear = model.years.at(-1);
    setOptions(elements.period, [...model.years].reverse().map(year => [year, year === latestYear ? `${year} · mais recente` : year]), elements.period.value || latestYear);
    setOptions(elements.age, model.ages.map(([id, name]) => [id, id === TOTAL_AGE ? 'Todas as idades' : name]), elements.age.value || TOTAL_AGE);
    setOptions(elements.race, model.races.map(([id, name]) => [id, id === TOTAL_RACE ? 'Todas as cores ou raças' : name]), elements.race.value || TOTAL_RACE);
    $('timestamp').textContent = consultedAt(payload.fetchedAt);
  } catch (error) {
    if (!model) {
      elements.dashboard.hidden = true;
      elements['error-panel'].hidden = false;
      $('error-message').textContent = error.name === 'TimeoutError' ? 'O IBGE demorou demais para responder. Tente novamente em alguns instantes.' : error.message;
    } else {
      failedRefresh = true;
    }
    elements.feedback.dataset.state = 'error';
    elements.feedback.textContent = '';
  } finally {
    loading = false;
    $('retry').disabled = false;
    $('retry').removeAttribute('aria-busy');
    $('retry').textContent = 'Tentar novamente';
    elements.dashboard.setAttribute('aria-busy', 'false');
    for (const id of ['period', 'age', 'race', 'reset']) elements[id].disabled = !model;
    if (model) render();
  }
}

$('filters').addEventListener('submit', event => event.preventDefault());
$('filters').addEventListener('change', render);
$('filters').addEventListener('reset', event => {
  event.preventDefault();
  if (!model) return;
  elements.period.value = model.years.at(-1);
  elements.age.value = model.ages.some(([id]) => id === TOTAL_AGE) ? TOTAL_AGE : model.ages[0][0];
  elements.race.value = model.races.some(([id]) => id === TOTAL_RACE) ? TOTAL_RACE : model.races[0][0];
  render();
});
$('retry').addEventListener('click', load);
elements.export.addEventListener('click', () => {
  if (!currentRows.length) return;
  const blob = new Blob([recordsToCsv([...currentRows].reverse())], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = node('a');
  link.href = url;
  link.download = `bahia-educacao-${elements.period.value}-${elements.age.value}-${elements.race.value}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

let chartWidth = 0;
new ResizeObserver(entries => {
  const width = Math.round(entries[0].contentRect.width);
  if (model && !elements.dashboard.hidden && width > 0 && width !== chartWidth) {
    chartWidth = width;
    renderChart(currentRows);
  }
}).observe($('chart'));

load();
initGuanambi();
