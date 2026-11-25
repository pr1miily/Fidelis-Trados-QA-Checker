// The screenshots and GIF demos of the user guide. Each starts from a fresh app in demo mode (capture.mjs).
// Targets are found by their visible text, so a renamed button fails loudly here instead of leaving an
// outdated picture in the guide. `page` API: see capture.mjs.

const MAIN = { selector: 'main' };
const DIALOG = { selector: '[role=dialog]' };
const INSPECTOR = { selector: '.inspector' };
/** Text in any element (labels, values, headings), not only buttons. */
const T = (text, selector = 'div, span, p, dd, dt, td, th, strong, li, h2, h3, h4, label, button, a') => ({ text, selector });

/** Translation screen with the finding of segment 9 (ten findings, a placeholder missing) selected and its details open. */
async function openFinding(p, issue = 'Missing placeholder', search = '') {
  await p.nav('Translation');
  await p.waitFor({ selector: '[role=row]' });
  await p.wait(1500);
  if (search) {
    await p.click({ selector: 'input', text: 'Search source, translation, issue or file' }, { pause: 200 });
    await p.type(search);
    await p.wait(1000);
  }
  const index = await p.eval((text) => [...document.querySelectorAll('[role=row]')].filter((r) => r.checkVisibility()).findIndex((r) => r.textContent.includes(text)), issue);
  if (index < 0) throw new Error(`No row with "${issue}"`);
  await p.click({ selector: '[role=row]', nth: index });
  await p.click('Show details', { pause: 1200 });
  await p.waitFor(INSPECTOR);
}

/** A settings switch, found by the text of its label. */
async function setSwitch(p, label, on = true) {
  const result = await p.eval((text, want) => {
    const labelEl = [...document.querySelectorAll('body *')].find((e) => e.checkVisibility() && e.childElementCount === 0 && e.textContent.trim() === text);
    if (!labelEl) return 'label not found';
    let box = labelEl;
    while (box && !box.querySelector('[role=switch], input[type=checkbox]')) box = box.parentElement;
    const sw = box?.querySelector('[role=switch], input[type=checkbox]');
    if (!sw) return 'switch not found';
    if (((sw.getAttribute('aria-checked') ?? String(sw.checked)) === 'true') !== want) sw.click();
    return 'ok';
  }, label, on);
  if (result !== 'ok') throw new Error(`${label}: ${result}`);
  await p.wait(500);
}

export const SHOTS = [
  // ---------- Start here / Getting started ----------
  {
    name: 'dashboard-annotated',
    async run(p) {
      await p.annotate([
        { n: 1, target: { selector: 'nav[aria-label="Main"]' }, pad: 0 },
        { n: 2, target: 'Storefront_Web_Q4en-USfr-FR' },
        { n: 3, target: 'Search screens, files and actions…' },
        { n: 4, target: 'Run QA Check' },
        { n: 5, target: T('Latest results') },
        { n: 6, target: { selector: 'footer, [class*="statusbar"], [class*="status-bar"]' }, pad: 0 },
      ]);
      await p.shot('dashboard-annotated');
    },
  },
  {
    name: 'select-project',
    async run(p) {
      await p.key('o', { ctrl: true, pause: 1200 });
      await p.waitFor(DIALOG);
      await p.shot('select-project', { clip: DIALOG, pad: 16 });
    },
  },
  {
    name: 'command-palette',
    async run(p) {
      await p.key('k', { ctrl: true, pause: 800 });
      await p.type('history');
      await p.wait(600);
      await p.shot('command-palette', { clip: DIALOG, pad: 16 });
    },
  },
  {
    name: 'shortcuts',
    async run(p) {
      await p.key('?', { pause: 1000 });
      await p.waitFor(DIALOG);
      await p.shot('shortcuts', { clip: DIALOG, pad: 16 });
    },
  },
  {
    name: 'projects-annotated',
    async run(p) {
      await p.nav('Projects');
      await p.annotate([
        { n: 1, target: T('Storefront_Web_Q4CurrentD:', 'div, li, button, a') },
        { n: 2, target: T('Translation memory', 'dt, div, span') },
        { n: 3, target: T('Termbase', 'dt, div, span') },
        { n: 4, target: 'Run QA Check' },
      ]);
      await p.shot('projects-annotated');
    },
  },
  {
    name: 'project-files',
    async run(p) {
      await p.nav('Projects');
      await p.scrollTo(T('Files', 'h2, h3'));
      await p.wait(600);
      await p.click({ selector: 'tr input[type=checkbox], tr [role=checkbox], [role=row] input[type=checkbox]', nth: 1 }, { pause: 300 });
      await p.click({ selector: 'tr input[type=checkbox], tr [role=checkbox], [role=row] input[type=checkbox]', nth: 2 }, { pause: 600 });
      await p.annotate([
        { n: 1, target: 'All files' },
        { n: 2, target: 'Recently updated' },
        { n: 3, target: T('QA status', 'th, [role=columnheader], div') },
        { n: 4, target: 'Run QA on' },
      ]);
      await p.shot('project-files', { clip: { selector: 'main' } });
    },
  },
  {
    name: 'settings',
    async run(p) {
      await p.nav('Settings');
      await p.shot('settings', { clip: MAIN });
    },
  },
  {
    name: 'settings-lookups',
    async run(p) {
      await p.nav('Settings');
      await p.click('Results & review', { pause: 800 });
      await p.annotate([
        { n: 1, target: T('Translation memory lookup', 'div, label, span, strong') },
        { n: 2, target: T('Termbase lookup', 'div, label, span, strong') },
      ]);
      await p.shot('settings-lookups', { clip: MAIN });
    },
  },

  // ---------- Quality assurance ----------
  {
    name: 'qa-config-annotated',
    async run(p) {
      await p.nav('QA Configuration');
      await p.annotate([
        { n: 1, target: 'Load Profile' },
        { n: 2, target: 'Save Profile' },
        { n: 3, target: T('Spacing', 'h2, h3, h4, strong, div') },
        { n: 4, target: T('Scope', 'h2, h3, h4, strong, div') },
      ]);
      await p.shot('qa-config-annotated');
    },
  },
  {
    name: 'qa-run-start',
    async run(p) {
      await p.nav('QA Run');
      await p.annotate([
        { n: 1, target: 'Run QA Check' },
        { n: 2, target: 'See the risks' },
        { n: 3, target: 'Project files' },
      ]);
      await p.shot('qa-run-start', { clip: MAIN });
    },
  },
  {
    name: 'run-qa',
    async run(p) {
      await p.nav('QA Run');
      await p.gifStart('run-qa');
      await p.frame(1400);
      await p.clickShown('Run QA Check', { after: 900 });
      for (let i = 0; i < 9; i++) {
        await p.wait(1300);
        await p.frame(700);
      }
      await p.waitFor('View results', 30000);
      await p.frame(1600);
      await p.annotate([{ n: 1, target: 'View results' }, { n: 2, target: 'Create report' }]);
      await p.shot('qa-run-complete', { clip: MAIN });
      await p.clickShown('View results', { after: 2400, pause: 1500 });
      await p.gifEnd();
    },
  },
  {
    name: 'qa-results-annotated',
    async run(p) {
      await p.nav('QA Results');
      await p.annotate([
        { n: 1, target: T('Files checked', 'div') },
        { n: 2, target: { selector: '[role=radiogroup]' } },
        { n: 3, target: 'Search source, translation, issue or file' },
        { n: 4, target: 'Filters' },
        { n: 5, target: 'Translation context' },
        { n: 6, target: 'Export' },
      ]);
      await p.shot('qa-results-annotated');
    },
  },
  {
    name: 'filters',
    async run(p) {
      await p.nav('QA Results');
      await p.gifStart('filters', { clip: MAIN });
      await p.frame(1200);
      await p.clickShown({ selector: '[role=radio]', text: 'Open196' }, { after: 1100 });
      await p.clickShown({ selector: 'button', text: 'SeverityAll' }, { after: 900 });
      await p.clickShown({ selector: '[role=option], [role=menuitemcheckbox], [role=menuitemradio], [role=checkbox], label, button', text: 'Error' }, { after: 900 });
      await p.key('Escape', { pause: 500 });
      await p.frame(1100);
      await p.clickShown({ selector: 'button', text: 'CategoryAll' }, { after: 900 });
      await p.clickShown({ selector: '[role=option], [role=menuitemcheckbox], [role=menuitemradio], [role=checkbox], label, button', text: 'Numbers' }, { after: 900 });
      await p.key('Escape', { pause: 500 });
      await p.frame(1800);
      await p.clickShown('Filters', { after: 2200 });
      await p.gifEnd();
    },
  },
  {
    name: 'filters-menu',
    async run(p) {
      await p.nav('QA Results');
      await p.click('Filters', { pause: 900 });
      await p.shot('filters-menu', { clip: { selector: '.filter-menu' }, pad: 14 });
    },
  },
  {
    name: 'translation-annotated',
    async run(p) {
      await openFinding(p);
      await p.annotate([
        { n: 1, target: 'All segments' },
        { n: 2, target: { selector: '[role=radiogroup]' } },
        { n: 3, target: { selector: '[role=grid]' }, pad: 0 },
        { n: 4, target: INSPECTOR, pad: 0 },
      ]);
      await p.shot('translation-annotated');
    },
  },
  {
    name: 'finding-details',
    async run(p) {
      await openFinding(p);
      await p.shot('finding-details', { clip: INSPECTOR });
    },
  },
  {
    name: 'review-actions',
    async run(p) {
      await openFinding(p, 'Missing end punctuation');
      await p.annotate([
        { n: 1, target: { selector: '.inspector button', text: 'Mark as Reviewed' } },
        { n: 2, target: { selector: '.inspector button', text: 'Ignore' } },
        { n: 3, target: { selector: '.inspector button', text: 'Ignore Rules' } },
        { n: 4, target: { selector: '.inspector button', text: 'Edit translation' } },
        { n: 5, target: { selector: '.inspector button', text: 'Open in Trados Editor' } },
      ]);
      await p.shot('review-actions', { clip: INSPECTOR });
    },
  },
  {
    name: 'review-finding',
    async run(p) {
      await p.nav('Translation');
      await p.wait(1500);
      await p.gifStart('review-finding', { clip: MAIN });
      await p.frame(1200);
      await p.clickShown({ selector: '[role=row]', text: undefined, nth: 3 }, { after: 900 });
      await p.clickShown('Show details', { after: 1600, pause: 1000 });
      await p.clickShown({ selector: '.inspector button', text: 'Mark as Reviewed' }, { after: 1600 });
      await p.clickShown({ selector: '.inspector button', text: 'Ignore' }, { after: 1800 });
      await p.gifEnd();
    },
  },
  {
    name: 'why-flagged',
    async run(p) {
      await openFinding(p);
      await p.scrollTo(T('Why it was flagged', '.inspector *'));
      await p.wait(500);
      await p.annotate([
        { n: 1, target: T('Why it was flagged', '.inspector *') },
        { n: 2, target: { selector: '.inspector button', text: 'Mark as false positive' } },
        { n: 3, target: T('Suggested correction', '.inspector *') },
      ]);
      await p.shot('why-flagged', { clip: INSPECTOR });
    },
  },
  {
    name: 'false-positive',
    async run(p) {
      await openFinding(p);
      await p.click({ selector: '.inspector button', text: 'Mark as false positive' }, { pause: 900 });
      await p.shot('false-positive', { clip: INSPECTOR });
    },
  },
  {
    name: 'ignore-rules',
    async run(p) {
      await openFinding(p);
      await p.click({ selector: '.inspector button', text: 'Ignore Rules' }, { pause: 900 });
      await p.shot('ignore-rules', { clip: INSPECTOR });
    },
  },
  {
    name: 'edit-translation',
    async run(p) {
      await openFinding(p, 'Number format not localized');
      await p.click({ selector: '.inspector button', text: 'Edit translation' }, { pause: 1200 });
      await p.scrollTo(T('Translation (fr-FR)', '.inspector *'));
      await p.shot('edit-translation', { clip: INSPECTOR });
    },
  },
  {
    name: 'finding-history',
    async run(p) {
      await openFinding(p, 'Number format not localized');
      await p.eval(() => [...document.querySelectorAll('.inspector button, .inspector summary')].find((e) => e.checkVisibility() && e.textContent.trim() === 'QA history of this finding').click());
      await p.wait(1500);
      await p.scrollTo(T('QA history of this finding', '.inspector *'));
      await p.wait(500);
      await p.shot('finding-history', { clip: INSPECTOR });
    },
  },

  // ---------- Terminology and consistency ----------
  {
    name: 'resource-panels',
    async run(p) {
      await p.nav('Settings');
      await p.click('Results & review', { pause: 600 });
      await setSwitch(p, 'Translation memory lookup');
      await setSwitch(p, 'Termbase lookup');
      await openFinding(p, 'Termbase term not used', 'Termbase term not used');
      await p.wait(4000);
      await p.eval(() => [document.scrollingElement, ...document.querySelectorAll('main, main *')].forEach((e) => { if (e.scrollTop) e.scrollTop = 0; }));
      await p.wait(600);
      await p.shot('resource-panels', { clip: MAIN });
    },
  },
  {
    name: 'terminology-findings',
    async run(p) {
      await p.nav('QA Results');
      await p.click({ selector: 'button', text: 'CategoryAll' }, { pause: 700 });
      await p.click({ selector: '[role=option], [role=menuitemcheckbox], [role=menuitemradio], [role=checkbox], label, button', text: 'Terminology' }, { pause: 700 });
      await p.key('Escape', { pause: 700 });
      await p.shot('terminology-findings', { clip: MAIN });
    },
  },
  {
    name: 'consistency-findings',
    async run(p) {
      await p.nav('QA Results');
      await p.click({ selector: 'button', text: 'CategoryAll' }, { pause: 700 });
      await p.click({ selector: '[role=option], [role=menuitemcheckbox], [role=menuitemradio], [role=checkbox], label, button', text: 'Consistency' }, { pause: 700 });
      await p.key('Escape', { pause: 700 });
      await p.shot('consistency-findings', { clip: MAIN });
    },
  },
  {
    name: 'qa-config-terms',
    async run(p) {
      await p.nav('QA Configuration');
      await p.scrollTo(T('Terminology', 'h2, h3, h4, strong'));
      await p.wait(600);
      await p.shot('qa-config-terms', { clip: MAIN });
    },
  },
  {
    name: 'translation-context',
    async run(p) {
      await p.nav('Settings');
      await p.click('Results & review', { pause: 600 });
      await setSwitch(p, 'Translation memory lookup');
      await setSwitch(p, 'Termbase lookup');
      await openFinding(p, 'Termbase term not used', 'Termbase term not used');
      await p.gifStart('translation-context');
      await p.frame(1000);
      await p.clickShown('Translation context', { after: 1600, pause: 1200 });
      for (const tab of ['Segments', 'TM & terms', 'Details', 'QA findings', 'AI']) {
        await p.clickShown({ selector: '[role=dialog] button, [role=dialog] [role=tab]', text: tab }, { after: 1700, pause: 900 });
      }
      await p.gifEnd();
    },
  },
  {
    name: 'translation-context-segments',
    async run(p) {
      await openFinding(p);
      await p.click('Translation context', { pause: 1400 });
      await p.annotate([{ n: 1, target: { selector: '[role=dialog] [role=radiogroup], [role=dialog] [role=tablist]' } }, { n: 2, target: { selector: '[role=dialog] [aria-label*="revious" i], [role=dialog] button[title*="revious" i]' } }]);
      await p.shot('translation-context-segments', { clip: DIALOG, pad: 8 });
    },
  },

  // ---------- History, analytics, risk, readiness ----------
  {
    name: 'history-annotated',
    async run(p) {
      await p.nav('QA History');
      await p.wait(1200);
      await p.annotate([
        { n: 1, target: T('Compare', 'div, span, label') },
        { n: 2, target: T('New', 'button, div') },
        { n: 3, target: T('Resolved', 'button, div') },
        { n: 4, target: T('Findings', '[role=tab], button') },
      ]);
      await p.shot('history-annotated');
    },
  },
  {
    name: 'history',
    async run(p) {
      await p.nav('QA History');
      await p.wait(1200);
      await p.gifStart('history', { clip: MAIN });
      await p.frame(1600);
      await p.clickShown({ selector: 'button', text: 'Resolved' }, { after: 1600 });
      await p.clickShown({ selector: 'button', text: 'Recurring' }, { after: 1600 });
      await p.clickShown({ selector: '[role=tab], button', text: 'Files' }, { after: 1900 });
      await p.clickShown({ selector: '[role=tab], button', text: 'Runs' }, { after: 2200 });
      await p.gifEnd();
    },
  },
  {
    name: 'analytics-annotated',
    async run(p) {
      await p.nav('Analytics');
      await p.wait(1500);
      await p.annotate([
        { n: 1, target: { selector: 'button', text: 'Run' } },
        { n: 2, target: T('Per 1,000 segments', 'div') },
        { n: 3, target: T('Without findings', 'div') },
        { n: 4, target: { selector: '[role=radiogroup]', text: 'Overview' } },
        { n: 5, target: 'Export' },
      ]);
      await p.shot('analytics-annotated');
    },
  },
  {
    name: 'analytics',
    async run(p) {
      await p.nav('Analytics');
      await p.wait(1500);
      await p.gifStart('analytics', { clip: MAIN });
      await p.frame(1600);
      for (const tab of ['Trends', 'Breakdown', 'Resolution', 'Hotspots']) {
        await p.clickShown({ selector: '[role=tab], button', text: tab }, { after: 2000, pause: 900 });
      }
      await p.gifEnd();
    },
  },
  {
    name: 'analytics-trends',
    async run(p) {
      await p.nav('Analytics');
      await p.wait(1200);
      await p.click({ selector: '[role=tab], button', text: 'Trends' }, { pause: 1200 });
      await p.shot('analytics-trends', { clip: MAIN });
    },
  },
  {
    name: 'risk',
    async run(p) {
      await p.nav('Analytics');
      await p.wait(1200);
      await p.click({ selector: '[role=tab], button', text: 'Risk' }, { pause: 1500 });
      await p.annotate([
        { n: 1, target: T('Project risk', 'div, h2, h3') },
        { n: 2, target: T('Latest delivery', 'div, h2, h3') },
      ]);
      await p.shot('risk', { clip: MAIN });
    },
  },
  {
    name: 'risk-file',
    async run(p) {
      await p.nav('Analytics');
      await p.wait(1200);
      await p.click({ selector: '[role=tab], button', text: 'Risk' }, { pause: 1500 });
      await p.click({ selector: 'button, summary', text: 'Critical riskhomepage.sdlxliff' }, { pause: 1200 });
      await p.scrollTo({ selector: 'button, summary', text: 'Critical riskhomepage.sdlxliff' });
      await p.wait(600);
      await p.shot('risk-file', { clip: MAIN });
    },
  },
  {
    name: 'readiness-annotated',
    async run(p) {
      await p.nav('Analytics');
      await p.wait(1200);
      await p.click({ selector: '[role=tab], button', text: 'Readiness' }, { pause: 2000 });
      await p.annotate([
        { n: 1, target: T('Not evaluated', 'div, span, strong') },
        { n: 2, target: 'Reassess' },
        { n: 3, target: 'Report' },
        { n: 4, target: T('Blocking the delivery (1)', 'div, h3, h4, span, button') },
        { n: 5, target: T('Reviewer', 'label, div, span') },
      ]);
      await p.shot('readiness-annotated', { clip: MAIN });
    },
  },
  {
    name: 'readiness',
    async run(p) {
      await p.nav('Analytics');
      await p.wait(1200);
      await p.click({ selector: '[role=tab], button', text: 'Readiness' }, { pause: 2000 });
      await p.gifStart('readiness', { clip: MAIN });
      await p.frame(1600);
      await p.clickShown({ selector: 'button', text: 'Open errors' }, { after: 2000, pause: 900 });
      await p.clickShown({ selector: 'button, [role=tab]', text: 'Files' }, { after: 1800, pause: 900 });
      await p.clickShown({ selector: '[role=row], button', text: 'homepage.sdlxliff' }, { after: 2000, pause: 900 });
      await p.clickShown({ selector: 'button, [role=tab]', text: 'Reviews' }, { after: 2000, pause: 900 });
      await p.gifEnd();
    },
  },
  {
    name: 'readiness-gates',
    async run(p) {
      await p.nav('Analytics');
      await p.wait(1200);
      await p.click({ selector: '[role=tab], button', text: 'Readiness' }, { pause: 2000 });
      await p.click('Configure gates', { pause: 1200 });
      await p.shot('readiness-gates', { clip: MAIN });
    },
  },

  // ---------- Reports, AI ----------
  {
    name: 'reports-annotated',
    async run(p) {
      await p.nav('Reports');
      await p.annotate([
        { n: 1, target: { selector: 'button, [role=radio]', text: 'Excel' } },
        { n: 2, target: { selector: 'select, button, [role=combobox]', text: 'Storefront_Web_Q4 · Run #3' } },
        { n: 3, target: { selector: '[role=radiogroup]', text: 'All except ignored' } },
        { n: 4, target: { selector: 'label', text: 'Summary and statistics' } },
        { n: 5, target: 'Generate Excel report' },
      ]);
      await p.shot('reports-annotated');
    },
  },
  {
    name: 'ai-settings',
    async run(p) {
      await p.nav('AI Settings');
      await p.scrollTo(T('AI assistance', 'h2, h3, h4, strong'));
      await p.wait(600);
      await p.annotate([
        { n: 1, target: { selector: 'main [role=switch], main input[type=checkbox]', nth: 0 } },
        { n: 2, target: { selector: 'select, button, [role=combobox]', text: 'Anthropic (default)' } },
        { n: 3, target: { selector: 'input', text: 'sk-ant' } },
        { n: 4, target: 'Test connection' },
      ]);
      await p.shot('ai-settings', { clip: MAIN });
    },
  },
];
