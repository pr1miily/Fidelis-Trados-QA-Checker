import type { CustomCheckRule } from '../../../models';

/** MOCK ONLY. Example custom rules for the fictional demo client "Northwind". */
export const EXAMPLE_CUSTOM_RULES: CustomCheckRule[] = [
  {
    id: 'brand-northwind',
    name: 'Brand name stays in English',
    description: '“Northwind” and its product names must never be translated.',
    enabled: true,
    severity: 'error',
    matchMode: 'wholeWord',
    caseSensitive: true,
    sourcePattern: 'Northwind',
    targetPattern: 'Northwind',
    condition: 'targetDoesNotMatch',
    targetLanguages: [],
  },
  {
    id: 'fr-cliquez-ici',
    name: 'Forbidden phrase “cliquez ici”',
    description: 'Client style guide: use descriptive link text instead of “cliquez ici”.',
    enabled: true,
    severity: 'warning',
    matchMode: 'text',
    caseSensitive: false,
    sourcePattern: '',
    targetPattern: 'cliquez ici',
    condition: 'targetMatches',
    targetLanguages: ['fr-FR'],
  },
  {
    id: 'fr-email',
    name: 'Prefer “e-mail” spelling',
    description: 'Client style guide: write “e-mail”, not “email” or “mail”.',
    enabled: true,
    severity: 'info',
    matchMode: 'regex',
    caseSensitive: false,
    sourcePattern: '',
    targetPattern: '(?<![\\w-])(email|mail)s?\\b',
    condition: 'targetMatches',
    targetLanguages: ['fr-FR'],
  },
];
