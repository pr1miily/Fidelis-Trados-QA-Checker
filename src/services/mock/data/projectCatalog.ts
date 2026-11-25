import type { ConfirmationStatistics, ProjectFile, TradosProject } from '../../../models';
import { hashString } from '../../../lib/ids';
import { createRng } from '../rng';

interface FileSpec {
  name: string;
  words: number;
  segments: number;
}

export interface ProjectSpec {
  id: string;
  name: string;
  folder: string;
  source: string;
  targets: string[];
  customer: string;
  createdDaysAgo: number;
  dueInDays?: number;
  tms: string[];
  tbs: string[];
  /** Files per target language. */
  files: Record<string, FileSpec[]>;
  /** For the seeded recent-projects list. */
  openedHoursAgo: number;
}

const ROOT = 'D:\\Localization\\Studio 2024\\Projects';

const f = (name: string, words: number, segments: number): FileSpec => ({ name, words, segments });

const CAMPAIGN_FILES = (lang: string) => [
  f(`bf26-landing-page.html.sdlxliff`, 1288, 117),
  f(`bf26-email-teaser.html.sdlxliff`, 642, 58),
  f(`bf26-push-and-sms_${lang}.xlsx.sdlxliff`, 311, 66),
  f(`bf26-banners_${lang}.xlsx.sdlxliff`, 274, 72),
];

/** Fictional projects modelled on real Trados Studio 2024 project structures. */
export const PROJECT_SPECS: ProjectSpec[] = [
  {
    id: 'prj-storefront-q4',
    name: 'Storefront_Web_Q4',
    folder: `${ROOT}\\Storefront_Web_Q4`,
    source: 'en-US',
    targets: ['fr-FR'],
    customer: 'Northwind Retail',
    createdDaysAgo: 9,
    dueInDays: 2,
    tms: ['NWR_Retail_en-US_fr-FR.sdltm'],
    tbs: ['NWR_Retail_Terminology.sdltb'],
    openedHoursAgo: 0.5,
    files: {
      'fr-FR': [
        f('homepage.sdlxliff', 1842, 186),
        f('product.sdlxliff', 3415, 298),
        f('checkout.sdlxliff', 1206, 134),
        f('cart.sdlxliff', 684, 92),
        f('account-settings.sdlxliff', 1377, 158),
        f('order-tracking.sdlxliff', 946, 104),
        f('returns-and-refunds.sdlxliff', 2118, 167),
        f('payment-errors.sdlxliff', 512, 71),
        f('promo-banners.sdlxliff', 398, 64),
        f('email-notifications.sdlxliff', 2734, 211),
        f('help-center-faq.sdlxliff', 3962, 274),
        f('seller-onboarding.sdlxliff', 1588, 143),
        f('legal-terms-of-use.sdlxliff', 4206, 192),
        f('push-notifications.sdlxliff', 322, 58),
        f('size-guide.sdlxliff', 604, 61),
        f('reviews-and-ratings.sdlxliff', 455, 57),
        f('loyalty-program.sdlxliff', 1129, 102),
        f('NWR#en-US_fr-FR#Gift card terms_fr#task-1000101.xlsx.sdlxliff', 412, 31),
        f('NWR#en-US_fr-FR#Autumn sale banners_fr#task-1000102.xlsx.sdlxliff', 74, 12),
        f('NWR#en-US_fr-FR#Store opening hours_fr#task-1000103.xlsx.sdlxliff', 63, 9),
      ],
    },
  },
  {
    id: 'prj-campaign-bf26',
    name: 'Campaign_BlackFriday_26',
    folder: `${ROOT}\\Campaign_BlackFriday_26`,
    source: 'en-US',
    targets: ['fr-FR', 'de-DE'],
    customer: 'Northwind Retail',
    createdDaysAgo: 3,
    dueInDays: 5,
    tms: ['NWR_Marketing_en-US_fr-FR.sdltm', 'NWR_Marketing_en-US_de-DE.sdltm'],
    tbs: ['NWR_Retail_Terminology.sdltb'],
    openedHoursAgo: 22,
    files: { 'fr-FR': CAMPAIGN_FILES('fr'), 'de-DE': CAMPAIGN_FILES('de') },
  },
  {
    id: 'prj-ph-helpcenter',
    name: 'PH_HelpCenter_0915',
    folder: `${ROOT}\\PH_HelpCenter_0915`,
    source: 'en-US',
    targets: ['fil-PH'],
    customer: 'Northwind Retail',
    createdDaysAgo: 18,
    tms: ['NWR_Retail_en-US_fil-PH.sdltm'],
    tbs: ['NWR_TB_en-US_fil-PH.sdltb'],
    openedHoursAgo: 49,
    files: {
      'fil-PH': [
        f('NWR#en-US_fil-PH#Store locator page_fil#task-1000201.xlsx.sdlxliff', 61, 7),
        f('NWR#en-US_fil-PH#Newsletter sign-up copy_fil#task-1000202.xlsx.sdlxliff', 12, 2),
        f('NWR#en-US_fil-PH#Shipping fee note_fil#task-1000203.xlsx.sdlxliff', 21, 3),
        f('NWR#en-US_fil-PH#Mobile app release notes 2.4_fil#task-1000204.xlsx.sdlxliff', 26, 2),
        f('NWR#en-US_fil-PH#Mobile app release notes 2.5_fil#task-1000205.xlsx.sdlxliff', 31, 2),
        f('NWR#en-US_fil-PH#Mobile app release notes 2.6_fil#task-1000206.xlsx.sdlxliff', 47, 3),
        f('NWR#en-US_fil-PH#Weekend deal titles_fil#task-1000207.xlsx.sdlxliff', 6, 1),
        f('NWR#en-US_fil-PH#Footer link labels_fil#task-1000208.xlsx.sdlxliff', 33, 3),
        f('NWR#en-US_fil-PH#Help center FAQ_fil#task-1000209.xlsx.sdlxliff', 118, 13),
        f('NWR#en-US_fil-PH#Birthday coupon note_fil#task-1000210.xlsx.sdlxliff', 19, 4),
        f('NWR#en-US_fil-PH#Accessibility statement_fil#task-1000211.xlsx.sdlxliff', 141, 9),
        f('NWR#en-US_fil-PH#Password reset email_fil#task-1000212.xlsx.sdlxliff', 15, 2),
        f('NWR#en-US_fil-PH#Warranty terms v1_fil#task-1000213.xlsx.sdlxliff', 487, 33),
        f('NWR#en-US_fil-PH#Warranty terms v2_fil#task-1000214.xlsx.sdlxliff', 502, 35),
        f('NWR#en-US_fil-PH#Wishlist tips_fil#task-1000215.xlsx.sdlxliff', 352, 38),
        f('NWR#en-US_fil-PH#Holiday delivery page_fil#task-1000216.xlsx.sdlxliff', 296, 31),
      ],
    },
  },
  {
    id: 'prj-seller-center-32',
    name: 'SellerCenter_Release_3.2',
    folder: `${ROOT}\\SellerCenter_Release_3.2`,
    source: 'en-US',
    targets: ['de-DE'],
    customer: 'Northwind Retail',
    createdDaysAgo: 12,
    dueInDays: 8,
    tms: ['NWR_SellerCenter_en-US_de-DE.sdltm'],
    tbs: ['NWR_Retail_Terminology.sdltb'],
    openedHoursAgo: 98,
    files: {
      'de-DE': [
        f('dashboard.json.sdlxliff', 1240, 168),
        f('listings.json.sdlxliff', 2215, 241),
        f('orders.json.sdlxliff', 1876, 205),
        f('inventory.json.sdlxliff', 964, 122),
        f('payouts.json.sdlxliff', 1102, 118),
        f('shipping-settings.json.sdlxliff', 1488, 151),
        f('returns.json.sdlxliff', 873, 97),
        f('messages.json.sdlxliff', 642, 83),
        f('analytics.json.sdlxliff', 1311, 139),
        f('account-verification.json.sdlxliff', 1694, 160),
        f('notifications.json.sdlxliff', 598, 88),
        f('help-tooltips.json.sdlxliff', 2047, 233),
        f('errors.json.sdlxliff', 731, 109),
        f('onboarding-wizard.json.sdlxliff', 1529, 147),
      ],
    },
  },
  {
    id: 'prj-mobile-v5',
    name: 'MobileApp_Strings_v5',
    folder: `${ROOT}\\MobileApp_Strings_v5`,
    source: 'en-US',
    targets: ['ja-JP'],
    customer: 'Northwind Retail',
    createdDaysAgo: 16,
    tms: ['NWR_Mobile_en-US_ja-JP.sdltm'],
    tbs: ['NWR_Mobile_Terminology.sdltb'],
    openedHoursAgo: 190,
    files: {
      'ja-JP': [
        f('Localizable.strings.sdlxliff', 3120, 512),
        f('InfoPlist.strings.sdlxliff', 84, 12),
        f('strings.xml.sdlxliff', 2987, 498),
        f('onboarding.json.sdlxliff', 612, 74),
        f('notifications.json.sdlxliff', 455, 81),
        f('settings.json.sdlxliff', 1043, 166),
        f('errors.json.sdlxliff', 690, 117),
        f('app-store-description.docx.sdlxliff', 1184, 46),
        f('release-notes-5.0.md.sdlxliff', 742, 58),
      ],
    },
  },
  {
    id: 'prj-legal-oct',
    name: 'Legal_Terms_Update_Oct',
    folder: `${ROOT}\\Legal_Terms_Update_Oct`,
    source: 'en-US',
    targets: ['fr-FR'],
    customer: 'Northwind Retail — Legal',
    createdDaysAgo: 24,
    tms: ['NWR_Legal_en-US_fr-FR.sdltm'],
    tbs: ['NWR_Legal_Glossary.sdltb'],
    openedHoursAgo: 360,
    files: {
      'fr-FR': [
        f('terms-of-service-2026.docx.sdlxliff', 9412, 486),
        f('privacy-policy-2026.docx.sdlxliff', 7265, 371),
        f('cookie-policy-2026.docx.sdlxliff', 2318, 129),
      ],
    },
  },
];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function confirmationFor(segments: number, seed: number): { stats: ConfirmationStatistics; locked: number } {
  const rng = createRng(seed);
  const approved = Math.round(segments * (0.15 + rng() * 0.35));
  const draft = Math.round(segments * rng() * 0.06);
  const notTranslated = rng() < 0.25 ? Math.round(segments * rng() * 0.03) : 0;
  const rejected = rng() < 0.2 ? Math.round(segments * 0.01) : 0;
  const translated = Math.max(0, segments - approved - draft - notTranslated - rejected);
  return {
    stats: {
      notTranslated,
      draft,
      translated,
      translationRejected: rejected,
      translationApproved: approved,
      signOffRejected: 0,
      signedOff: 0,
    },
    locked: Math.round(segments * rng() * 0.04),
  };
}

export function buildProject(spec: ProjectSpec, seedTime: number): TradosProject {
  const files: ProjectFile[] = [];
  for (const lang of spec.targets) {
    (spec.files[lang] ?? []).forEach((file, index) => {
      const seed = hashString(`${spec.id}:${lang}:${file.name}`);
      const { stats, locked } = confirmationFor(file.segments, seed);
      files.push({
        id: `${spec.id}:${lang}:${index}`,
        name: file.name,
        path: `${spec.folder}\\${lang}\\${file.name}`,
        targetLanguage: lang,
        wordCount: file.words,
        segmentCount: file.segments,
        lockedSegments: locked,
        confirmation: stats,
        lastModified: new Date(seedTime - (spec.openedHoursAgo + 2 + (seed % 40)) * HOUR).toISOString(),
        sizeBytes: Math.round(file.segments * 1900 + file.words * 14 + 6200),
      });
    });
  }
  return {
    id: spec.id,
    name: spec.name,
    projectFilePath: `${spec.folder}\\${spec.name}.sdlproj`,
    sourceLanguage: spec.source,
    targetLanguages: spec.targets,
    customer: spec.customer,
    createdAt: new Date(seedTime - spec.createdDaysAgo * DAY).toISOString(),
    dueDate: spec.dueInDays !== undefined ? new Date(seedTime + spec.dueInDays * DAY).toISOString() : undefined,
    translationMemories: spec.tms,
    termbases: spec.tbs,
    files,
  };
}

const GENERIC_FILES = [
  'homepage', 'product-details', 'checkout', 'account', 'notifications', 'faq',
  'error-messages', 'onboarding', 'settings', 'marketing-banners', 'emails', 'legal',
];

/**
 * Mock mode only: a project picked with "Browse…" is not parsed. A plausible
 * project is synthesized from its file name so the workflow can be demonstrated.
 */
export function synthesizeSpec(projectFilePath: string): ProjectSpec {
  const fileName = projectFilePath.split(/[\\/]/).pop() ?? 'Project.sdlproj';
  const name = fileName.replace(/\.sdlproj$/i, '') || 'Project';
  const folder = projectFilePath.slice(0, projectFilePath.length - fileName.length).replace(/[\\/]$/, '') || ROOT;
  const seed = hashString(projectFilePath);
  const rng = createRng(seed);
  // Mock content exists for fr-FR, de-DE, fil-PH and ja-JP; guess from the project name.
  const lang = /(?:^|[_\s-])(PH|FIL)(?:[_\s-]|$)/i.test(name)
    ? 'fil-PH'
    : /(?:^|[_\s-])(DE)(?:[_\s-]|$)/i.test(name)
      ? 'de-DE'
      : /(?:^|[_\s-])(JA|JP)(?:[_\s-]|$)/i.test(name)
        ? 'ja-JP'
        : 'fr-FR';
  const count = rng.int(5, 12);
  const files = rng
    .shuffle(GENERIC_FILES)
    .slice(0, count)
    .map((base) => {
      const segments = rng.int(12, 260);
      return f(`${base}.sdlxliff`, Math.round(segments * (6 + rng() * 9)), segments);
    });
  return {
    id: `prj-${seed.toString(36)}`,
    name,
    folder,
    source: 'en-US',
    targets: [lang],
    customer: '—',
    createdDaysAgo: rng.int(1, 20),
    tms: [`${name}.sdltm`],
    tbs: [],
    files: { [lang]: files },
    openedHoursAgo: 0,
  };
}
